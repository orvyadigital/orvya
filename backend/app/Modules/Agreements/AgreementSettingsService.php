<?php

namespace App\Modules\Agreements;

use App\Core\Services\AuditService;
use App\Core\Shared\DocumentVariables;
use App\Core\Support\Crypto;
use App\Models\ActivityTitleItem;
use App\Models\AgreementSettings;
use App\Models\DocumentTemplate;
use App\Models\FinancialAccount;
use App\Models\Membership;
use App\Models\OdsignConnection;
use App\Models\TeamMember;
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

    /** Quem responde pelos acordos hoje: a pessoa escolhida ou os membros ativos da equipe. @return list<string> */
    public static function responsibleUsers(AgreementSettings $settings): array
    {
        $ids = $settings->responsibleTeamId
            ? TeamMember::admin()->where('tenantId', $settings->tenantId)->where('teamId', $settings->responsibleTeamId)->pluck('userId')->all()
            : array_filter([$settings->responsibleId]);

        return Membership::admin()->where('tenantId', $settings->tenantId)->whereIn('userId', $ids)->where('status', 'ACTIVE')->where('isCustomerPortal', false)->orderBy('userId')->pluck('userId')->all();
    }

    /**
     * O que falta para concluir um acordo, em frases para a equipe. Vazio: pode ligar. Roda no contexto do escritório.
     *
     * @return list<string>
     */
    public static function pending(AgreementSettings $settings): array
    {
        $template = $settings->templateId ? DocumentTemplate::query()->find($settings->templateId) : null;
        $variables = $template ? array_column(DocumentVariables::readCustomVariables($template->customVariables), 'name') : [];
        $account = $settings->accountId ? FinancialAccount::query()->find($settings->accountId) : null;
        $title = $settings->titleItemId && ActivityTitleItem::query()->where('id', $settings->titleItemId)->where('type', 'TASK')->exists();
        $missing = array_diff(AgreementDocument::REQUIRED_VARIABLES, $variables);

        return array_values(array_filter([
            (string) $settings->inboxId === '' ? 'Informe a caixa de entrada do atendimento.' : null,
            match (true) {
                $template === null => 'Escolha o modelo do termo de acordo.',
                $missing !== [] => 'O modelo do termo precisa destas variáveis próprias: '.implode(', ', $missing).'.',
                default => null,
            },
            $account?->chargeProvider ? null : 'Escolha a conta que emite os boletos.',
            $title ? null : 'Escolha o título da tarefa de acordo.',
            self::responsibleUsers($settings) !== [] ? null : 'Escolha a pessoa ou a equipe responsável pelos acordos.',
            OdsignConnection::query()->where('status', 'ACTIVE')->exists() ? null : 'Conecte a conta de assinatura digital.',
        ]));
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
