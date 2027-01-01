<?php

namespace App\Modules\WhatsApp;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Errors\Errors;
use App\Core\Jobs\JobsService;
use App\Core\Support\Pagination;
use App\Models\Contact;
use App\Models\Matter;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppConversationEvent;
use App\Models\WhatsAppConversationState;
use App\Models\WhatsAppGroup;
use App\Models\WhatsAppMessage;
use App\Modules\Captain\Office\OfficeAccountService;
use App\Modules\Documents\TemplatesService;
use App\Modules\Matters\MatterAccess;
use App\Modules\Messages\MessagesService;
use App\Modules\Tags\TagsService;
use App\Modules\WhatsApp\Qr\GroupPeople;
use App\Modules\WhatsApp\Qr\GroupsService;
use App\Modules\WhatsApp\Qr\QrConnection;
use App\Modules\WhatsApp\Qr\QrGroups;
use App\Modules\WhatsApp\Qr\QrMessage;
use App\Modules\WhatsApp\Qr\WahaException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/** Conversas do CRM: lista, mensagens, responsável, vínculo com o contato e o processo. */
class ConversationsService
{
    public const JOB_READ = 'whatsapp.read';

    private const PAGE = 30;

    private const MESSAGES = 50;

    public function __construct(private WhatsAppAccess $access, private WhatsAppPlatform $platform, private MatterAccess $matters, private JobsService $jobs, private TemplatesService $documents) {}

    /** Números que a pessoa atende e as conversas não lidas (contador do menu). @return array<string, mixed> */
    public function summary(): array
    {
        $ids = $this->access->connectionIds();
        $rows = WhatsAppConnection::query()->whereIn('id', $ids)->orderByRaw("status = 'DISCONNECTED'")->orderBy('connectedAt')->get();
        // Número desconectado só aparece no filtro se deixou conversa.
        $used = WhatsAppConversation::query()->whereIn('connectionId', $ids)->distinct()->pluck('connectionId')->flip();
        $open = fn () => $this->base($ids)->where('status', 'OPEN')->where(self::awake(...));
        $q = fn () => $open()->where(self::unread(...));
        $tagIds = $ids === [] ? [] : array_column(Db::tx(static fn () => Db::app()->select('SELECT DISTINCT unnest("tagIds") AS id FROM "WhatsAppConversation" WHERE "tenantId" = ? AND "connectionId" = ANY(?::text[])', [Ctx::tenantId(), Db::arrayParam($ids)])), 'id');

        return [
            'connections' => $rows->filter(static fn ($c) => $c->status !== 'DISCONNECTED' || isset($used[$c->id]))->map(static fn (WhatsAppConnection $c) => [
                'id' => $c->id, 'name' => $c->name, 'displayPhone' => $c->displayPhone, 'mode' => $c->mode, 'status' => $c->status, 'suspended' => $c->suspended, 'aiMode' => $c->aiMode,
                'needsPin' => $c->status === 'ACTIVE' && $c->mode === 'CLOUD' && $c->pinEnc === null, 'historySync' => $c->historySync, 'historyProgress' => $c->historyProgress, 'groups' => $c->mode === 'QR' && $c->groupsEnabled,
            ])->values()->all(),
            'unread' => $q()->count(),
            'mine' => $q()->where('assignedToId', Ctx::userId())->count(),
            'unassigned' => $q()->whereNull('assignedToId')->count(),
            // Listas com alguma conversa: viram filtros.
            'lists' => collect(TagsService::lookup([$tagIds]))->sortBy('name', SORT_NATURAL | SORT_FLAG_CASE)->values()->all(),
            // Algum número mostra os grupos: a lista ganha o filtro e o "Novo grupo".
            'groups' => $rows->contains(static fn ($c) => $c->mode === 'QR' && $c->status === 'ACTIVE' && $c->groupsEnabled),
            'transcription' => $this->platform->transcriptionKey() !== null,
            'ai' => OfficeAccountService::featureOn('whatsapp'),
            // Quantas conversas abertas há em cada caixa, e com quem estão.
            'boxes' => [
                'ALL' => $open()->count(), 'MINE' => $open()->where('assignedToId', Ctx::userId())->count(), 'UNASSIGNED' => $open()->whereNull('assignedToId')->count(),
                'UNREAD' => $q()->count(), 'FAVORITES' => $open()->where(self::favorite(...))->count(), 'GROUPS' => $open()->where('isGroup', true)->count(),
                'MENTIONS' => $open()->where(self::mentioned(...))->count(), 'CREATED' => $open()->where('createdById', Ctx::userId())->count(), 'PRIORITY' => $open()->where('priority', true)->count(),
                'SNOOZED' => $this->base($ids)->where('status', 'OPEN')->where('snoozedUntil', '>', Carbon::now())->count(),
            ],
            ...$this->staff($rows, $open()->whereNotNull('assignedToId')->groupBy('assignedToId')->selectRaw('"assignedToId" AS id, count(*) AS total')->toBase()->pluck('total', 'id')),
        ];
    }

