<?php

namespace App\Modules\Captain\Chatgpt;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Services\PersonalOauth;
use App\Core\Support\Crypto;
use App\Models\CaptainAccount;
use App\Models\ChatgptConnection;
use App\Modules\Captain\Office\OfficeAccountService;
use App\Modules\Captain\Office\OfficePolicy;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Conta do ChatGPT de cada pessoa: conectada, as perguntas dela à IA usam o plano dela, e não os créditos do escritório.
 * O escritório pode desligar em Configurações › Orvya IA (`features.chatgpt`). Tokens cifrados.
 */
class ChatgptConnections
{
    private const SERVICE = 'chatgpt';

    public function __construct(private ChatgptPlatform $platform, private PersonalOauth $oauth, private OfficePolicy $policy, private AuditService $audit) {}

    /** Ligado na plataforma, e para a própria pessoa, se ela pode usar a IA no escritório. */
    public function available(): bool
    {
        $c = Ctx::get();
        if (! PersonalOauth::ownAccount() || ! $c->userId || ! $c->member || ! $this->platform->enabled() || ! $this->policy->availableFor(Ctx::tenantId())) {
            return false;
        }
        $a = CaptainAccount::query()->first();

        return $a === null || (OfficeAccountService::features($a)['chatgpt'] && OfficeAccountService::allowsMember($a));
    }

    private function connection(): ?ChatgptConnection
    {
        $userId = Ctx::get()->userId;

        return $userId ? ChatgptConnection::query()->where('userId', $userId)->first() : null;
    }

    /** A conexão que responde pela pessoa do contexto, ou null: quem responde é a Orvya IA. */
    public function current(): ?ChatgptConnection
    {
        // A conexão vem primeiro: a maioria não tem uma, e o plano e as preferências nem chegam a ser lidos.
        $c = PersonalOauth::ownAccount() && $this->platform->enabled() ? $this->connection() : null;

        return PersonalOauth::active($c) && $this->available() ? $c : null;
    }

    /** @return array{enabled: bool, connected: bool, status: ?string, email: ?string, name: ?string, connectedAt: ?string, model: ?string} */
    public function status(): array
    {
        $enabled = $this->available();
        $c = $enabled ? $this->connection() : null;

        return PersonalOauth::status($enabled, $c) + ['model' => $c?->model];
    }

    /** @return array<string, string> */
    private function credentials(): array
    {
        return ($this->available() ? $this->platform->credentials() : null) ?? throw Errors::rule('CHATGPT_UNAVAILABLE', 'O ChatGPT não está disponível no momento.');
    }

    /** @return array{url: string} endereço da janela de autorização do ChatGPT */
    public function start(): array
    {
        $creds = $this->credentials();
        $p = $this->oauth->begin(self::SERVICE);
        $query = [
            'client_id' => $creds['clientId'], 'redirect_uri' => ChatgptPlatform::redirectUri(), 'response_type' => 'code', 'scope' => ChatgptPlatform::SCOPES,
            'resource' => (string) config('orvya.chatgpt.resource'), 'state' => $p['state'], 'nonce' => $p['nonce'], 'code_challenge' => $p['challenge'], 'code_challenge_method' => 'S256',
        ];

        return ['url' => config('orvya.chatgpt.auth_url').'?'.http_build_query($query, '', '&', PHP_QUERY_RFC3986)];
    }

    /** Volta da janela: grava a conexão e devolve o caminho da página de resultado. */
    public function callback(array $q): string
    {
        return $this->oauth->complete(self::SERVICE, $q, $this->platform, function (array $creds, array $body, array $attempt): string {
            $t = $this->platform->exchange($creds, $body, self::reconnect());
            if (! in_array(ChatgptPlatform::PLAN_SCOPE, explode(' ', (string) ($t['scope'] ?? '')), true)) {
                return 'sem-acesso';
            }
            $person = self::person((string) ($t['id_token'] ?? ''), $creds['clientId'], $attempt['nonce']);
            if ($person === null || ! is_string($t['access_token'] ?? null) || ! is_string($t['refresh_token'] ?? null)) {
                return 'falhou';
            }

            return Ctx::runAsTenant($attempt['tenantId'], function () use ($attempt, $t, $person) {
                $c = ChatgptConnection::query()->updateOrCreate(['tenantId' => $attempt['tenantId'], 'userId' => $attempt['userId']], $person + PersonalOauth::tokens($t) + ['status' => 'ACTIVE', 'model' => null, 'connectedAt' => Carbon::now()]);
                $this->audit->log(['action' => 'chatgpt.connect', 'entity' => 'ChatgptConnection', 'entityId' => $c->id, 'after' => ['email' => $person['email']]]);

                return 'conectado';
            });
        });
    }

