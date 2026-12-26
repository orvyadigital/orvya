<?php

namespace App\Modules\Agreements;

use App\Core\Context\Ctx;
use App\Core\Shared\Matters;
use App\Core\Shared\Money;
use App\Core\Shared\Validators;
use App\Models\Activity;
use App\Models\Agreement;
use App\Models\AgreementAuthorization;
use App\Models\DebtCalculation;
use App\Models\DebtCalculationResult;
use App\Models\Matter;
use App\Models\OdsignEnvelope;
use App\Models\StakeholderRole;
use App\Modules\Activities\ActivityUtils;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Carbon;

/** O processo do ponto de vista do acordo: quem é cobrado, quanto vale, o que impede de negociar e os acordos que já existem. */
class AgreementMatters
{
    /** Situações em que o acordo do assistente ainda ocupa o processo. */
    public const ACTIVE = ['PREPARING', 'AWAITING_SIGNATURE', 'SIGNED'];

    private const TITLE = 'Acordo%';

    /** @var array<string, string>|null qualificação pelo id */
    private ?array $roles = null;

    /**
     * Processos em que a pessoa é a parte cobrada. Quem é cliente do escritório ou autor não aparece aqui.
     *
     * @return Collection<int, Matter>
     */
    public function chargedTo(string $contactId): Collection
    {
        return Matter::query()->whereNull('deletedAt')->whereHas('parties', static fn ($q) => $q->where('contactId', $contactId)->where('isClient', false))
            ->with('parties.contact:id,name')->orderByDesc('createdAt')->orderBy('id')->limit(50)->get()
            ->filter(fn (Matter $m) => $m->parties->contains(fn ($p) => $p->contactId === $contactId && ! $p->isClient && $this->poleOf($p) === 'PASSIVE'))->values();
    }

    /** O processo, se a pessoa confirmada na conversa é a parte cobrada nele. */
    public function forDebtor(string $matterId, string $contactId): Matter
    {
        return $this->chargedTo($contactId)->firstWhere('id', $matterId)
            ?? throw new AgreementRefusal(AgreementRefusal::NOT_FOUND, 'não há processo com este id para a pessoa desta conversa.');
    }

    /** Por que o assistente não negocia este processo, ou null. */
    public function blocker(Matter $m): ?string
    {
        return match (true) {
            $m->judicialSecrecy || $m->visibility !== 'PUBLIC' => 'este processo só é tratado pela equipe.',
            $m->status !== 'ACTIVE' => 'este processo está encerrado. A equipe confirma o que ainda pode ser feito.',
            $m->debtorHasLawyer => 'a pessoa tem advogado neste processo, e o acordo é tratado com ele pela equipe.',
            default => null,
        };
    }

    public function assertNegotiable(Matter $m): void
    {
        $reason = $this->blocker($m);
        if ($reason !== null) {
            throw new AgreementRefusal(AgreementRefusal::TEAM, $reason);
        }
    }

    /**
     * Valor à vista e de onde ele vem: o último cálculo de débito do processo ou, sem ele, o valor da causa. Nada é
     * atualizado aqui.
     *
     * @return array{cents: int, origin: string}|null
     */
    public function cashValue(Matter $m): ?array
    {
        $calculation = DebtCalculation::query()->where('matterId', $m->id)->where('status', 'COMPUTED')->orderByDesc('updateDate')->orderByDesc('id')->first();
        $total = $calculation ? DebtCalculationResult::query()->where('calculationId', $calculation->id)->orderByDesc('computedAt')->value('grandTotalDisplay') : null;
        if ($calculation && Money::toCents($total) > 0) {
            return ['cents' => Money::toCents($total), 'origin' => 'atualizado em '.AgreementRules::br((string) ActivityUtils::isoOf($calculation->updateDate))];
        }
        $claim = Money::toCents($m->claimValue);

        return $claim > 0 ? ['cents' => $claim, 'origin' => 'valor da causa, sem atualização'] : null;
    }

    /** Há acordo em andamento: do assistente, tarefa de acordo aberta pela equipe ou termo do processo à espera de assinatura. */
    public function inProgress(string $matterId): bool
    {
        return Agreement::query()->where('matterId', $matterId)->whereIn('status', self::ACTIVE)->exists()
            || self::tasks($matterId)->where('status', 'OPEN')->exists()
            || OdsignEnvelope::query()->where('matterId', $matterId)->whereNull('deletedAt')->whereIn('status', ['created', 'sent', 'delivered'])->where('subject', 'ilike', self::TITLE)->exists();
    }

    /** Já houve acordo descumprido neste processo: outro só com autorização. */
    public function breached(string $matterId): bool
    {
        if (Agreement::query()->where('matterId', $matterId)->where('status', 'BROKEN')->exists()) {
            return true;
        }

        return self::tasks($matterId)->where('status', '<>', 'OPEN')->get(['id', 'description', 'status', 'title'])->contains(self::taskBroken(...));
    }