    /**
     * Quem atende algum destes números e as equipes dessas pessoas, com as conversas abertas de cada um: as caixas da equipe.
     *
     * @param  Collection<int, WhatsAppConnection>  $connections
     * @param  Collection<string, int>  $open  conversas abertas por responsável
     * @return array{people: list<array{id: string, name: string, open: int}>, teams: list<array{id: string, name: string, open: int}>}
     */
    private function staff(Collection $connections, Collection $open): array
    {
        $ids = [];
        foreach ($connections->where('status', '<>', 'DISCONNECTED') as $c) {
            $ids += array_flip($this->access->userIds($c));
            if ($c->accessMode === 'ALL') {
                // Todo o escritório atende este número: os outros não acrescentam ninguém.
                break;
            }
        }
        $ids = array_map('strval', array_keys($ids));
        $people = $ids === [] ? [] : User::admin()->whereIn('id', $ids)->orderBy('name')->get(['id', 'name'])->map(static fn ($u) => ['id' => $u->id, 'name' => $u->name, 'open' => (int) ($open[$u->id] ?? 0)])->all();
        $members = $ids === [] ? collect() : TeamMember::query()->whereIn('userId', $ids)->get(['teamId', 'userId'])->groupBy('teamId');
        $teams = $members->isEmpty() ? [] : Team::query()->whereIn('id', $members->keys()->all())->orderBy('name')->get(['id', 'name'])
            ->map(static fn ($t) => ['id' => $t->id, 'name' => $t->name, 'open' => (int) $members[$t->id]->sum(static fn ($m) => (int) ($open[$m->userId] ?? 0))])->all();

        return ['people' => $people, 'teams' => $teams];
    }

    /** Fora do adiamento. */
    private static function awake($q): void
    {
        $q->whereNull('snoozedUntil')->orWhere('snoozedUntil', '<=', Carbon::now());
    }

    private static function favorite($q): void
    {
        $q->whereIn('id', self::mine()->whereNotNull('favoriteAt')->select('conversationId'));
    }

    /** Alguma nota interna menciona a pessoa. */
    private static function mentioned($q): void
    {
        $q->whereIn('id', WhatsAppConversationEvent::query()->whereRaw('"mentionIds" @> ?::text[]', [Db::arrayParam([Ctx::userId()])])->select('conversationId'));
    }

    /** Mensagem não lida pela equipe ou conversa que a própria pessoa marcou. */
    private static function unread($q): void
    {
        $q->where('unreadCount', '>', 0)->orWhereIn('id', self::mine()->where('markedUnread', true)->select('conversationId'));
    }

    private static function mine()
    {
        return WhatsAppConversationState::query()->where('userId', Ctx::userId());
    }

    /** @param list<string> $ids */
    private function base(array $ids)
    {
        // Conversa sem nenhuma mensagem é a que alguém abriu e ainda não escreveu: só aparece para quem a abriu.
        return WhatsAppConversation::query()->whereIn('connectionId', $ids)->where(static fn ($q) => $q->whereNotNull('lastMessageAt')->orWhere('assignedToId', Ctx::userId()));
    }

