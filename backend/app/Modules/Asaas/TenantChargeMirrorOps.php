<?php

namespace App\Modules\Asaas;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Support\Js;
use App\Models\Bill;
use App\Models\FinancialAccount;
use App\Models\FinancialEntry;
use App\Modules\Charges\ChargeGatewayUtils;
use App\Modules\Charges\ProviderChargeMirrorService;
use Illuminate\Support\Facades\Cache;

/**
 * Espelho local das cobranças (provedores com espelho, hoje a Efí): situação da sincronização, sincronização completa
 * sob pedido e adoção de uma cobrança do provedor por um lançamento do Orvya.
 */
class TenantChargeMirrorOps
{
    public function __construct(
        private TenantAsaasService $tenantAsaas,
        private AuditService $audit,
        private ProviderChargeMirrorService $mirror,
        private TenantChargeCache $cache,
        private TenantChargeAccount $accounts,
        private TenantChargeRules $rules,
    ) {}

    /**
     * Situação da sincronização das cobranças da conta (contas sem espelho: `supported: false`).
     *
     * @return array<string, mixed>
     */
    public function syncStatus(string $accountId): array
    {
        [$account, $gw] = $this->accounts->credentialed($accountId);
        if (! $this->mirror->supports($account) || ! ChargeGatewayUtils::hasMirror($gw)) {
            return ['supported' => false, 'syncedAt' => null, 'from' => null, 'external' => 0];
        }

        return array_merge(['supported' => true], $this->mirror->status($account));
    }

    /**
     * "Sincronizar": lista agora no provedor as cobranças dos últimos 500 dias e atualiza o espelho.
     *
     * @return array<string, mixed>
     */
    public function sync(string $accountId): array
    {
        [$account, $gw] = $this->accounts->credentialed($accountId);
        if (! $this->mirror->supports($account) || ! ChargeGatewayUtils::hasMirror($gw)) {
            throw new AppError(422, 'CHARGE_UNSUPPORTED', 'A sincronização não está disponível nas cobranças do '.TenantChargeFormat::label($gw).'.');
        }
        $r = $this->mirror->sync($account, ProviderChargeMirrorService::FULL_SYNC_DAYS);
        $this->audit->log(['action' => 'financial.charge.sync', 'entity' => 'FinancialAccount', 'entityId' => $account->id, 'after' => ['listed' => $r['listed'] ?? null, 'written' => $r['written'] ?? null]]);
        $fresh = FinancialAccount::query()->where('id', $account->id)->first();

        return array_merge(['supported' => true], $r, $this->mirror->status($fresh ?? $account));
    }

    /**
     * Vincula uma cobrança emitida fora do Orvya a um lançamento de entrada da mesma conta. Um vínculo por vez na mesma
     * cobrança, para ela não ficar em dois lançamentos.
     *
     * @return array<string, mixed>
     */
    public function linkEntry(string $id, array $input): array
    {
        [$account, $gw] = $this->accounts->credentialed($input['accountId']);
        $charge = Cache::lock('charges:link:'.Ctx::tenantId().":$id", 300)->get(function () use ($account, $gw, $id, $input) {
            $p = $this->rules->payment($gw, $id);
            if (self::linked([['id' => $id, 'source' => TenantChargeFormat::sourceOf($p), 'originId' => TenantChargeFormat::originOf($p)['id'] ?? null]])) {
                throw Errors::conflict('CHARGE_ALREADY_LINKED', 'Esta cobrança já pertence a um registro do Orvya.');
            }
            if (! TenantChargeFormat::isEditable($p['status'] ?? null) && ! TenantChargeFormat::isPaid($p['status'] ?? null)) {
                throw Errors::conflict('CHARGE_NOT_EDITABLE', 'Somente cobranças em aberto, vencidas ou pagas podem ser vinculadas.');
            }

            return $this->tenantAsaas->adoptCharge($input['entryId'], $account, $gw, $p);
        });
        if (! $charge) {
            throw Errors::conflict('CHARGE_IN_PROGRESS', 'Esta cobrança já está sendo vinculada. Aguarde alguns segundos e atualize a página.');
        }
        $this->cache->invalidate($account->id);

        return $charge;
    }

    /**
     * As cobranças que já têm dono, pelo id. A cobrança é de um registro quando um lançamento ou fatura a tem, ou quando a
     * referência dela não é de um registro deste escritório (avulsa, outro sistema). A referência de um registro que não a
     * tem ficou de um vínculo que não chegou a ser gravado aqui: ele pode ser refeito.
     *
     * @param  list<array<string, mixed>>  $charges  cada uma com `id`, `source` e `originId`, como em TenantChargeViews::view
     * @return array<string, true>
     */
    public static function linked(array $charges): array
    {
        $existing = static fn (string $column, array $values) => $values === [] ? [] : array_fill_keys([
            ...FinancialEntry::query()->whereIn($column, $values)->pluck($column)->all(),
            ...Bill::query()->whereIn($column, $values)->pluck($column)->all(),
        ], true);
        $taken = $existing('chargeExternalId', array_column($charges, 'id'));
        $origins = $existing('id', array_values(array_filter(array_column($charges, 'originId'))));

        return array_fill_keys(array_column(array_filter($charges, static fn ($c) => isset($taken[$c['id']]) || ($c['source'] === 'ORVYA' && ! isset($origins[$c['originId'] ?? '']))), 'id'), true);
    }
}
