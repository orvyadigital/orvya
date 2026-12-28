<?php

namespace App\Modules\WhatsApp;

use App\Core\Context\Ctx;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Services\FeatureAccess;
use App\Core\Services\RateLimitService;
use App\Core\Services\SettingsService;
use App\Core\Support\Crypto;
use App\Models\Tenant;
use App\Models\WhatsAppConnection;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Aplicativo da Meta que liga os números dos escritórios (Super Admin › Integrações › WhatsApp dos escritórios), em
 * GlobalSetting `whatsapp.platform`, com os segredos cifrados: ID e segredo do aplicativo, a configuração do cadastro
 * incorporado, a chave da transcrição de áudio e a liberação:
 *
 * - `OFF`: ninguém vê o módulo (o padrão);
 * - `SELECTED`: só os escritórios escolhidos;
 * - `ALL`: todos os planos com a função.
 *
 * O aplicativo é o mesmo do ODSign, e o endereço de eventos dele é o do ODSign. Por isso cada conta conectada aponta o
 * webhook para o Orvya (`override_callback_uri`), e o que a Meta só manda ao endereço do aplicativo chega repassado.
 */
class WhatsAppPlatform
{
    public const KEY = 'whatsapp.platform';

    public const RELEASES = ['OFF', 'SELECTED', 'ALL'];

    public function __construct(private SettingsService $settings) {}

    public static function callbackUrl(): string
    {
        return rtrim((string) config('orvya.app_url'), '/').'/api/v1/webhooks/whatsapp';
    }

    /** @return array<string, mixed> */
    private function stored(): array
    {
        $v = $this->settings->get(self::KEY, []);

        return is_array($v) ? $v : [];
    }

    private static function open(mixed $enc): ?string
    {
        if (! is_string($enc) || $enc === '') {
            return null;
        }
        try {
            return Crypto::decrypt($enc);
        } catch (Throwable) {
            Log::warning('[WhatsApp] Segredo da plataforma não pôde ser decifrado (ENCRYPTION_KEY trocada?).');

            return null;
        }
    }

    /** @return array{appId: string, appSecret: string, configId: string, verifyToken: string}|null */
    public function credentials(): ?array
    {
        $s = $this->stored();
        $secret = self::open($s['appSecretEnc'] ?? null);
        $verify = self::open($s['verifyTokenEnc'] ?? null);
        if (empty($s['appId']) || empty($s['configId']) || $secret === null || $verify === null) {
            return null;
        }

        return ['appId' => (string) $s['appId'], 'appSecret' => $secret, 'configId' => (string) $s['configId'], 'verifyToken' => $verify];
    }

    /** @return array{appId: string, appSecret: string, configId: string, verifyToken: string} */
    public function required(): array
    {
        return $this->credentials() ?? throw Errors::rule('WHATSAPP_UNAVAILABLE', 'A conexão com o WhatsApp não está disponível no momento. Fale com o suporte do Orvya.');
    }

    public function transcriptionKey(): ?string
    {
        return self::open($this->stored()['transcriptionKeyEnc'] ?? null);
    }

    public function release(): string
    {
        $r = $this->stored()['release'] ?? 'OFF';

        return in_array($r, self::RELEASES, true) ? $r : 'OFF';
    }

    /** Aplicativo configurado e módulo liberado para o escritório (o plano é conferido à parte). */
    public function releasedFor(string $tenantId): bool
    {
        $release = $this->release();

        return ($release === 'ALL' || ($release === 'SELECTED' && in_array($tenantId, (array) ($this->stored()['tenantIds'] ?? []), true))) && $this->credentials() !== null;
    }

    public function availableFor(string $tenantId): bool
    {
        return FeatureAccess::enabled('whatsapp', $tenantId) && $this->releasedFor($tenantId);
    }

    /** @return array<string, mixed> */
    public function view(): array
    {
        $s = $this->stored();
        $ids = array_values((array) ($s['tenantIds'] ?? []));
        $live = WhatsAppConnection::admin()->where('status', '<>', 'DISCONNECTED');

        return [
            'configured' => $this->credentials() !== null,
            'appId' => $s['appId'] ?? null,
            'configId' => $s['configId'] ?? null,
            'secretMasked' => ! empty($s['appSecretEnc']) ? '••••'.($s['secretLast4'] ?? '') : null,
            'transcriptionMasked' => ! empty($s['transcriptionKeyEnc']) ? '••••'.($s['transcriptionLast4'] ?? '') : null,
            'callbackUrl' => self::callbackUrl(),
            'release' => $this->release(),
            'tenants' => $ids === [] ? [] : Tenant::admin()->whereIn('id', $ids)->orderBy('name')->get(['id', 'name'])->map(static fn ($t) => ['id' => $t->id, 'name' => $t->name])->all(),
            'lastTest' => $this->settings->get(self::KEY.'.lastTest'),
            'connections' => [
                'active' => (clone $live)->where('status', 'ACTIVE')->count(),
                'reconnect' => (clone $live)->where('status', 'RECONNECT_REQUIRED')->count(),
                'lastEventAt' => ($last = WhatsAppConnection::admin()->max('lastWebhookAt')) ? Carbon::parse($last)->toIso8601String() : null,
            ],
        ];
    }

