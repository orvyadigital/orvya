<?php

namespace App\Modules\Agreements;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Shared\Validators;
use App\Models\AgreementAuthorization;
use App\Models\AgreementSettings;
use App\Models\Matter;
use App\Models\User;
use App\Modules\Alerts\AlertsService;
use App\Modules\Matters\MatterAccess;
use Illuminate\Support\Carbon;

/**
 * Autorizações para acordos fora dos limites. O assistente só pede; quem decide é um coordenador ou administrador que vê o
 * processo. A autorização vale para as parcelas exatas, num acordo só, até o prazo.
 */
class AgreementAuthorizations
{
    /** Pedidos à espera por processo: além disso, a equipe já tem o que decidir. */
    private const PENDING_PER_MATTER = 3;

    /** O pedido recusado não volta igual logo em seguida. */
    private const REFUSED_HOURS = 24;

    public const MAX_DAYS = 30;

    public function __construct(private AgreementMatters $matters, private MatterAccess $access, private AgreementEvents $events, private AlertsService $alerts, private AuditService $audit) {}

    /**
     * Pedido do assistente. O mesmo pedido não abre outro.
     *
     * @param  list<array{dueDate: string, cents: int}>  $installments
     * @return array<string, mixed>
     */
    public function request(AgreementSettings $settings, AgreementConversation $conversation, string $matterId, array $installments, string $reason): array
    {
        $matter = $this->matters->forDebtor($matterId, $conversation->debtorId());
        $this->matters->assertNegotiable($matter);
        if ($this->matters->inProgress($matter->id)) {
            throw new AgreementRefusal(AgreementRefusal::IN_PROGRESS, 'já existe acordo em andamento neste processo.');
        }
        AgreementRules::of($settings)->assertWritable($installments);
        $key = hash('sha256', $matter->id.':'.json_encode($installments));
        [$row, $created] = Db::tx(function () use ($matter, $conversation, $installments, $reason, $key) {
            Db::app()->select('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', ["agreement-authorization:{$matter->id}"]);
            $mine = static fn () => AgreementAuthorization::query()->where('matterId', $matter->id);
            $same = $mine()->where('requestKey', $key)->orderByDesc('createdAt')->first();
            if ($same && ($same->status === 'PENDING' || ($same->status === 'APPROVED' && $same->expiresAt?->isFuture()) || ($same->status === 'REFUSED' && $same->decidedAt?->gt(Carbon::now()->subHours(self::REFUSED_HOURS))))) {
                return [$same, false];
            }
            if ($mine()->where('status', 'PENDING')->count() >= self::PENDING_PER_MATTER) {
                throw new AgreementRefusal(AgreementRefusal::AUTHORIZATION, 'já há pedidos deste processo esperando a equipe decidir.');
            }

            return [AgreementAuthorization::query()->create([
                'matterId' => $matter->id, 'status' => 'PENDING', 'requestKey' => $key, 'conversationId' => $conversation->id, 'reason' => $reason, 'requested' => $installments,
            ]), true];
        });
        if ($created) {
            AgreementSteps::warn($this->alerts, $settings->tenantId, $matter, 'Pedido de autorização de acordo', self::terms($installments).'. Aprove, recuse ou proponha outra condição no processo.', "agreement-authorization:{$row->id}");
        }

        return [
            'pedido_id' => $row->id, 'processo_id' => $matter->id,
            'situacao' => match ($row->status) {
                'APPROVED' => 'autorizado pela equipe', 'REFUSED' => 'recusado pela equipe', default => 'esperando a equipe decidir'
            },
            ...($row->status === 'APPROVED' ? ['autorizacao' => AgreementView::authorization($row)] : []),
            'orientacao' => $row->status === 'PENDING' ? 'Diga que a equipe vai analisar, sem prometer resposta nem prazo. Não trate o pedido como aceito.' : 'Use fl_consultar_devedor para ver o que vale agora.',
        ];
    }

    /** Autorização dada pela equipe sem pedido. @param array<string, mixed> $input @return array<string, mixed> */
    public function grant(AgreementSettings $settings, string $matterId, array $input): array
    {
        $matter = $this->decidable($matterId);
        [$installments, $expiresAt] = self::conditions($settings, $input);
        $row = AgreementAuthorization::query()->create([
            'matterId' => $matter->id, 'status' => 'APPROVED', 'granted' => $installments, 'note' => $input['note'] ?? null, 'expiresAt' => $expiresAt, 'decidedById' => Ctx::userId(), 'decidedAt' => Carbon::now(),
        ]);
        $this->audit->log(['action' => 'agreement.authorization.grant'] + self::entry($row));

        return $this->view($row);
    }

