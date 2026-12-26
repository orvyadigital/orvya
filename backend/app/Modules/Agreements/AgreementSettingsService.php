<?php

namespace App\Modules\Agreements;

use App\Core\Services\AuditService;
use App\Core\Support\Crypto;
use App\Models\AgreementSettings;
use Illuminate\Support\Carbon;

/** Configuração dos acordos pelo WhatsApp: a chave das ferramentas, a chave geral e os limites do escritório. */
class AgreementSettingsService
{
    private const KEY_PREFIX = 'orvfl_';

    public function __construct(private AuditService $audit) {}

    /** O escritório da chave, ou null. A comparação é pelo resumo, em coluna única: a chave em si não fica guardada. */
    public static function byKey(?string $key): ?AgreementSettings
    {
        $key = (string) $key;
        if (! str_starts_with($key, self::KEY_PREFIX) || strlen($key) > 200) {
            return null;
        }

        return AgreementSettings::admin()->where('keyHash', Crypto::sha256($key))->first();
    }

    public static function forTenant(string $tenantId): ?AgreementSettings
    {
        return AgreementSettings::admin()->where('tenantId', $tenantId)->first();
    }

    /** Prepara o escritório para usar os acordos: tudo desligado e sem chave. */
    public function prepare(string $tenantId): AgreementSettings
    {
        $settings = AgreementSettings::admin()->where('tenantId', $tenantId)->first()
            ?? AgreementSettings::admin()->createOrFirst(['tenantId' => $tenantId]);
        AgreementActor::ensure($settings);

        return $settings;
    }

    /** Chave nova, mostrada só nesta resposta. A anterior para de valer na hora. */
    public function createKey(AgreementSettings $settings, string $userId): string
    {
        $key = self::KEY_PREFIX.Crypto::token(32);
        $settings->update(['keyHash' => Crypto::sha256($key), 'keyCreatedAt' => Carbon::now(), 'keyCreatedById' => $userId]);
        $this->audit->log(['action' => 'agreement.key.create', 'entity' => 'AgreementSettings', 'entityId' => $settings->id, 'tenantId' => $settings->tenantId]);

        return $key;
    }

    public function revokeKey(AgreementSettings $settings): void
    {
        $settings->update(['keyHash' => null, 'keyCreatedAt' => null, 'keyCreatedById' => null]);
        $this->audit->log(['action' => 'agreement.key.revoke', 'entity' => 'AgreementSettings', 'entityId' => $settings->id, 'tenantId' => $settings->tenantId]);
    }
}
