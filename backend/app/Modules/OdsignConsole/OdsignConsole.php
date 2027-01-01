<?php

namespace App\Modules\OdsignConsole;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Services\SettingsService;
use App\Core\Support\Crypto;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Console único (docs/modulos/console-odsign.md): o Super Admin do Orvya opera também o do ODSign. Cada pedido vai do servidor
 * daqui para o de lá, assinado com a chave que o ODSign gera (`php artisan console:chave`) e em nome da pessoa que ligou a conta
 * dela do ODSign. A chave nunca chega ao navegador; as permissões, a validação e o registro são os do próprio ODSign.
 */
class OdsignConsole
{
    /** `{keyId, secretEnc}` */
    public const SETTING_KEY = 'integrations.odsignConsole';

    /** `{<id do usuário>: {email, at}}`: quem provou, com a senha de lá, qual é a conta dele no ODSign. */
    public const PEOPLE_KEY = 'integrations.odsignConsole.people';

    public const PREFIX = '/api/console/v1';

    public function __construct(private SettingsService $settings, private AuditService $audit) {}

    public static function origin(): string
    {
        return (string) config('orvya.odsign.app_url');
    }

    /** @return array{keyId: string, secret: string}|null */
    public function key(): ?array
    {
        $s = (array) ($this->settings->get(self::SETTING_KEY) ?? []);
        if (empty($s['keyId']) || empty($s['secretEnc'])) {
            return null;
        }
        try {
            return ['keyId' => (string) $s['keyId'], 'secret' => Crypto::decrypt((string) $s['secretEnc'])];
        } catch (Throwable) {
            Log::warning('[Console ODSign] A chave não pôde ser decifrada (ENCRYPTION_KEY trocada?).');

            return null;
        }
    }

    /** @return array{email: string, at: int}|null */
    public function person(): ?array
    {
        $p = ((array) $this->settings->get(self::PEOPLE_KEY, []))[(string) Ctx::userId()] ?? null;

        return is_array($p) && ! empty($p['email']) && ! empty($p['at']) ? ['email' => (string) $p['email'], 'at' => (int) $p['at']] : null;
    }

    /**
     * Situação para o painel. `state`: `off` (sem chave), `sign-in` (falta a pessoa entrar com a conta do ODSign), `on` ou `error`.
     *
     * @return array<string, mixed>
     */
    public function view(): array
    {
        $key = $this->key();
        $base = ['url' => self::origin(), 'keyId' => $key['keyId'] ?? null, 'person' => null, 'modules' => [], 'version' => null, 'message' => null];
        if (! $key) {
            return ['state' => 'off'] + $base;
        }
        if (! $this->person()) {
            return ['state' => 'sign-in'] + $base;
        }
        try {
            $me = $this->read('GET', '/eu');
        } catch (AppError $e) {
            return ['state' => $e->errorCode === 'ODSIGN_SIGN_IN' ? 'sign-in' : 'error', 'message' => $e->getMessage()] + $base;
        }

        return ['state' => 'on', 'person' => ['name' => $me['person']['name'], 'email' => $me['person']['email']], 'modules' => $me['modules'],
            'version' => $me['version'] ?? null] + $base;
    }

    /** Guarda a chave gerada no ODSign, conferida antes: a recusada não é gravada. */
    public function saveKey(string $keyId, string $secret): void
    {
        $r = $this->call('GET', '/eu', key: ['keyId' => $keyId, 'secret' => $secret], email: '');
        // Assinatura aceita: o ODSign passa a dizer que a pessoa não é da equipe, o que aqui é o esperado.
        if ($r->json('code') !== 'not_staff') {
            throw Errors::field('secret', $r->status() === 404 ? 'O console está desligado no ODSign. Gere a chave lá e cole aqui.' : 'O ODSign não reconheceu esta chave.');
        }
        $before = $this->key();
        $this->settings->set(self::SETTING_KEY, ['keyId' => $keyId, 'secretEnc' => Crypto::encrypt($secret)], Ctx::userId());
        $this->audit->log(['action' => 'integration.update', 'entity' => 'GlobalSetting', 'entityId' => self::SETTING_KEY, 'tenantId' => null,
            'before' => ['keyId' => $before['keyId'] ?? null], 'after' => ['keyId' => $keyId, 'secret' => '[REDACTED]']]);
    }

    public function removeKey(): void
    {
        $this->settings->remove(self::SETTING_KEY);
        $this->settings->remove(self::PEOPLE_KEY);
        $this->audit->log(['action' => 'integration.remove', 'entity' => 'GlobalSetting', 'entityId' => self::SETTING_KEY, 'tenantId' => null]);
    }

    /** Liga a pessoa à conta dela do ODSign, provada lá com a senha (e o código das duas etapas). */
    public function signIn(string $email, ?string $password, ?string $code): void
    {
        $r = $this->check($this->call('POST', '/entrar', ['password' => $password, 'code' => $code], email: $email));
        $this->setPerson(['email' => $email, 'at' => (int) $r->json('linked_at')]);
        $this->audit->log(['action' => 'odsignConsole.signIn', 'entity' => 'User', 'entityId' => Ctx::userId(), 'tenantId' => null, 'after' => ['email' => $email]]);
    }

