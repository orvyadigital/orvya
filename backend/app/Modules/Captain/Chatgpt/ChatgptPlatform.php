<?php

namespace App\Modules\Captain\Chatgpt;

use App\Core\Context\Ctx;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Services\RateLimitService;
use App\Core\Services\SettingsService;
use App\Core\Support\Crypto;
use App\Core\Support\Js;
use App\Models\ChatgptConnection;
use App\Models\GlobalSetting;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Aplicativo do Orvya na OpenAI para "Entrar com o ChatGPT". A OpenAI só libera o uso do plano da pessoa em serviço
 * hospedado para aplicativos aprovados por ela: sem as credenciais e sem ligar em Super Admin › Integrações › ChatGPT,
 * nada disto aparece nos escritórios. As variáveis CHATGPT_* valem mais que o painel (`chatgpt`).
 */
class ChatgptPlatform
{
    public const SETTING_KEY = 'chatgpt';

    /** Escopo que deixa a pergunta usar o plano da pessoa. */
    public const PLAN_SCOPE = 'chatgpt.tokens.use.direct';

    public const SCOPES = 'openid profile email offline_access resource.invoke '.self::PLAN_SCOPE;

    public function __construct(private SettingsService $settings) {}

    public static function redirectUri(): string
    {
        return rtrim((string) config('orvya.app_url'), '/').'/api/v1/chatgpt/callback';
    }

    public static function fromEnv(): bool
    {
        return (bool) (config('orvya.chatgpt.client_id') && config('orvya.chatgpt.client_secret'));
    }

    /** @return array<string, mixed> */
    private function stored(): array
    {
        $value = $this->settings->get(self::SETTING_KEY, []);

        return is_array($value) ? $value : [];
    }

    /** @return array{clientId: string, clientSecret: string}|null null: desligado ou incompleto */
    public function credentials(bool $evenOff = false): ?array
    {
        if (self::fromEnv()) {
            return ['clientId' => (string) config('orvya.chatgpt.client_id'), 'clientSecret' => (string) config('orvya.chatgpt.client_secret')];
        }
        $s = $this->stored();
        if ((! $evenOff && empty($s['enabled'])) || empty($s['clientId']) || empty($s['clientSecretEnc'])) {
            return null;
        }
        try {
            return ['clientId' => (string) $s['clientId'], 'clientSecret' => Crypto::decrypt($s['clientSecretEnc'])];
        } catch (Throwable) {
            Log::warning('[ChatGPT] Segredo do aplicativo não pôde ser decifrado (ENCRYPTION_KEY trocada?).');

            return null;
        }
    }

    public function enabled(): bool
    {
        return $this->credentials() !== null;
    }

    // ------------------------------------------------------------------ Super Admin › Integrações › ChatGPT

    /** @return array<string, mixed> */
    public function view(): array
    {
        $s = $this->stored();
        $env = self::fromEnv();

        return [
            'source' => $env ? 'env' : (! empty($s['clientId']) ? 'db' : null),
            'enabled' => $env || ! empty($s['enabled']),
            'active' => $this->enabled(),
            'clientId' => $env ? config('orvya.chatgpt.client_id') : ($s['clientId'] ?? null),
            'secretMasked' => $env ? 'Definido por variável de ambiente' : (! empty($s['clientSecretEnc']) ? '••••'.($s['secretLast4'] ?? '') : null),
            'redirectUri' => self::redirectUri(),
            'scopes' => explode(' ', self::SCOPES),
            'lastTest' => $this->settings->get(self::SETTING_KEY.'.lastTest'),
            'connections' => [
                'active' => ChatgptConnection::admin()->where('status', 'ACTIVE')->count(),
                'reconnect' => ChatgptConnection::admin()->where('status', '!=', 'ACTIVE')->count(),
            ],
        ];
    }

    private static function assertEditable(): void
    {
        if (self::fromEnv()) {
            throw Errors::conflict('SETTING_FROM_ENV', 'O ChatGPT está definido por variável de ambiente.');
        }
    }

    /**
     * @param  array<string, mixed>  $before
     * @param  array<string, mixed>  $after
     */
    private function audit(string $action, array $before, array $after): void
    {
        app(AuditService::class)->log(['action' => $action, 'entity' => 'GlobalSetting', 'entityId' => self::SETTING_KEY, 'tenantId' => null,
            'before' => ['enabled' => (bool) ($before['enabled'] ?? false), 'clientId' => $before['clientId'] ?? null], 'after' => $after]);
    }