    /** @param array{box: string, status?: string, sort?: string, assignedToId?: string, teamId?: string, tagId?: string, q?: string, connectionId?: string, contactId?: string, matterId?: string, cursor?: string} $f @return array<string, mixed> */
    public function list(array $f): array
    {
        $ids = $this->access->connectionIds();
        $q = $this->base(isset($f['connectionId']) ? array_values(array_intersect($ids, [$f['connectionId']])) : $ids);
        $term = trim((string) ($f['q'] ?? ''));
        match ($f['box']) {
            'MINE' => $q->where('assignedToId', Ctx::userId()),
            'UNASSIGNED' => $q->whereNull('assignedToId'),
            'UNREAD' => $q->where(self::unread(...)),
            'FAVORITES' => $q->where(self::favorite(...)),
            'GROUPS' => $q->where('isGroup', true),
            'MENTIONS' => $q->where(self::mentioned(...)),
            'CREATED' => $q->where('createdById', Ctx::userId()),
            'PRIORITY' => $q->where('priority', true),
            default => null,
        };
        $status = $f['status'] ?? match (true) {
            in_array($f['box'], ['CLOSED', 'SNOOZED'], true) => $f['box'],
            // `ANY`, para escolher o destino de um encaminhamento, e a ficha do contato ou do processo: todas.
            $f['box'] === 'ANY', $f['box'] === 'ALL' && (isset($f['contactId']) || isset($f['matterId'])) => null,
            // A pesquisa acha também a adiada: os aplicativos já instalados não têm outro caminho até ela.
            $term !== '' => 'ANY_OPEN',
            default => 'OPEN',
        };
        match ($status) {
            'OPEN' => $q->where('status', 'OPEN')->where(self::awake(...)),
            'ANY_OPEN' => $q->where('status', 'OPEN'),
            'SNOOZED' => $q->where('status', 'OPEN')->where('snoozedUntil', '>', Carbon::now()),
            'CLOSED' => $q->where('status', 'CLOSED'),
            default => null,
        };
        if (! empty($f['assignedToId'])) {
            $q->where('assignedToId', $f['assignedToId']);
        }
        if (! empty($f['teamId'])) {
            $q->whereIn('assignedToId', TeamMember::query()->where('teamId', $f['teamId'])->select('userId'));
        }
        if (! empty($f['contactId'])) {
            $q->where('contactId', $f['contactId']);
        }
        if (! empty($f['matterId'])) {
            $q->where('matterId', $this->matters->getVisible($f['matterId'])->id);
        }
        if (! empty($f['tagId'])) {
            TagsService::filter($q, [$f['tagId']]);
        }
        if ($term !== '') {
            $like = '%'.Db::likeEscape($term).'%';
            $digits = (string) preg_replace('/\D+/', '', $term);
            $q->where(static function ($w) use ($like, $digits) {
                $w->whereRaw('f_unaccent(lower(coalesce("profileName", \'\'))) LIKE f_unaccent(lower(?))', [$like])
                    ->orWhereIn('contactId', Contact::query()->whereNull('deletedAt')->whereRaw('f_unaccent(lower(name)) LIKE f_unaccent(lower(?))', [$like])->select('id'));
                if (strlen($digits) >= 4) {
                    $w->orWhere('waId', 'like', "%$digits%");
                }
            });
        }
        $offset = Pagination::decodeCursor($f['cursor'] ?? null);
        if ($f['box'] !== 'ANY') {
            $q->orderByRaw('(SELECT s."pinnedAt" FROM "WhatsAppConversationState" s WHERE s."conversationId" = "WhatsAppConversation"."id" AND s."userId" = ?) DESC NULLS LAST', [Ctx::userId()]);
        }
        match ($f['sort'] ?? 'RECENT') {
            'OLDEST' => $q->orderByRaw('"lastMessageAt" ASC NULLS FIRST'),
            // Quem escreveu por último e não teve resposta vem antes, do que espera há mais tempo para o mais recente.
            'WAITING' => $q->orderByRaw('CASE WHEN "lastDirection" = \'IN\' THEN 0 ELSE 1 END')->orderByRaw('CASE WHEN "lastDirection" = \'IN\' THEN "lastMessageAt" END ASC')->orderByRaw('"lastMessageAt" DESC NULLS LAST'),
            'STARTED' => $q->orderByDesc('createdAt'),
            'PRIORITY' => $q->orderByDesc('priority')->orderByRaw('"lastMessageAt" DESC NULLS FIRST'),
            default => $q->orderByRaw('"lastMessageAt" DESC NULLS FIRST'),
        };
        $rows = $q->orderBy('id')->offset($offset)->limit(self::PAGE + 1)->get()->all();

        return Pagination::toPage($this->present($rows), $offset, self::PAGE);
    }