    /** @return list<array<string, mixed>> acordos do processo, com as parcelas */
    public function agreements(string $matterId): array
    {
        $own = Agreement::query()->where('matterId', $matterId)->with('installments')->orderByDesc('createdAt')->get();
        $out = $own->map(static fn (Agreement $a) => AgreementView::summary($a))->all();
        foreach (self::tasks($matterId)->whereNotIn('id', $own->pluck('activityId')->filter()->all())->orderByDesc('createdAt')->limit(10)->get() as $task) {
            $out[] = [
                'acordo_id' => null, 'feito_por' => 'equipe',
                'situacao' => $task->status === 'OPEN' ? 'em andamento' : (self::taskBroken($task) ? 'encerrado com parcela em aberto' : 'encerrado'),
                'parcelas' => array_map(static fn (array $p) => [
                    'numero' => $p['number'], 'vencimento' => $p['dueDate'] ?? 'imediato', 'valor' => AgreementRules::brl($p['cents']),
                    'situacao' => $p['paid'] ? 'paga'.($p['paidAt'] ? ' em '.AgreementRules::br($p['paidAt']) : '') : ($task->status === 'OPEN' && $p['dueDate'] !== null && $p['dueDate'] < ActivityUtils::spToday() ? 'vencida' : 'pendente'),
                ], AgreementLines::read($task->description)),
            ];
        }

        return $out;
    }

    /** Autorização da equipe ainda válida para este processo. @return list<AgreementAuthorization> */
    public function authorizations(string $matterId): array
    {
        return AgreementAuthorization::query()->where('matterId', $matterId)->where('status', 'APPROVED')->where('expiresAt', '>', Carbon::now())->orderByDesc('decidedAt')->get()->all();
    }

    /** O que a conversa pode saber do processo. @return array<string, mixed> */
    public function view(Matter $m, AgreementRules $rules): array
    {
        $names = fn (string $pole) => implode(', ', $m->parties->filter(fn ($p) => $this->poleOf($p) === $pole)->map(static fn ($p) => $p->contact->name)->unique()->all());
        $cash = $this->cashValue($m);
        $blocker = $this->blocker($m);
        $busy = $this->inProgress($m->id);
        $broken = $this->breached($m->id);
        $hearing = Activity::query()->where('matterId', $m->id)->where('type', 'HEARING')->where('status', 'OPEN')->whereNull('deletedAt')->where('startAt', '>=', Carbon::now())->orderBy('startAt')->first(['startAt', 'modality']);
        $out = [
            'processo_id' => $m->id,
            'numero' => $m->cnjNumber ? Validators::formatCnj($m->cnjNumber) : null,
            'credor' => $names('ACTIVE'),
            'vara_e_cidade' => $m->courtDivision,
            'situacao' => $m->status === 'ACTIVE' ? 'em andamento' : 'encerrado',
            'valor_a_vista' => $cash ? AgreementRules::brl($cash['cents']) : null,
            'valor_a_vista_centavos' => $cash['cents'] ?? null,
            'origem_do_valor' => $cash['origin'] ?? null,
            'audiencia_marcada' => $hearing?->startAt?->timezone('America/Sao_Paulo')->format('d/m/Y H:i'),
            'acordos' => $this->agreements($m->id),
            'autorizacoes' => array_map(static fn (AgreementAuthorization $a) => AgreementView::authorization($a), $this->authorizations($m->id)),
        ];
        if ($blocker !== null) {
            return $out + ['pode_negociar' => false, 'motivo' => AgreementRefusal::TEAM.': '.$blocker];
        }
        if ($busy) {
            return $out + ['pode_negociar' => false, 'motivo' => AgreementRefusal::IN_PROGRESS.': já existe acordo em andamento neste processo.'];
        }
        if ($broken) {
            return $out + ['pode_negociar' => $out['autorizacoes'] !== [], 'motivo' => AgreementRefusal::AUTHORIZATION.': já houve acordo não cumprido neste processo. Outro só com autorização da equipe.'];
        }
        if ($cash === null) {
            return $out + ['pode_negociar' => false, 'motivo' => AgreementRefusal::TEAM.': o processo não tem valor de referência.'];
        }

        return $out + ['pode_negociar' => true, 'opcoes' => $rules->options($cash['cents']), 'primeira_parcela' => ['a_partir_de' => $rules->earliestFirstDue(), 'ate' => $rules->lastFirstDue()]];
    }

    private function poleOf(object $party): ?string
    {
        $this->roles ??= StakeholderRole::admin()->where(static fn ($q) => $q->whereNull('tenantId')->orWhere('tenantId', Ctx::tenantId()))->pluck('name', 'id')->all();

        return $party->pole ?? Matters::matterPartyPole($this->roles[$party->roleId ?? ''] ?? null);
    }

    private static function tasks(string $matterId)
    {
        return Activity::query()->where('matterId', $matterId)->where('type', 'TASK')->whereNull('deletedAt')->where('title', 'ilike', self::TITLE);
    }

    private static function taskBroken(Activity $task): bool
    {
        return $task->status !== 'OPEN' && (preg_match('/descumpr|executado\s+(?:o\s+)?acordo/iu', (string) $task->description) === 1
            || array_filter(AgreementLines::read($task->description), static fn (array $p) => ! $p['paid']) !== []);
    }
}