    /** Aprova (com as parcelas pedidas ou outras) ou recusa. @param array<string, mixed> $input @return array<string, mixed> */
    public function decide(AgreementSettings $settings, string $id, array $input): array
    {
        $row = AgreementAuthorization::query()->find($id) ?? throw Errors::notFound('Pedido não encontrado.');
        $this->decidable($row->matterId);
        $approve = $input['approve'];
        [$installments, $expiresAt] = $approve ? self::conditions($settings, $input) : [null, null];
        // Só a primeira decisão vale: duas pessoas podem ter o pedido aberto.
        $changed = AgreementAuthorization::query()->where('id', $id)->where('status', 'PENDING')->update([
            'status' => $approve ? 'APPROVED' : 'REFUSED', 'granted' => $installments === null ? null : json_encode($installments), 'note' => $input['note'] ?? null,
            'expiresAt' => $expiresAt, 'decidedById' => Ctx::userId(), 'decidedAt' => Carbon::now(), 'updatedAt' => Carbon::now(),
        ]);
        if ($changed !== 1) {
            throw Errors::conflict('AGREEMENT_ALREADY_DECIDED', 'Este pedido já foi decidido. Atualize a página.');
        }
        $row->refresh();
        $this->audit->log(['action' => $approve ? 'agreement.authorization.approve' : 'agreement.authorization.refuse'] + self::entry($row));
        if ($row->conversationId) {
            $this->events->record($settings, 'autorizacao_decidida', "autorizacao_decidida:{$row->id}", $row->conversationId, null, $row->matterId);
        }

        return $this->view($row);
    }

    /** @return array<string, mixed> */
    public function revoke(string $id): array
    {
        $row = AgreementAuthorization::query()->find($id) ?? throw Errors::notFound('Autorização não encontrada.');
        $this->decidable($row->matterId);
        if (AgreementAuthorization::query()->where('id', $id)->where('status', 'APPROVED')->update(['status' => 'REVOKED', 'updatedAt' => Carbon::now()]) !== 1) {
            throw Errors::conflict('AGREEMENT_AUTHORIZATION_CLOSED', 'Esta autorização já foi usada ou cancelada.');
        }
        $row->refresh();
        $this->audit->log(['action' => 'agreement.authorization.revoke'] + self::entry($row));

        return $this->view($row);
    }

    /** Pedidos à espera nos processos que a pessoa vê. @return list<array<string, mixed>> */
    public function pending(): array
    {
        return AgreementAuthorization::query()->where('status', 'PENDING')->whereHas('matter', fn ($q) => $q->whereNull('deletedAt')->where($this->access->visibilityWhere()))
            ->with('matter:id,title,cnjNumber')->orderBy('createdAt')->limit(100)->get()->map($this->view(...))->all();
    }

    /** @return list<array<string, mixed>> */
    public function ofMatter(string $matterId): array
    {
        return AgreementAuthorization::query()->where('matterId', $matterId)->orderByDesc('createdAt')->limit(20)->get()->map($this->view(...))->all();
    }

    public static function canDecide(): bool
    {
        $m = Ctx::member();

        return $m->isAdmin || $m->profile === 'COORDINATOR';
    }

    private function decidable(string $matterId): Matter
    {
        $matter = $this->access->getVisible($matterId);
        if (! self::canDecide()) {
            throw Errors::forbidden('Só coordenadores e administradores decidem autorizações de acordo.');
        }

        return $matter;
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array{0: list<array{dueDate: string, cents: int}>, 1: Carbon}
     */
    private static function conditions(AgreementSettings $settings, array $input): array
    {
        $installments = $input['installments'] ?? null;
        if (! $installments) {
            throw Errors::field('installments', 'Informe as parcelas autorizadas.');
        }
        try {
            AgreementRules::of($settings)->assertWritable($installments);
        } catch (AgreementRefusal $e) {
            throw Errors::field('installments', mb_strtoupper(mb_substr($e->getMessage(), 0, 1)).mb_substr($e->getMessage(), 1));
        }
        $expiresAt = Carbon::now('America/Sao_Paulo')->addDays($input['validDays'])->endOfDay()->startOfSecond()->utc();

        return [$installments, $expiresAt];
    }

    /** @return array<string, mixed> */
    private function view(AgreementAuthorization $a): array
    {
        $matter = $a->relationLoaded('matter') ? $a->matter : null;

        return [
            'id' => $a->id, 'matterId' => $a->matterId, 'status' => $a->status, 'expired' => $a->status === 'APPROVED' && ! $a->expiresAt?->isFuture(), 'reason' => $a->reason, 'fromAssistant' => $a->requestKey !== null,
            'requested' => (array) $a->requested, 'granted' => (array) $a->granted, 'note' => $a->note, 'expiresAt' => $a->expiresAt, 'createdAt' => $a->createdAt, 'decidedAt' => $a->decidedAt,
            'decidedBy' => $a->decidedById ? User::admin()->whereKey($a->decidedById)->value('name') : null,
        ] + ($matter ? ['matter' => ['id' => $matter->id, 'title' => $matter->title, 'number' => $matter->cnjNumber ? Validators::formatCnj($matter->cnjNumber) : null]] : []);
    }

    /** @param list<array{dueDate: string, cents: int}> $installments */
    private static function terms(array $installments): string
    {
        $count = count($installments);

        return ($count === 1 ? 'À vista, ' : "$count parcelas de ").AgreementRules::brl($installments[0]['cents']).', a primeira em '.AgreementRules::br($installments[0]['dueDate']);
    }

    /** @return array<string, mixed> */
    private static function entry(AgreementAuthorization $row): array
    {
        return ['entity' => 'Matter', 'entityId' => $row->matterId, 'after' => ['authorizationId' => $row->id, 'granted' => $row->granted, 'expiresAt' => $row->expiresAt?->toIso8601String()]];
    }
}