    /** @param list<WhatsAppConversation> $rows @return list<array<string, mixed>> */
    private function present(array $rows): array
    {
        $pluck = static fn (string $k) => array_values(array_unique(array_filter(array_map(static fn ($r) => $r->{$k}, $rows))));
        $contacts = Contact::query()->whereIn('id', $pluck('contactId'))->whereNull('deletedAt')->get(['id', 'name', 'isClient'])->keyBy('id');
        $users = User::admin()->whereIn('id', $pluck('assignedToId'))->pluck('name', 'id');

        $states = self::mine()->whereIn('conversationId', $pluck('id'))->get()->keyBy('conversationId');
        $tags = TagsService::lookup(array_map(static fn ($r) => $r->tagIds, $rows));
        $last = self::lastMessages($pluck('id'));
        $notes = ConversationLog::latestNotes($pluck('id'));
        $groupIds = array_values(array_map(static fn ($r) => $r->id, array_filter($rows, static fn ($r) => $r->isGroup)));
        $groups = $groupIds === [] ? collect() : WhatsAppGroup::query()->whereIn('conversationId', $groupIds)->get(['conversationId', 'size', 'leftAt', 'myRole', 'messagesAdminsOnly'])->keyBy('conversationId');

        return array_map(static function (WhatsAppConversation $r) use ($contacts, $users, $states, $tags, $last, $groups, $notes) {
            $state = $states->get($r->id);
            $message = $last->get($r->id);
            $contact = $r->contactId ? $contacts->get($r->contactId) : null;

            return [
                'id' => $r->id, 'connectionId' => $r->connectionId, 'phone' => Numbers::display($r->waId), 'profileName' => $r->profileName,
                'name' => $contact->name ?? $r->profileName ?? Numbers::display($r->waId) ?? ($r->isGroup ? 'Grupo' : 'Contato sem número'),
                'contact' => $contact ? ['id' => $contact->id, 'name' => $contact->name, 'isClient' => $contact->isClient] : null,
                'assignedTo' => $r->assignedToId ? ['id' => $r->assignedToId, 'name' => $users[$r->assignedToId] ?? 'Usuário'] : null,
                'status' => $r->status, 'aiState' => $r->aiState, 'handoffReason' => $r->handoffReason, 'unread' => $r->unreadCount,
                'lastMessageAt' => $r->lastMessageAt?->toIso8601String(), 'lastPreview' => $r->lastPreview, 'lastDirection' => $r->lastDirection,
                // Para a lista mostrar o ícone do tipo e a situação do envio, como no WhatsApp; `lastPreview` segue para os aplicativos.
                'lastMessage' => $message ? self::latest($r, $message) + ['status' => $message->status] : null,
                'windowEndsAt' => SendService::windowEndsAt($r)?->toIso8601String(), 'blocked' => $r->blockedAt !== null, 'isGroup' => $r->isGroup, 'photoAt' => $r->photoKey !== null ? $r->photoAt?->toIso8601String() : null, 'lists' => TagsService::present($r->tagIds, $tags),
                'pinned' => $state?->pinnedAt !== null, 'favorite' => $state?->favoriteAt !== null, 'muted' => $state?->mutedUntil?->isFuture() ?? false, 'markedUnread' => $state->markedUnread ?? false,
                'snoozedUntil' => $r->snoozedUntil?->isFuture() ? $r->snoozedUntil->toIso8601String() : null, 'priority' => $r->priority, 'startedAt' => $r->createdAt->toIso8601String(), 'lastNote' => $notes[$r->id] ?? null,
            ] + ($groups->has($r->id) ? ['group' => GroupsService::summary($groups->get($r->id))] : []);
        }, $rows);
    }

    /** A prévia da lista. Em grupo, com quem escreveu: o nome da agenda ou o do perfil, sem ler os membros de cada grupo. @return array<string, mixed> */
    private static function latest(WhatsAppConversation $c, WhatsAppMessage $m): array
    {
        $view = self::quoted($m);
        if (! $c->isGroup) {
            return $view;
        }
        $text = InboundService::readable($c, $m);
        $agenda = $m->authorPhone !== null ? ConversationStore::knownName($c->connectionId, $m->authorPhone) : null;

        return array_merge($view, $m->revokedAt === null && $text !== null ? ['text' => mb_substr($text, 0, 300), 'preview' => MessageParser::preview($m->type, $text)] : [],
            ['author' => $agenda ?? ($m->authorName !== null ? '~'.$m->authorName : null)]);
    }

    /** A última mensagem de cada conversa, pela mesma ordem da tela. @param list<string> $ids @return Collection<string, WhatsAppMessage> */
    private static function lastMessages(array $ids): Collection
    {
        return WhatsAppMessage::query()->whereIn('id', WhatsAppConversation::query()->whereIn('id', $ids)
            ->selectRaw('(SELECT m."id" FROM "WhatsAppMessage" m WHERE m."conversationId" = "WhatsAppConversation"."id" AND m."type" <> \'notice\' ORDER BY m."sentAt" DESC, m."seq" DESC LIMIT 1)'))
            ->get(['id', 'conversationId', 'type', 'body', 'payload', 'mediaName', 'mediaStatus', 'direction', 'status', 'revokedAt', 'authorId', 'authorName', 'authorPhone'])->keyBy('conversationId');
    }

    /** @return array<string, mixed> */
    public function get(string $id): array
    {
        $c = $this->access->conversation($id);
        $view = $this->present([$c])[0];
        $matter = $c->matterId ? Matter::query()->where('id', $c->matterId)->whereNull('deletedAt')->first(['id', 'title']) : null;
        $group = $c->isGroup ? WhatsAppGroup::query()->where('conversationId', $c->id)->first() : null;
        $visible = $matter && Matter::query()->where('id', $matter->id)->where($this->matters->visibilityWhere())->exists();

        return ($group ? ['group' => GroupsService::summary($group, GroupPeople::of($c, $group))] : []) + $view + [
            // Processo que a pessoa não vê: sabe que existe um vínculo, sem o nome.
            'matter' => $matter ? ['id' => $visible ? $matter->id : null, 'title' => $visible ? $matter->title : 'Processo restrito'] : null,
            'secrecy' => Transcriber::secret($c),
            'suggestions' => $view['contact'] === null && $c->waId !== null ? ConversationStore::matches($c->waId) : [],
        ];
    }

