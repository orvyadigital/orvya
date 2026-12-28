<?php

namespace App\Modules\WhatsApp;

use App\Core\Context\Ctx;
use App\Core\Context\MemberCtx;
use App\Core\Errors\Errors;
use App\Core\Services\EventsService;
use App\Models\Membership;
use App\Models\TeamMember;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConnectionAccess;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppConversationState;
use Illuminate\Support\Carbon;

/**
 * Quem vê as conversas de cada número: administradores sempre; os demais, conforme a escolha do número (todo o
 * escritório ou as pessoas e equipes marcadas). O tempo real leva só ids: a tela busca o conteúdo com esta conferência.
 */
class WhatsAppAccess
{
    public function __construct(private EventsService $events, private WhatsAppPlatform $platform) {}

    public function assertAvailable(): void
    {
        if (! $this->platform->availableFor(Ctx::tenantId())) {
            throw Errors::forbidden('O WhatsApp no CRM não está disponível para o seu escritório.', 'FEATURE_DISABLED');
        }
    }

    /** @return list<string> ids dos números que a pessoa atende, inclusive os desconectados (o histórico continua) */
    public function connectionIds(?MemberCtx $m = null): array
    {
        $m ??= Ctx::member();
        $q = WhatsAppConnection::query();
        if (! $m->isAdmin) {
            $q->where(static fn ($w) => $w->where('accessMode', 'ALL')
                ->orWhereIn('id', WhatsAppConnectionAccess::query()->where(static fn ($a) => $a->where('userId', $m->userId)->when($m->teamIds !== [], static fn ($t) => $t->orWhereIn('teamId', $m->teamIds)))->select('connectionId')));
        }

        return $q->pluck('id')->all();
    }

    public function conversation(string $id): WhatsAppConversation
    {
        return WhatsAppConversation::query()->where('id', $id)->whereIn('connectionId', $this->connectionIds())->first()
            ?? throw Errors::notFound('Conversa não encontrada.');
    }

    public function connection(string $id): WhatsAppConnection
    {
        $c = WhatsAppConnection::query()->where('id', $id)->whereIn('id', $this->connectionIds())->first();

        return $c ?? throw Errors::notFound('Número não encontrado.');
    }

    /** @return list<string> pessoas ativas do escritório que atendem o número */
    public function userIds(WhatsAppConnection $c): array
    {
        $members = Membership::admin()->where('tenantId', $c->tenantId)->where('status', 'ACTIVE')->where('isCustomerPortal', false)->get(['userId', 'isAdmin']);
        if ($c->accessMode === 'ALL') {
            return $members->pluck('userId')->values()->all();
        }
        $access = WhatsAppConnectionAccess::admin()->where('tenantId', $c->tenantId)->where('connectionId', $c->id)->get(['userId', 'teamId']);
        $teams = $access->pluck('teamId')->filter()->values()->all();
        $chosen = $access->pluck('userId')->filter()
            ->merge($teams === [] ? [] : TeamMember::admin()->where('tenantId', $c->tenantId)->whereIn('teamId', $teams)->pluck('userId'))->flip();

        return $members->filter(static fn ($m) => $m->isAdmin || isset($chosen[$m->userId]))->pluck('userId')->values()->all();
    }

    /** Quem recebe o aviso de uma conversa: o responsável, se ainda atende o número; senão, todos os que atendem. @return list<string> */
    public function alertIds(WhatsAppConnection $c, WhatsAppConversation $conversation): array
    {
        $ids = $this->userIds($c);

        return in_array($conversation->assignedToId, $ids, true) ? [$conversation->assignedToId] : $ids;
    }

    /** Como `alertIds`, sem quem silenciou a conversa. @return list<string> */
    public function listenerIds(WhatsAppConnection $c, WhatsAppConversation $conversation): array
    {
        $muted = WhatsAppConversationState::admin()->where('tenantId', $c->tenantId)->where('conversationId', $conversation->id)->where('mutedUntil', '>', Carbon::now())->pluck('userId')->all();

        return array_values(array_diff($this->alertIds($c, $conversation), $muted));
    }

    /** @return list<string> */
    public static function adminIds(string $tenantId): array
    {
        return Membership::admin()->where('tenantId', $tenantId)->where('status', 'ACTIVE')->where('isCustomerPortal', false)->where('isAdmin', true)->pluck('userId')->all();
    }

    /** Avisa só as telas da própria pessoa: o que ela fixou, silenciou ou marcou. */
    public function changedFor(string $userId, WhatsAppConversation $conversation): void
    {
        $this->events->publish($userId, 'whatsapp.changed', ['connectionId' => $conversation->connectionId, 'conversationId' => $conversation->id], $conversation->tenantId);
    }

    /** Avisa as telas abertas de quem atende o número. @param ?list<string> $userIds quem atendia, quando o número já saiu do banco */
    public function changed(WhatsAppConnection $c, ?string $conversationId = null, ?array $userIds = null): void
    {
        foreach ($userIds ?? $this->userIds($c) as $userId) {
            $this->events->publish($userId, 'whatsapp.changed', array_filter(['connectionId' => $c->id, 'conversationId' => $conversationId]), $c->tenantId);
        }
    }
}
