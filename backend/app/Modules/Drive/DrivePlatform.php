<?php

namespace App\Modules\Drive;

use App\Core\Context\Ctx;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Services\RateLimitService;
use App\Core\Services\SettingsService;
use App\Core\Support\Crypto;
use App\Core\Support\Js;
use App\Models\GlobalSetting;
use App\Models\GoogleDriveConnection;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Aplicativo do Orvya no Google Cloud para o Google Drive: cliente OAuth, chave do seletor de arquivos e número do
 * projeto. As variáveis GOOGLE_DRIVE_* valem mais que o salvo em Super Admin › Integrações › Google Drive (`google.drive`,
 * segredos cifrados). Os endereços do Google vêm do config e nunca de um campo do painel.
 */
class DrivePlatform
{
    public const SETTING_KEY = 'google.drive';

    /** Só os arquivos que a pessoa escolhe no seletor ou que o Orvya cria: nada do resto do Drive dela. */
    public const SCOPE = 'https://www.googleapis.com/auth/drive.file';

    public function __construct(private SettingsService $settings) {}

    public static function redirectUri(): string
    {
        return rtrim((string) config('orvya.app_url'), '/').'/api/v1/drive/callback';
    }

    public static function fromEnv(): bool
    {
        return array_all(['client_id', 'client_secret', 'api_key', 'project_number'], static fn (string $k) => (bool) config("orvya.google_drive.$k"));
    }

    /** @return array<string, mixed> */
    public function stored(): array
    {
        $value = $this->settings->get(self::SETTING_KEY, []);

        return is_array($value) ? $value : [];
    }

    /** @return array{clientId: string, clientSecret: string, apiKey: string, projectNumber: string}|null null: desligado ou incompleto */
    public function credentials(bool $evenOff = false): ?array
    {
        if (self::fromEnv()) {
            return [
                'clientId' => (string) config('orvya.google_drive.client_id'), 'clientSecret' => (string) config('orvya.google_drive.client_secret'),
                'apiKey' => (string) config('orvya.google_drive.api_key'), 'projectNumber' => (string) config('orvya.google_drive.project_number'),
            ];
        }
        $s = $this->stored();
        if ((! $evenOff && empty($s['enabled'])) || empty($s['clientId']) || empty($s['clientSecretEnc']) || empty($s['apiKeyEnc']) || empty($s['projectNumber'])) {
            return null;
        }
        try {
            return ['clientId' => (string) $s['clientId'], 'clientSecret' => Crypto::decrypt($s['clientSecretEnc']), 'apiKey' => Crypto::decrypt($s['apiKeyEnc']), 'projectNumber' => (string) $s['projectNumber']];
        } catch (Throwable) {
            Log::warning('[Google Drive] Segredo do aplicativo não pôde ser decifrado (ENCRYPTION_KEY trocada?).');

            return null;
        }
    }

    public function enabled(): bool
    {
        return $this->credentials() !== null;
    }

    // ------------------------------------------------------------------ Super Admin › Integrações › Google Drive

    public function view(): array
    {
        $s = $this->stored();
        $env = self::fromEnv();
        $url = parse_url((string) config('orvya.app_url'));

        return [
            'source' => $env ? 'env' : (! empty($s['clientId']) ? 'db' : null),
            'enabled' => $env || ! empty($s['enabled']),
            'active' => $this->enabled(),
            'clientId' => $env ? config('orvya.google_drive.client_id') : ($s['clientId'] ?? null),
            'secretMasked' => $env ? 'Definido por variável de ambiente' : (! empty($s['clientSecretEnc']) ? '••••'.($s['secretLast4'] ?? '') : null),
            'apiKeyMasked' => $env ? 'Definida por variável de ambiente' : (! empty($s['apiKeyEnc']) ? '••••'.($s['apiKeyLast4'] ?? '') : null),
            'projectNumber' => $env ? config('orvya.google_drive.project_number') : ($s['projectNumber'] ?? null),
            'redirectUri' => self::redirectUri(),
            'javascriptOrigin' => ($url['scheme'] ?? 'http').'://'.($url['host'] ?? '').(isset($url['port']) ? ":{$url['port']}" : ''),
            'scopes' => ['drive.file'],
            'lastTest' => $this->settings->get(self::SETTING_KEY.'.lastTest'),
            'connections' => [
                'active' => GoogleDriveConnection::admin()->where('status', 'ACTIVE')->count(),
                'reconnect' => GoogleDriveConnection::admin()->where('status', '!=', 'ACTIVE')->count(),
            ],
        ];
    }

    private static function assertEditable(): void
    {
        if (self::fromEnv()) {
            throw Errors::conflict('SETTING_FROM_ENV', 'O Google Drive está definido por variável de ambiente.');
        }
    }