    // ---------------------------------------------------------------- mensagens

    /**
     * As mais recentes, ou as anteriores a `before`. Os avisos do grupo ("Ana saiu") só vão para quem os pede: os aplicativos já
     * instalados não os conhecem.
     *
     * @return array{items: list<array<string, mixed>>, hasMore: bool}
     */
    public function messages(string $id, ?string $before, bool $notices = false): array
    {
        $c = $this->access->conversation($id);
        $q = WhatsAppMessage::query()->where('conversationId', $c->id)->when(! $notices, static fn ($w) => $w->where('type', '<>', QrGroups::NOTICE));
        if ($before !== null) {
            $m = WhatsAppMessage::query()->where('id', $before)->where('conversationId', $c->id)->first() ?? throw Errors::notFound('Mensagem não encontrada.');
            $q->where(static fn ($w) => $w->where('sentAt', '<', $m->sentAt)->orWhere(static fn ($s) => $s->where('sentAt', $m->sentAt)->where('seq', '<', $m->seq)));
        }
        $rows = $q->orderByDesc('sentAt')->orderByDesc('seq')->limit(self::MESSAGES + 1)->get();
        $page = $rows->take(self::MESSAGES)->reverse()->values()->all();

        return ['items' => $this->presentMessages($c, $page), 'hasMore' => $rows->count() > self::MESSAGES];
    }

    /** @param list<WhatsAppMessage> $rows @return list<array<string, mixed>> */
    public function presentMessages(WhatsAppConversation $c, array $rows): array
    {
        $people = $c->isGroup ? GroupPeople::of($c) : null;
        $users = User::admin()->whereIn('id', array_values(array_unique(array_filter(array_map(static fn ($m) => $m->sentById, $rows)))))->pluck('name', 'id');
        $quoted = WhatsAppMessage::query()->where('conversationId', $c->id)->whereIn('wamid', array_values(array_unique(array_filter(array_map(static fn ($m) => $m->replyToWamid, $rows)))))->get()->keyBy('wamid');

        return array_map(static function (WhatsAppMessage $m) use ($users, $quoted, $people) {
            $q = $m->replyToWamid ? $quoted->get($m->replyToWamid) : null;
            $gone = $m->revokedAt !== null;
            $payload = (array) $m->payload;
            [$body, $mentions, $mentionsMe] = $people ? $people->mentions($m->body, $payload) : [$m->body, [], false];
            $author = $people && $m->authorId !== null ? $people->who($m->authorId, $m->authorPhone, $m->authorName) : null;
            $reactions = (array) $m->reactions;

            return [
                'id' => $m->id, 'clientId' => $m->clientId, 'direction' => $m->direction, 'origin' => $m->origin, 'type' => $m->type,
                'body' => $gone ? null : $body, 'payload' => $gone || $m->type === QrGroups::NOTICE ? null : $m->payload,
                'media' => $m->mediaStatus && ! $gone ? ['status' => $m->mediaStatus, 'mime' => $m->mediaMime, 'name' => $m->mediaName, 'size' => $m->mediaSize,
                    // Arquivo antigo do celular, que só é baixado quando alguém pede.
                    'onDemand' => $m->mediaStatus === 'FAILED' && $m->isHistory && str_contains((string) $m->mediaId, '@')] : null,
                'author' => $author['name'] ?? $m->authorName,
                'transcript' => $gone ? null : $m->transcript, 'transcriptStatus' => $m->transcriptStatus,
                'replyTo' => $q ? self::quoted($q, $people) : null,
                'reactions' => (object) array_intersect_key($reactions, ['in' => 1, 'out' => 1]), 'status' => $m->status, 'error' => $m->errorText,
                'sentBy' => $m->sentById ? ($users[$m->sentById] ?? 'Usuário') : null, 'sentAt' => $m->sentAt->toIso8601String(), 'edited' => $m->editedAt !== null, 'revoked' => $gone,
            ] + ($people ? [
                // Só nos grupos: cor e telefone de quem escreveu, pessoas marcadas, reação de cada um e os avisos.
                'authorId' => $author['id'] ?? null, 'authorPhone' => $author['phone'] ?? null, 'authorContactId' => $author['contactId'] ?? null,
                'mentions' => $gone ? [] : $mentions, 'mentionsMe' => ! $gone && $mentionsMe,
                'reactors' => self::reactors($reactions, $people),
                'notice' => $m->type === QrGroups::NOTICE ? QrGroups::noticeText($payload, $people) : null,
            ] : []);
        }, $rows);
    }

