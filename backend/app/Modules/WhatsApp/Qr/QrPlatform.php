<?php

namespace App\Modules\WhatsApp\Qr;

use App\Core\Context\Ctx;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Services\RateLimitService;
use App\Core\Services\SettingsService;
use App\Models\Tenant;
use App\Models\WhatsAppConnection;
use App\Modules\WhatsApp\WhatsAppPlatform;
use Illuminate\Support\Carbon;

/**
 * Conexão por QR Code na plataforma (Super Admin › Integrações › WhatsApp dos escritórios), em GlobalSetting `whatsapp.qr`.
 * A liberação é separada da API oficial da Meta, porque este modo não é oficial e o número pode ser restrito ou banido.
 * O endereço e a chave do serviço vêm do ambiente (`WAHA_URL` e `WAHA_API_KEY`): sem a chave, o modo não existe.
 */
class QrPlatform
{
    public const KEY = 'whatsapp.qr';

    public function __construct(private SettingsService $settings) {}

    public function configured(): bool
    {
        return (string) config('orvya.waha.key') !== '';
    }

    public function client(string $session): WahaClient
    {
        if (! $this->configured()) {
            throw Errors::rule('WHATSAPP_QR_UNAVAILABLE', 'A conexão por QR Code não está disponível no momento. Fale com o suporte do Orvya.');
        }

        return new WahaClient((string) config('orvya.waha.url'), (string) config('orvya.waha.key'), $session);
    }

    /** Endereço dos eventos na rede interna do Docker. */
    public static function webhookUrl(): string
    {
        return config('orvya.waha.app_url').'/api/v1/webhooks/whatsapp-qr';
    }

    /** @return array<string, mixed> */
    private function stored(): array
    {
        $v = $this->settings->get(self::KEY, []);

        return is_array($v) ? $v : [];
    }

    public function release(): string
    {
        $r = $this->stored()['release'] ?? 'OFF';

        return in_array($r, WhatsAppPlatform::RELEASES, true) ? $r : 'OFF';
    }

    public function releasedFor(string $tenantId): bool
    {
        $release = $this->release();

        return $this->configured() && ($release === 'ALL' || ($release === 'SELECTED' && in_array($tenantId, (array) ($this->stored()['tenantIds'] ?? []), true)));
    }

    /** @return array<string, mixed> */
    public function view(): array
    {
        $ids = array_values((array) ($this->stored()['tenantIds'] ?? []));
        $live = WhatsAppConnection::admin()->where('mode', 'QR')->where('status', '<>', 'DISCONNECTED');

        return [
            'configured' => $this->configured(),
            'release' => $this->release(),
            'tenants' => $ids === [] ? [] : Tenant::admin()->whereIn('id', $ids)->orderBy('name')->get(['id', 'name'])->map(static fn ($t) => ['id' => $t->id, 'name' => $t->name])->all(),
            'lastTest' => $this->settings->get(self::KEY.'.lastTest'),
            'connections' => [
                'active' => (clone $live)->where('status', 'ACTIVE')->count(),
                'reconnect' => (clone $live)->where('status', 'RECONNECT_REQUIRED')->count(),
                'restricted' => (clone $live)->whereNotNull('restriction')->where('restrictedUntil', '>', Carbon::now())->count(),
            ],
        ];
    }

    /** @param array{release: string, tenantIds: list<string>} $input @return array<string, mixed> */
    public function save(array $input): array
    {
        app(RateLimitService::class)->hit('sa:sensitive:'.Ctx::get()->userId, 10, 600);
        if ($input['release'] !== 'OFF' && ! $this->configured()) {
            throw Errors::field('release', 'O serviço do QR Code não está configurado no servidor.');
        }
        $cur = $this->stored();
        $value = ['release' => $input['release'], 'tenantIds' => array_values(array_unique($input['tenantIds']))];
        $this->settings->set(self::KEY, $value, Ctx::get()->userId);
        app(AuditService::class)->log(['action' => 'integration.whatsapp.qr', 'entity' => 'GlobalSetting', 'entityId' => self::KEY, 'tenantId' => null,
            'before' => ['release' => $cur['release'] ?? 'OFF', 'tenantIds' => $cur['tenantIds'] ?? []], 'after' => $value]);

        return app(WhatsAppPlatform::class)->view();
    }

    /** @return array{ok: bool, error?: string} */
    public function test(): array
    {
        $r = ['ok' => false, 'error' => 'Falta a chave do serviço no ambiente do servidor.'];
        if ($this->configured()) {
            try {
                $engine = strtoupper((string) ($this->client('orvya')->version()['engine'] ?? ''));
                $r = $engine === 'GOWS' ? ['ok' => true] : ['ok' => false, 'error' => 'O serviço está no ar com outro motor. Use o motor GOWS.'];
            } catch (WahaException $e) {
                $r = ['ok' => false, 'error' => $e->status === 401 ? 'O serviço recusou a chave.' : 'O serviço do QR Code não respondeu. Confira se ele está no ar.'];
            }
        }
        $this->settings->set(self::KEY.'.lastTest', $r + ['at' => Carbon::now()->toIso8601String()]);

        return $r;
    }
}