    private function audit(string $action, array $before, array $after): void
    {
        app(AuditService::class)->log(['action' => $action, 'entity' => 'GlobalSetting', 'entityId' => self::SETTING_KEY, 'tenantId' => null,
            'before' => ['enabled' => (bool) ($before['enabled'] ?? false), 'clientId' => $before['clientId'] ?? null], 'after' => $after]);
    }

    /** @param array{enabled: bool, clientId: string, clientSecret?: ?string, apiKey?: ?string, projectNumber: string} $input */
    public function save(array $input): array
    {
        self::assertEditable();
        app(RateLimitService::class)->hit('sa:sensitive:'.Ctx::get()->userId, 10, 600);
        $cur = $this->stored();
        $secret = Js::trim((string) ($input['clientSecret'] ?? '')) ?: null;
        $apiKey = Js::trim((string) ($input['apiKey'] ?? '')) ?: null;
        if (! $secret && empty($cur['clientSecretEnc'])) {
            throw Errors::field('clientSecret', 'Informe o Client Secret.');
        }
        if (! $apiKey && empty($cur['apiKeyEnc'])) {
            throw Errors::field('apiKey', 'Informe a chave de API.');
        }
        if ($secret && $input['enabled']) {
            $t = self::testCredentials($input['clientId'], $secret);
            if (! $t['ok'] && ($t['code'] ?? null) === 'GOOGLE_INVALID_CLIENT') {
                throw Errors::field('clientSecret', (string) $t['error']);
            }
        }
        $this->settings->set(self::SETTING_KEY, [
            'enabled' => $input['enabled'], 'clientId' => $input['clientId'], 'projectNumber' => $input['projectNumber'],
            'clientSecretEnc' => $secret ? Crypto::encrypt($secret) : $cur['clientSecretEnc'], 'secretLast4' => $secret ? substr($secret, -4) : ($cur['secretLast4'] ?? null),
            'apiKeyEnc' => $apiKey ? Crypto::encrypt($apiKey) : $cur['apiKeyEnc'], 'apiKeyLast4' => $apiKey ? substr($apiKey, -4) : ($cur['apiKeyLast4'] ?? null),
        ], Ctx::get()->userId);
        $this->audit('integration.update', $cur, ['enabled' => $input['enabled'], 'clientId' => $input['clientId']] + ($secret ? ['clientSecret' => '[REDACTED]'] : []) + ($apiKey ? ['apiKey' => '[REDACTED]'] : []));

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
            throw Errors::rule('GOOGLE_NOT_CONFIGURED', 'Informe as credenciais antes de ligar o Google Drive.');
        }
        $cur = $this->stored();
        $this->settings->set(self::SETTING_KEY, ['enabled' => $enabled] + $cur, Ctx::get()->userId);
        $this->audit('integration.toggle', $cur, ['enabled' => $enabled]);

        return $this->view();
    }

    public function test(): array
    {
        $c = $this->credentials(true);
        if (! $c) {
            return ['ok' => false, 'error' => 'Google Drive não configurado.', 'code' => 'GOOGLE_NOT_CONFIGURED'];
        }
        $r = self::testCredentials($c['clientId'], $c['clientSecret']);
        $this->settings->set(self::SETTING_KEY.'.lastTest', ['ok' => $r['ok'], 'at' => Carbon::now()->toIso8601String()] + ($r['ok'] ? [] : ['error' => $r['error'] ?? null]));

        return $r;
    }

    /**
     * Troca de um código inventado: `invalid_grant` prova que o Google aceitou o cliente e o segredo.
     *
     * @return array{ok: bool, error?: string, code?: string}
     */
    private static function testCredentials(string $clientId, string $secret): array
    {
        try {
            $r = Http::asForm()->acceptJson()->timeout(10)->withOptions(['allow_redirects' => false])->post((string) config('orvya.google_drive.token_url'), [
                'client_id' => $clientId, 'client_secret' => $secret, 'grant_type' => 'authorization_code', 'code' => 'orvya-teste-de-credenciais', 'redirect_uri' => self::redirectUri(),
            ]);
        } catch (Throwable) {
            return ['ok' => false, 'error' => 'Não foi possível falar com o Google. Tente novamente em alguns minutos.', 'code' => 'GOOGLE_NETWORK'];
        }

        return match ((string) $r->json('error')) {
            'invalid_grant' => ['ok' => true],
            'invalid_client', 'unauthorized_client' => ['ok' => false, 'error' => 'Client ID ou Client Secret incorretos.', 'code' => 'GOOGLE_INVALID_CLIENT'],
            'redirect_uri_mismatch' => ['ok' => false, 'error' => 'Endereço de retorno não autorizado no Google Cloud: '.self::redirectUri(), 'code' => 'GOOGLE_REDIRECT_MISMATCH'],
            default => ['ok' => false, 'error' => 'Resposta inesperada do Google.', 'code' => 'GOOGLE_ERROR'],
        };
    }
}