    /** Quem reagiu, e com o quê. @param array<string, mixed> $reactions @return list<array{emoji: string, name: string, me: bool}> */
    private static function reactors(array $reactions, GroupPeople $people): array
    {
        $out = empty($reactions['out']) ? [] : [['emoji' => (string) $reactions['out'], 'name' => GroupPeople::ME, 'me' => true]];
        $others = (array) ($reactions['people'] ?? []);
        foreach ($others as $jid => $emoji) {
            $out[] = ['emoji' => (string) $emoji, 'name' => $people->who((string) $jid)['name'], 'me' => false];
        }
        if ($others === [] && ! empty($reactions['in'])) {
            // Reação de antes de o Orvya guardar quem reagiu.
            $out[] = ['emoji' => (string) $reactions['in'], 'name' => 'Participante', 'me' => false];
        }

        return $out;
    }

    /** A mensagem citada: `preview` é o texto pronto dos aplicativos; o resto monta o ícone, a legenda e a miniatura. @return array<string, mixed> */
    private static function quoted(WhatsAppMessage $q, ?GroupPeople $people = null): array
    {
        $gone = $q->revokedAt !== null;
        $body = $people ? $people->mentions($q->body, (array) $q->payload)[0] : $q->body;
        $author = $people && $q->authorId !== null ? $people->who($q->authorId, $q->authorPhone, $q->authorName) : null;

        return [
            'id' => $q->id, 'direction' => $q->direction, 'preview' => $gone ? 'Mensagem apagada' : MessageParser::preview($q->type, $body),
            'type' => $gone ? 'revoked' : $q->type, 'text' => $gone || $body === null ? null : mb_substr($body, 0, 300),
            'mediaName' => $gone ? null : $q->mediaName, 'mediaReady' => ! $gone && $q->mediaStatus === 'READY',
        ] + ($author ? ['author' => $author['name'], 'authorId' => $author['id']] : []);
    }

    /** @return array<string, mixed> */
    public function message(WhatsAppMessage $m): array
    {
        return $this->presentMessages(WhatsAppConversation::query()->where('id', $m->conversationId)->firstOrFail(), [$m])[0];
    }

    /** Lida no Orvya e, para o cliente, com os dois riscos azuis. */
    public function read(string $id): void
    {
        $c = $this->access->conversation($id);
        $marked = self::mine()->where('conversationId', $id)->where('markedUnread', true)->update(['markedUnread' => false]);
        if ($c->unreadCount === 0) {
            if ($marked) {
                $this->access->changedFor(Ctx::userId(), $c);
            }

            return;
        }
        WhatsAppConversation::query()->where('id', $id)->update(['unreadCount' => 0]);
        $this->jobs->enqueue(self::JOB_READ, ['id' => $id, 'count' => $c->unreadCount], ['attempts' => 2]);
        $this->access->changed(WhatsAppConnection::query()->where('id', $c->connectionId)->firstOrFail(), $id);
    }

    /** @param int $count quantas estavam não lidas */
    public function markReadOutside(string $id, int $count): void
    {
        $c = WhatsAppConversation::query()->where('id', $id)->first();
        $connection = $c ? WhatsAppConnection::query()->where('id', $c->connectionId)->where('status', 'ACTIVE')->first() : null;
        if ($connection?->mode === 'QR') {
            // Aqui cada mensagem é confirmada pelo ID, e não só a última.
            $unread = WhatsAppMessage::query()->where('conversationId', $id)->where('direction', 'IN')->where('isHistory', false)->orderByDesc('sentAt')->orderByDesc('seq')->limit(max(1, min(50, $count)))->get();
            try {
                if ($unread->isNotEmpty()) {
                    app(QrConnection::class)->client($connection)->seen((string) $c->chatId, $unread->map(static fn ($m) => QrMessage::fullId($m, $c))->values()->all());
                }
            } catch (WahaException) {
                // Sem consequência no Orvya: o cliente só não vê a confirmação de leitura.
            }

            return;
        }
        $wamid = $c ? WhatsAppMessage::query()->where('conversationId', $id)->where('direction', 'IN')->where('isHistory', false)->orderByDesc('sentAt')->orderByDesc('seq')->value('wamid') : null;
        if ($connection && $wamid) {
            try {
                app(ConnectionService::class)->client($connection)->markRead($connection->phoneNumberId, $wamid);
            } catch (MetaException) {
                // Sem consequência no Orvya: o cliente só não vê a confirmação de leitura.
            }
        }
    }