    public function signOut(): void
    {
        $this->setPerson(null);
        $this->audit->log(['action' => 'odsignConsole.signOut', 'entity' => 'User', 'entityId' => Ctx::userId(), 'tenantId' => null]);
    }

    /** @param  array{email: string, at: int}|null  $person */
    private function setPerson(?array $person): void
    {
        $people = (array) $this->settings->get(self::PEOPLE_KEY, []);
        unset($people[(string) Ctx::userId()]);
        if ($person) {
            $people[(string) Ctx::userId()] = $person;
        }
        $this->settings->set(self::PEOPLE_KEY, $people ?: new \stdClass, Ctx::userId());
    }

    /**
     * @param  array<string, mixed>|null  $body
     * @return array<string, mixed>
     */
    public function read(string $method, string $path, ?array $body = null, ?string $email = null): array
    {
        return (array) $this->check($this->call($method, $path, $body, email: $email))->json();
    }

    /**
     * A chamada assinada. O texto assinado é o de `App\Services\Console\Console::signature`, no ODSign: mudam juntos.
     *
     * @param  array<string, mixed>|null  $body
     * @param  array{keyId: string, secret: string}|null  $key
     */
    public function call(string $method, string $path, ?array $body = null, string $query = '', ?array $key = null, ?string $email = null): Response
    {
        $key ??= $this->key() ?? throw Errors::conflict('ODSIGN_OFF', 'O ODSign ainda não está ligado a este painel.');
        $link = '0';
        if ($email === null) {
            $person = $this->person() ?? throw Errors::conflict('ODSIGN_SIGN_IN', 'Entre com a sua conta do ODSign para continuar.');
            [$email, $link] = [$person['email'], (string) $person['at']];
        }
        $target = self::PREFIX.$path.($query !== '' ? '?'.$query : '');
        $payload = $body === null ? '' : (string) json_encode($body ?: new \stdClass, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $instant = (string) time();
        $nonce = bin2hex(random_bytes(12));
        // A sessão vai só como resumo: o ODSign a usa para saber de quem é o "confirme que é você".
        $session = substr(hash('sha256', 'odsign-console|'.Ctx::get()->sessionId), 0, 32);
        $ip = (string) request()->ip();
        $text = implode("\n", [$instant, strtoupper($method), $target, $email, $session, $ip, $link, $nonce, hash('sha256', $payload)]);
        try {
            $r = Http::withHeaders([
                'X-Console-Chave' => $key['keyId'], 'X-Console-Instante' => $instant, 'X-Console-Pessoa' => $email, 'X-Console-Sessao' => $session,
                'X-Console-Ip' => $ip, 'X-Console-Vinculo' => $link, 'X-Console-Pedido' => $nonce,
                'X-Console-Assinatura' => rtrim(strtr(base64_encode(hash_hmac('sha256', $text, $key['secret'], true)), '+/', '-_'), '='),
            ])->acceptJson()->withoutRedirecting()->connectTimeout(5)->timeout(60);
            if ($body !== null) {
                $r = $r->withBody($payload, 'application/json');
            }

            return $r->send(strtoupper($method), self::origin().$target);
        } catch (ConnectionException) {
            throw Errors::upstream('O ODSign não respondeu. Tente de novo em instantes.');
        }
    }

    /** Traduz a recusa do ODSign para o envelope de erro daqui, com a mensagem dele. */
    public function check(Response $r): Response
    {
        if ($r->successful()) {
            return $r;
        }
        $json = $r->json();
        $json = is_array($json) ? $json : [];
        $message = is_string($json['message'] ?? null) && $json['message'] !== '' ? $json['message'] : null;
        $errors = [];
        foreach ((array) ($json['errors'] ?? []) as $path => $messages) {
            $errors[] = ['path' => $path === 'current_password' ? 'password' : (string) $path, 'message' => (string) (is_array($messages) ? ($messages[0] ?? '') : $messages)];
        }
        throw match (true) {
            in_array($json['code'] ?? null, ['link', 'not_staff'], true) => Errors::conflict('ODSIGN_SIGN_IN', $message ?? 'Entre com a sua conta do ODSign para continuar.'),
            ($json['code'] ?? null) === 'signature' => Errors::conflict('ODSIGN_OFF', 'O ODSign recusou a chave deste painel. Gere outra e troque em Integrações.'),
            $r->status() === 423 => new AppError(423, 'ODSIGN_CONFIRM', $message ?? 'Confirme que é você para continuar.', ['confirm' => $json['confirm'] ?? null]),
            $r->status() === 422 => new AppError(422, 'VALIDATION_ERROR', $message ?? Errors::VALIDATION_MESSAGE, ['fieldErrors' => $errors] + (($json['flash'] ?? []) ? ['flash' => $json['flash']] : [])),
            $r->status() === 403 => Errors::forbidden($message ?? 'O ODSign não aceitou este pedido.'),
            in_array($r->status(), [404, 405], true) => Errors::notFound('Não encontrado no ODSign.'),
            $r->status() === 429 => Errors::rateLimited(),
            in_array($r->status(), [409, 413], true) => new AppError($r->status(), 'ODSIGN_REFUSED', $message ?? 'O ODSign não aceitou este pedido.'),
            default => Errors::upstream('O ODSign teve um problema com este pedido. Tente de novo em instantes.'),
        };
    }
}