    /**
     * Segredos vazios mantêm os salvos. Segredo novo é conferido na Meta antes de gravar.
     *
     * @param  array{appId: string, configId: string, appSecret?: ?string, transcriptionKey?: ?string, release: string, tenantIds: list<string>}  $input
     * @return array<string, mixed>
     */
    public function save(array $input): array
    {
        app(RateLimitService::class)->hit('sa:sensitive:'.Ctx::get()->userId, 10, 600);
        $cur = $this->stored();
        $secret = trim((string) ($input['appSecret'] ?? '')) ?: null;
        $speech = trim((string) ($input['transcriptionKey'] ?? '')) ?: null;
        if ($secret === null && empty($cur['appSecretEnc'])) {
            throw Errors::field('appSecret', 'Informe a chave secreta do aplicativo.');
        }
        if ($secret === null && ($cur['appId'] ?? null) !== $input['appId']) {
            throw Errors::field('appSecret', 'O aplicativo mudou: informe a chave secreta dele.');
        }
        if ($secret !== null) {
            $t = $this->check($input['appId'], $secret);
            if (! $t['ok']) {
                throw Errors::field('appSecret', $t['error']);
            }
        }
        $value = [
            'appId' => $input['appId'],
            'configId' => $input['configId'],
            'appSecretEnc' => $secret !== null ? Crypto::encrypt($secret) : $cur['appSecretEnc'],
            'secretLast4' => $secret !== null ? substr($secret, -4) : ($cur['secretLast4'] ?? null),
            // Gerado aqui: só a Meta o devolve, na conferência do endereço de cada conta conectada.
            'verifyTokenEnc' => $cur['verifyTokenEnc'] ?? Crypto::encrypt(Crypto::token(32)),
            'transcriptionKeyEnc' => $speech !== null ? Crypto::encrypt($speech) : ($cur['transcriptionKeyEnc'] ?? null),
            'transcriptionLast4' => $speech !== null ? substr($speech, -4) : ($cur['transcriptionLast4'] ?? null),
            'release' => $input['release'],
            'tenantIds' => array_values(array_unique($input['tenantIds'])),
        ];
        $this->settings->set(self::KEY, $value, Ctx::get()->userId);
        app(AuditService::class)->log(['action' => 'integration.update', 'entity' => 'GlobalSetting', 'entityId' => self::KEY, 'tenantId' => null,
            'before' => ['appId' => $cur['appId'] ?? null, 'release' => $cur['release'] ?? 'OFF', 'tenantIds' => $cur['tenantIds'] ?? []],
            'after' => ['appId' => $value['appId'], 'release' => $value['release'], 'tenantIds' => $value['tenantIds']]
                + ($secret !== null ? ['appSecret' => '[REDACTED]'] : []) + ($speech !== null ? ['transcriptionKey' => '[REDACTED]'] : [])]);

        return $this->view();
    }

    /** @return array{ok: bool, error?: string} */
    public function test(): array
    {
        $c = $this->credentials();
        $r = $c === null ? ['ok' => false, 'error' => 'Aplicativo da Meta não configurado.'] : $this->check($c['appId'], $c['appSecret']);
        $this->settings->set(self::KEY.'.lastTest', $r + ['at' => Carbon::now()->toIso8601String()]);

        return $r;
    }

    /** @return array{ok: bool, error?: string} */
    private function check(string $appId, string $secret): array
    {
        try {
            $token = (new MetaClient($appId, $secret))->appToken();

            return $token !== '' ? ['ok' => true] : ['ok' => false, 'error' => 'A Meta não confirmou o aplicativo.'];
        } catch (MetaException $e) {
            return ['ok' => false, 'error' => $e->network() ? 'Não foi possível falar com a Meta. Tente de novo em instantes.' : 'A Meta recusou o ID ou a chave secreta do aplicativo.'];
        }
    }
}