    // ---------------------------------------------------------------- mudanças

    /** @param array{assignedToId?: ?string, status?: string, contactId?: ?string, matterId?: ?string, ai?: bool, priority?: bool, snoozedUntil?: ?string} $b @return array<string, mixed> */
    public function update(string $id, array $b): array
    {
        $c = $this->access->conversation($id);
        $connection = WhatsAppConnection::query()->where('id', $c->connectionId)->firstOrFail();
        $patch = [];
        if (array_key_exists('assignedToId', $b)) {
            if ($b['assignedToId'] !== null && ! in_array($b['assignedToId'], $this->access->userIds($connection), true)) {
                throw Errors::field('assignedToId', 'Escolha alguém que atende este número.');
            }
            $patch['assignedToId'] = $b['assignedToId'];
        }
        if (isset($b['status'])) {
            // Concluída: na próxima mensagem, a conversa recomeça e o Orvya IA pode atender de novo.
            $patch += $b['status'] === 'CLOSED' ? ['status' => 'CLOSED', 'aiState' => 'IDLE', 'handoffReason' => null, 'handoffAt' => null, 'unreadCount' => 0, 'snoozedUntil' => null, 'snoozedById' => null] : ['status' => 'OPEN'];
        }
        if (isset($b['priority'])) {
            $patch['priority'] = $b['priority'];
        }
        if (array_key_exists('snoozedUntil', $b)) {
            $until = $b['snoozedUntil'] !== null ? Carbon::parse($b['snoozedUntil'])->utc() : null;
            if ($until !== null && ($until->isPast() || $until->gt(Carbon::now()->addYear()))) {
                throw Errors::field('snoozedUntil', $until->isPast() ? 'Escolha um horário que ainda não passou.' : 'Escolha uma data em até um ano.');
            }
            // Adiar reabre a conversa fechada: é na hora marcada que alguém vai voltar a ela.
            $patch = array_merge($patch, ['snoozedUntil' => $until, 'snoozedById' => $until !== null ? Ctx::userId() : null], $until !== null ? ['status' => 'OPEN'] : []);
        }
        if (isset($b['ai'])) {
            $patch = array_merge($patch, ['aiState' => $b['ai'] ? 'IDLE' : 'HUMAN', 'handoffReason' => null, 'handoffAt' => null]);
        }
        if (array_key_exists('contactId', $b)) {
            if ($b['contactId'] !== null && ! Contact::query()->where('id', $b['contactId'])->whereNull('deletedAt')->exists()) {
                throw Errors::notFound('Contato não encontrado.');
            }
            $patch['contactId'] = $b['contactId'];
        }
        if (array_key_exists('matterId', $b) && $b['matterId'] !== $c->matterId) {
            // O vínculo é o que mantém a conversa fora do Orvya IA e da transcrição: só o tira quem vê o processo.
            if (Transcriber::secret($c) && ! Matter::query()->where('id', $c->matterId)->where($this->matters->visibilityWhere())->exists()) {
                throw Errors::forbidden('A conversa está ligada a um processo em segredo de justiça a que você não tem acesso. Peça a quem acompanha o processo para trocar o vínculo.');
            }
            $patch['matterId'] = $b['matterId'] !== null ? $this->matters->getVisible($b['matterId'])->id : null;
        }
        if ($patch !== []) {
            Db::tx(static function () use ($c, $patch) {
                $before = clone $c;
                $c->update($patch);
                self::record($before, $c);
            });
            if (($patch['status'] ?? null) === 'CLOSED') {
                // Como no WhatsApp: a conversa arquivada deixa de ficar fixada.
                WhatsAppConversationState::query()->where('conversationId', $id)->update(['pinnedAt' => null, 'markedUnread' => false]);
            }
            $this->access->changed($connection, $id);
        }

        return $this->get($id);
    }

    /** O que mudou entra no registro da conversa, com quem fez. */
    private static function record(WhatsAppConversation $before, WhatsAppConversation $after): void
    {
        $add = static fn (string $type, array $payload = []) => ConversationLog::add($after, $type, $payload, Ctx::userId());
        if ($before->assignedToId !== $after->assignedToId) {
            $add(ConversationLog::ASSIGNED, ['toId' => $after->assignedToId]);
        }
        if ($before->status !== $after->status) {
            $add($after->status === 'CLOSED' ? ConversationLog::CLOSED : ConversationLog::REOPENED);
        }
        if ($after->snoozedUntil !== null && ! ($before->snoozedUntil !== null && $before->snoozedUntil->eq($after->snoozedUntil))) {
            $add(ConversationLog::SNOOZED, ['until' => $after->snoozedUntil->toIso8601String()]);
        } elseif ($before->snoozedUntil?->isFuture() && $after->snoozedUntil === null && $after->status === 'OPEN') {
            $add(ConversationLog::WOKE);
        }
        if ($before->priority !== $after->priority) {
            $add($after->priority ? ConversationLog::PRIORITY : ConversationLog::UNPRIORITY);
        }
    }

