<?php

namespace App\Modules\Agreements;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Shared\Validators;
use App\Models\Agreement;
use App\Models\AgreementInstallment;
use App\Models\AgreementSettings;
use App\Models\FinancialAccount;
use App\Modules\Activities\ActivityUtils;
use App\Modules\Asaas\TenantAsaasService;
use App\Modules\Asaas\TenantChargeBoletos;
use App\Modules\Asaas\TenantChargeWrites;
use App\Modules\Documents\DocumentsService;
use Illuminate\Support\Carbon;

/**
 * Os boletos do acordo, um por parcela. Cada parcela tem uma chave de idempotência fixa: a emissão repetida procura no
 * provedor a cobrança com a referência dela antes de criar outra.
 */
class AgreementSlips
{
    /** Depois de um pedido sem resposta, o provedor pode levar um tempo para mostrar a cobrança na busca. */
    public const UNCERTAIN_MINUTES = 10;

    /** A busca no provedor alcança 30 dias: passado isso, só uma pessoa confere se a cobrança saiu. */
    private const LOOKUP_DAYS = 25;

    public function __construct(private TenantChargeWrites $charges, private TenantChargeBoletos $boletos, private DocumentsService $documents) {}

    /** Emite o que falta, uma parcela de cada vez. A que falhou para aqui; as emitidas não são tocadas. */
    public function issue(Agreement $a, AgreementSettings $settings): void
    {
        foreach ($a->installments->sortBy('number') as $p) {
            if ($p->chargeId === null) {
                $this->issueOne($a, $p, $settings);
            }
        }
    }

    private function issueOne(Agreement $a, AgreementInstallment $p, AgreementSettings $settings): void
    {
        if ($p->chargeRequestedAt?->gt(Carbon::now()->subMinutes(self::UNCERTAIN_MINUTES))) {
            throw new AppError(504, 'AGREEMENT_CHARGE_UNCERTAIN', 'A emissão anterior ainda não foi confirmada.');
        }
        if ($p->chargeRequestedAt?->lt(Carbon::now()->subDays(self::LOOKUP_DAYS))) {
            throw Errors::rule('AGREEMENT_CHARGE_STALE', "Confira no provedor se o boleto da parcela {$p->number} foi emitido. O Orvya não emite de novo sem essa confirmação.");
        }
        $terms = array_merge(TenantAsaasService::DEFAULT_SETTINGS, (array) (FinancialAccount::query()->findOrFail($settings->accountId)->chargeSettings ?? []));
        $first = $p->chargeRequestedAt ?? Carbon::now();
        // Na repetição, a data do primeiro pedido fica: é por ela que se sabe até quando a busca no provedor alcança.
        $p->update(['chargeRequestedAt' => $first]);
        try {
            $charge = $this->charges->create([
                'accountId' => $settings->accountId, 'contactId' => $a->contactId, 'billingType' => 'BOLETO', 'value' => (string) $p->value, 'dueDate' => ActivityUtils::isoOf($p->dueDate), 'installmentCount' => 1,
                'interestPct' => $terms['interestPct'] ?? 0, 'fine' => ['type' => 'PERCENTAGE', 'value' => $terms['finePct'] ?? 0], 'discount' => ['type' => 'PERCENTAGE', 'value' => 0, 'dueDateLimitDays' => 0],
                'description' => trim("Acordo, parcela {$p->number} de {$a->installments->count()}".($a->matter->cnjNumber ? ', processo '.Validators::formatCnj($a->matter->cnjNumber) : '')), 'postalService' => false,
            ], $p->chargeRef);
        } catch (AppError $e) {
            if ($e->status < 500 && $p->wasChanged('chargeRequestedAt')) {
                // Recusada com resposta na primeira vez: nada foi emitido, e corrigir o cadastro basta para tentar de novo.
                $p->update(['chargeRequestedAt' => null]);
            }
            throw $e;
        }
        $p->update(['chargeId' => $charge['id'], 'chargeIssuedAt' => Carbon::now()]);
    }

    /** Um PDF só com os boletos em aberto, na ordem das parcelas. */
    public function pdf(Agreement $a, AgreementSettings $settings): string
    {
        $ids = $a->installments->sortBy('number')->where('status', 'PENDING')->pluck('chargeId')->values()->all();
        $file = $this->boletos->boletos((string) $settings->accountId, $ids);
        if ($file['failed'] !== []) {
            throw new AppError(503, 'BOLETO_UNAVAILABLE', 'O provedor ainda não devolveu o PDF de todos os boletos.');
        }

        return $this->documents->storeGenerated($file['pdf'], self::fileName($a), 'Boletos do acordo', ['contactId' => $a->contactId, 'matterId' => $a->matterId], (string) Ctx::userId(), "agreement:{$a->id}:slips")->id;
    }

    public static function fileName(Agreement $a): string
    {
        return 'Boletos '.AgreementDocument::title($a).'.pdf';
    }
}
