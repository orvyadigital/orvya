<?php

namespace App\Modules\Agreements;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Support\Crypto;
use App\Models\ActivityTitleItem;
use App\Models\Agreement;
use App\Models\AgreementInstallment;
use App\Models\AgreementSettings;
use App\Models\DocumentTemplate;
use App\Models\FinancialAccount;
use App\Models\Membership;
use App\Models\Team;
use App\Modules\Activities\ActivityUtils;
use App\Modules\Captain\Knowledge\DocumentSource;
use App\Modules\Matters\MatterAccess;
use App\Modules\Matters\MatterRows;

/** O lado da equipe nos acordos pelo WhatsApp. Só existe para o escritório preparado (`agreements:prepare`). */
class AgreementOffice
{
    public function __construct(private MatterAccess $matters, private AgreementAuthorizations $authorizations, private AgreementSettingsService $config, private AuditService $audit) {}

    public function settings(): AgreementSettings
    {
        return AgreementSettings::query()->first() ?? throw Errors::notFound('Os acordos pelo WhatsApp não estão disponíveis neste escritório.');
    }

    /** O que a página do processo mostra. @return array<string, mixed> */
    public function matter(string $matterId): array
    {
        $this->settings();
        $matter = $this->matters->getVisible($matterId);

        return [
            'debtorHasLawyer' => $matter->debtorHasLawyer, 'canEdit' => $this->matters->permissions($matter)['canEdit'], 'canDecide' => AgreementAuthorizations::canDecide(),
            'agreements' => Agreement::query()->where('matterId', $matterId)->with('installments')->orderByDesc('createdAt')->limit(20)->get()->map(static fn (Agreement $a) => [
                'id' => $a->id, 'status' => $a->status, 'statusLabel' => AgreementView::STATUS[$a->status] ?? $a->status, 'total' => $a->total, 'createdAt' => $a->createdAt, 'signedAt' => $a->signedAt,
                'envelopeId' => $a->envelopeId, 'activityId' => $a->activityId, 'stuck' => $a->failures >= AgreementSteps::FAILURES_TO_WARN,
                'installments' => $a->installments->sortBy('number')->map(static fn (AgreementInstallment $p) => ['number' => $p->number, 'dueDate' => ActivityUtils::isoOf($p->dueDate), 'value' => $p->value, 'paidAt' => $p->paidAt ? ActivityUtils::isoOf($p->paidAt) : null])->values()->all(),
            ])->all(),
            'authorizations' => $this->authorizations->ofMatter($matterId),
        ];
    }

    /** Configuração, com o que falta e as escolhas possíveis. Nem a chave nem o segredo voltam. @return array<string, mixed> */
    public function view(): array
    {
        $s = $this->settings();

        return [
            'writesEnabled' => $s->writesEnabled, 'hasKey' => $s->keyHash !== null, 'keyCreatedAt' => $s->keyCreatedAt, 'inboxId' => $s->inboxId,
            'maxInstallments' => $s->maxInstallments, 'minInstallment' => $s->minInstallment, 'surchargePct' => $s->surchargePct, 'roundTo' => $s->roundTo, 'firstDueDays' => $s->firstDueDays,
            'templateId' => $s->templateId, 'accountId' => $s->accountId, 'titleItemId' => $s->titleItemId, 'responsibleId' => $s->responsibleId, 'responsibleTeamId' => $s->responsibleTeamId,
            'webhookUrl' => $s->webhookUrl, 'hasWebhookSecret' => $s->webhookSecretEnc !== null, 'pending' => AgreementSettingsService::pending($s),
            'options' => [
                'templates' => DocumentTemplate::query()->orderBy('title')->get(['id', 'title'])->map(static fn ($t) => ['id' => $t->id, 'name' => $t->title])->all(),
                'accounts' => FinancialAccount::query()->whereNotNull('chargeProvider')->where('isActive', true)->orderBy('name')->get(['id', 'name'])->map(static fn ($a) => ['id' => $a->id, 'name' => $a->name])->all(),
                'titles' => ActivityTitleItem::query()->where('type', 'TASK')->orderBy('name')->get(['id', 'name'])->map(static fn ($t) => ['id' => $t->id, 'name' => $t->name])->all(),
                'teams' => Team::query()->whereHas('members')->orderBy('name')->get(['id', 'name'])->map(static fn ($t) => ['id' => $t->id, 'name' => $t->name])->all(),
                'members' => Membership::query()->where('status', 'ACTIVE')->where('isCustomerPortal', false)->with('user:id,name')->get()->map(static fn ($m) => ['id' => $m->userId, 'name' => $m->user->name])->sortBy('name', SORT_NATURAL | SORT_FLAG_CASE)->values()->all(),
            ],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    public function update(array $input): array
    {
        $s = $this->settings();
        if (($input['webhookUrl'] ?? null) !== null) {
            if (! str_starts_with(strtolower($input['webhookUrl']), 'https://')) {
                throw Errors::field('webhookUrl', 'Informe um endereço começando por https://.');
            }
            try {
                DocumentSource::assertPublicHttpUrl($input['webhookUrl']);
            } catch (AppError $e) {
                throw Errors::field('webhookUrl', (string) ($e->details['fieldErrors'][0]['message'] ?? $e->getMessage()));
            }
        }
        // Pessoa ou equipe: escolher uma tira a outra.
        if (($input['responsibleTeamId'] ?? null) !== null) {
            $input['responsibleId'] = null;
        } elseif (($input['responsibleId'] ?? null) !== null) {
            $input['responsibleTeamId'] = null;
        }
        $s->fill($input);
        // Ligar exige tudo pronto: um acordo confirmado não pode parar por falta de cadastro.
        if ($s->writesEnabled && ($s->keyHash === null || ($pending = AgreementSettingsService::pending($s)) !== [])) {
            throw Errors::rule('AGREEMENT_SETTINGS_PENDING', $s->keyHash === null ? 'Gere a chave antes de ligar os acordos.' : 'Falta configurar: '.implode(' ', $pending));
        }
        $changes = array_diff_key($s->getDirty(), ['updatedAt' => true]);
        if ($changes !== []) {
            $before = array_intersect_key($s->getOriginal(), $changes);
            $s->save();
            $this->audit->log(['action' => 'agreement.settings.update', 'entity' => 'AgreementSettings', 'entityId' => $s->id, 'before' => $before, 'after' => $changes]);
        }

        return $this->view();
    }

    /** @return array{key: string} */
    public function createKey(): array
    {
        return ['key' => $this->config->createKey($this->settings(), (string) Ctx::userId())];
    }

    /** @return array<string, mixed> */
    public function revokeKey(): array
    {
        $s = $this->settings();
        $this->config->revokeKey($s);

        return $this->view();
    }

    /** Segredo que assina os avisos ao atendimento, mostrado só nesta resposta. @return array{secret: string} */
    public function createWebhookSecret(): array
    {
        $s = $this->settings();
        $secret = Crypto::token(32);
        $s->update(['webhookSecretEnc' => Crypto::encrypt($secret)]);
        $this->audit->log(['action' => 'agreement.webhookSecret.create', 'entity' => 'AgreementSettings', 'entityId' => $s->id]);

        return ['secret' => $secret];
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