    /** Abre (ou acha) a conversa com um telefone, para o escritório escrever primeiro. @param array{connectionId: string, phone: string, contactId?: ?string} $b @return array<string, mixed> */
    public function start(array $b): array
    {
        $connection = $this->access->connection($b['connectionId']);
        if ($connection->status !== 'ACTIVE') {
            throw Errors::conflict('WHATSAPP_RECONNECT_REQUIRED', 'Este número está desconectado.');
        }
        $waId = Numbers::fromContact($b['phone']) ?? throw Errors::field('phone', 'Informe o celular com DDD.');
        $contactId = $b['contactId'] ?? null;
        if ($contactId !== null && ! Contact::query()->where('id', $contactId)->whereNull('deletedAt')->exists()) {
            throw Errors::notFound('Contato não encontrado.');
        }
        $chat = $connection->mode === 'QR' ? $this->qrChat($connection, $waId) : ['waId' => $waId, 'bsuid' => null, 'chatId' => null];
        $row = Db::tx(function () use ($connection, $chat, $contactId) {
            $row = app(ConversationStore::class)->resolve($connection, $chat['waId'], $chat['bsuid'], null);
            $row->update(array_filter(['contactId' => $row->contactId ?? $contactId, 'assignedToId' => $row->assignedToId ?? Ctx::userId(), 'chatId' => $row->chatId ?? $chat['chatId'],
                'createdById' => $row->wasRecentlyCreated ? Ctx::userId() : null]));

            return $row;
        });

        return $this->get($row->id);
    }

    /**
     * Endereço da pessoa no WhatsApp, para o número por QR Code. Quem já conversou não é consultado de novo; para os demais, o
     * WhatsApp diz se o telefone existe e se é com ou sem o nono dígito.
     *
     * @return array{waId: ?string, bsuid: ?string, chatId: ?string}
     */
    private function qrChat(WhatsAppConnection $connection, string $waId): array
    {
        $known = WhatsAppConversation::query()->where('connectionId', $connection->id)->whereIn('waId', Numbers::variants($waId))->whereNotNull('chatId')->first();
        if ($known) {
            return ['waId' => $known->waId, 'bsuid' => $known->bsuid, 'chatId' => $known->chatId];
        }
        try {
            $found = app(QrConnection::class)->client($connection)->find($waId);
        } catch (WahaException) {
            throw Errors::rule('WHATSAPP_QR_FAILED', 'Não foi possível conferir este telefone no WhatsApp agora. Tente de novo em instantes.');
        }

        return $found ?? throw Errors::field('phone', 'Este telefone não tem WhatsApp.');
    }

    /**
     * Texto de uma resposta rápida com os dados do cliente e do processo. O que não tem valor fica como está e volta em
     * `missing`, para a pessoa completar antes de enviar. Sem contato vinculado, só o nome do perfil é conhecido.
     *
     * @return array{body: string, missing: list<string>}
     */
    public function fill(string $id, string $body): array
    {
        $c = $this->access->conversation($id);
        $contactId = $c->contactId && Contact::query()->where('id', $c->contactId)->whereNull('deletedAt')->exists() ? $c->contactId : null;
        $matterId = $c->matterId && Matter::query()->where('id', $c->matterId)->whereNull('deletedAt')->where($this->matters->visibilityWhere())->exists() ? $c->matterId : null;
        $values = array_filter($this->documents->values(['clientId' => $contactId, 'matterId' => $matterId]), static fn ($v) => $v !== '');
        if ($contactId === null && $c->profileName) {
            $values['cliente.nome'] = $c->profileName;
        }
        $body = MessagesService::fill($body, $values);
        preg_match_all('/\{\{\s*[a-z_]+\.[a-z_]+\s*\}\}/iu', $body, $m);

        return ['body' => $body, 'missing' => array_values(array_unique($m[0]))];
    }

    /** Quem pode ser responsável pela conversa. @return list<array{id: string, name: string}> */
    public function people(string $id): array
    {
        $c = $this->access->conversation($id);
        $ids = $this->access->userIds(WhatsAppConnection::query()->where('id', $c->connectionId)->firstOrFail());

        return User::admin()->whereIn('id', $ids)->orderBy('name')->get(['id', 'name'])->map(static fn ($u) => ['id' => $u->id, 'name' => $u->name])->all();
    }
}