    /** @param array{clientId: string, clientSecret?: ?string} $input */
    public function save(array $input): array
    {
        self::assertEditable();
        app(RateLimitService::class)->hit('sa:sensitive:'.Ctx::get()->userId, 10, 600);
        $cur = $this->stored();
        $secret = Js::trim((string) ($input['clientSecret'] ?? '')) ?: null;
        if (! $secret && empty($cur['clientSecretEnc'])) {
            throw Errors::field('clientSecret', 'Informe o Client Secret.');
        }
        // Salvar não liga: o interruptor do painel é uma decisão à parte, depois da aprovação da OpenAI.
        $this->settings->set(self::SETTING_KEY, [
            'enabled' => (bool) ($cur['enabled'] ?? false), 'clientId' => $input['clientId'],
            'clientSecretEnc' => $secret ? Crypto::encrypt($secret) : $cur['clientSecretEnc'], 'secretLast4' => $secret ? substr($secret, -4) : ($cur['secretLast4'] ?? null),
        ], Ctx::get()->userId);
        $this->audit('integration.update', $cur, ['clientId' => $input['clientId']] + ($secret ? ['clientSecret' => '[REDACTED]'] : []));

        return $this->view();
    }

    public function remove(): array
    {
        self::assertEditable();
        $cur = $this->stored();
        GlobalSetting::admin()->where('key', self::SETTING_KEY.'.lastTest')->delete();
        $this->settings->set(self::SETTING_KEY, new \stdClass, Ctx::get()->userId);
        $this->audit('integration.update', $cur, ['enabled' => false]);

        return $this->view();
    }

    public function setEnabled(bool $enabled): array
    {
        self::assertEditable();
        if ($enabled && $this->credentials(true) === null) {
            throw Errors::rule('CHATGPT_NOT_CONFIGURED', 'Informe as credenciais antes de ligar o ChatGPT.');
        }
        $cur = $this->stored();
        $this->settings->set(self::SETTING_KEY, ['enabled' => $enabled] + $cur, Ctx::get()->userId);
        $this->audit('integration.toggle', $cur, ['enabled' => $enabled]);

        return $this->view();
    }

    /**
     * Troca de um código inventado: `invalid_grant` prova que a OpenAI aceitou o cliente e o segredo.
     *
     * @return array{ok: bool, error?: string}
     */
    public function test(): array
    {
        $c = $this->credentials(true);
        if (! $c) {
            return ['ok' => false, 'error' => 'ChatGPT não configurado.'];
        }
        try {
            $error = (string) $this->tokenRequest($c, ['grant_type' => 'authorization_code', 'code' => 'orvya-teste-de-credenciais', 'redirect_uri' => self::redirectUri(), 'code_verifier' => Crypto::token(48)])->json('error');
            $r = match ($error) {
                'invalid_grant' => ['ok' => true],
                'invalid_client', 'unauthorized_client' => ['ok' => false, 'error' => 'Client ID ou Client Secret incorretos.'],
                default => ['ok' => false, 'error' => 'Resposta inesperada da OpenAI.'],
            };
        } catch (Throwable) {
            $r = ['ok' => false, 'error' => 'Não foi possível falar com a OpenAI. Tente novamente em alguns minutos.'];
        }
        $this->settings->set(self::SETTING_KEY.'.lastTest', $r + ['at' => Carbon::now()->toIso8601String()]);

        return $r;
    }

    /**
     * Pedido ao endereço de tokens, com o aplicativo identificado por HTTP Basic.
     *
     * @param  array{clientId: string, clientSecret: string}  $c
     * @param  array<string, string>  $body
     */
    public function tokenRequest(array $c, array $body): \Illuminate\Http\Client\Response
    {
        return Http::asForm()->acceptJson()->timeout(15)->withOptions(['allow_redirects' => false])
            ->withBasicAuth(rawurlencode($c['clientId']), rawurlencode($c['clientSecret']))
            ->post((string) config('orvya.chatgpt.token_url'), ['client_id' => $c['clientId']] + $body);
    }
}