    /**
     * Quem se conectou, pelo `id_token`. Ele vem direto do endereço de tokens da OpenAI, por TLS: basta conferir para quem
     * e por quem foi emitido, a validade e o `nonce` da tentativa (OpenID Connect Core, 3.1.3.7).
     *
     * @return array{email: string, name: ?string}|null
     */
    private static function person(string $idToken, string $clientId, string $nonce): ?array
    {
        $p = json_decode((string) base64_decode(strtr(explode('.', $idToken)[1] ?? '', '-_', '+/')), true);
        if (! is_array($p) || rtrim((string) ($p['iss'] ?? ''), '/') !== rtrim((string) config('orvya.chatgpt.issuer'), '/') || ! in_array($clientId, (array) ($p['aud'] ?? []), true)
            || (int) ($p['exp'] ?? 0) < time() || ! Crypto::safeEqual($nonce, (string) ($p['nonce'] ?? ''))) {
            return null;
        }

        return ['email' => mb_substr((string) ($p['email'] ?? ''), 0, 320), 'name' => isset($p['name']) ? mb_substr((string) $p['name'], 0, 200) : null];
    }

    /** Token de acesso válido. `$failed`: o que a OpenAI acabou de recusar, que não volta a ser usado. */
    public function accessToken(ChatgptConnection $c, ?string $failed = null): string
    {
        return PersonalOauth::accessToken($c, fn (array $body) => $this->platform->exchange($this->credentials(), $body, self::reconnect()), self::reconnect(), $failed);
    }

    private static function reconnect(): AppError
    {
        return Errors::rule('CHATGPT_RECONNECT', 'Conecte o ChatGPT de novo em Configurações › Integrações.');
    }

    /**
     * Modelos que o plano da pessoa libera, na ordem da OpenAI.
     *
     * @return list<array{id: string, name: string}>
     */
    public function models(ChatgptConnection $c): array
    {
        $key = "orvya:chatgpt:modelos:{$c->id}:".$c->connectedAt?->getTimestamp();
        $models = Cache::get($key);
        if (is_array($models) && $models !== []) {
            return $models;
        }
        $ask = static function (string $token) {
            try {
                return Http::withToken($token)->acceptJson()->timeout(15)->withOptions(['allow_redirects' => false])->get(rtrim((string) config('orvya.chatgpt.api_url'), '/').'/models');
            } catch (Throwable) {
                throw Errors::upstream('Não foi possível falar com o ChatGPT. Tente de novo em instantes.');
            }
        };
        $token = $this->accessToken($c);
        $r = $ask($token);
        if ($r->status() === 401) {
            $r = $ask($this->accessToken($c, $token));
        }
        if ($r->status() === 401) {
            PersonalOauth::refused($c);
            throw self::reconnect();
        }
        $models = [];
        foreach ((array) $r->json('models') as $m) {
            if (is_array($m) && ($m['visibility'] ?? null) === 'list' && is_string($m['slug'] ?? null)) {
                $models[] = ['id' => $m['slug'], 'name' => (string) ($m['display_name'] ?? $m['slug'])];
            }
        }
        if ($models === []) {
            throw Errors::upstream('O ChatGPT não informou os modelos do seu plano. Tente de novo em instantes.');
        }
        Cache::put($key, $models, 3600);

        return $models;
    }

    /** O modelo escolhido, se o plano ainda o libera, ou o primeiro da lista. */
    public function model(ChatgptConnection $c): string
    {
        $ids = array_column($this->models($c), 'id');

        return in_array($c->model, $ids, true) ? (string) $c->model : $ids[0];
    }

    /** @return array{models: list<array{id: string, name: string}>, model: string} */
    public function modelOptions(): array
    {
        $c = $this->current() ?? throw Errors::rule('CHATGPT_NOT_CONNECTED', 'Conecte o seu ChatGPT para continuar.');

        return ['models' => $this->models($c), 'model' => $this->model($c)];
    }

    /** @return array{models: list<array{id: string, name: string}>, model: string} */
    public function setModel(string $model): array
    {
        $c = $this->current() ?? throw Errors::rule('CHATGPT_NOT_CONNECTED', 'Conecte o seu ChatGPT para continuar.');
        if (! in_array($model, array_column($this->models($c), 'id'), true)) {
            throw Errors::field('model', 'Este modelo não está no seu plano do ChatGPT.');
        }
        $c->update(['model' => $model]);

        return $this->modelOptions();
    }

    /** Desconecta: retira o acesso na OpenAI (se ela responder) e apaga os tokens. As conversas ficam. */
    public function disconnect(): array
    {
        $c = PersonalOauth::ownAccount() ? $this->connection() : null;
        if ($c) {
            $creds = $this->platform->credentials(true);
            try {
                if ($creds) {
                    Http::asForm()->timeout(8)->withOptions(['allow_redirects' => false])->withBasicAuth(rawurlencode($creds['clientId']), rawurlencode($creds['clientSecret']))
                        ->post((string) config('orvya.chatgpt.revoke_url'), ['token' => Crypto::decrypt($c->refreshTokenEnc), 'token_type_hint' => 'refresh_token', 'client_id' => $creds['clientId']]);
                }
            } catch (Throwable) {
                Log::info('[ChatGPT] A OpenAI não respondeu à retirada do acesso.');
            }
            $c->delete();
            $this->audit->log(['action' => 'chatgpt.disconnect', 'entity' => 'ChatgptConnection', 'entityId' => $c->id, 'before' => ['email' => $c->email]]);
        }

        return $this->status();
    }
}
