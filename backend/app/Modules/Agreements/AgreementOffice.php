<?php

namespace App\Modules\Agreements;

use App\Core\Context\Ctx;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Models\AgreementSettings;
use App\Modules\Matters\MatterAccess;
use App\Modules\Matters\MatterRows;

/** O lado da equipe nos acordos pelo WhatsApp. Só existe para o escritório preparado (`agreements:prepare`). */
class AgreementOffice
{
    public function __construct(private MatterAccess $matters, private AuditService $audit) {}

    public function settings(): AgreementSettings
    {
        return AgreementSettings::query()->first() ?? throw Errors::notFound('Os acordos pelo WhatsApp não estão disponíveis neste escritório.');
    }

    /** Marca que a parte cobrada tem advogado no processo: o assistente deixa de negociar com ela. @return array{debtorHasLawyer: bool} */
    public function markDebtorLawyer(string $matterId, bool $has): array
    {
        $this->settings();
        $matter = $this->matters->getEditable($matterId);
        if ($matter->debtorHasLawyer !== $has) {
            MatterRows::updateMatter($matterId, ['debtorHasLawyer' => $has, 'version' => MatterRows::bumpVersion()]);
            $this->audit->log(['action' => 'matter.debtorLawyer', 'entity' => 'Matter', 'entityId' => $matterId, 'before' => ['debtorHasLawyer' => ! $has], 'after' => ['debtorHasLawyer' => $has], 'tenantId' => Ctx::tenantId()]);
        }

        return ['debtorHasLawyer' => $has];
    }
}
