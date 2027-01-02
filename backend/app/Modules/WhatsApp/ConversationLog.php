<?php

namespace App\Modules\WhatsApp;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Errors\Errors;
use App\Core\Shared\Permissions;
use App\Models\Alert;
use App\Models\User;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppConversationEvent;
use App\Models\WhatsAppMessage;
use App\Modules\Alerts\AlertsService;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Registro da conversa, só para a equipe: as notas internas e o que foi feito (passou a outra pessoa, fechou, adiou). Fica fora
 * de `WhatsAppMessage` de propósito: o envio, o Orvya IA e os aplicativos já instalados leem só as mensagens, e a nota nunca
 * corre o risco de chegar ao cliente.
 */
class ConversationLog
{
    public const NOTE = 'NOTE';

    public const ASSIGNED = 'ASSIGNED';

    public const CLOSED = 'CLOSED';

    public const REOPENED = 'REOPENED';

    public const SNOOZED = 'SNOOZED';

    public const WOKE = 'WOKE';

    public const PRIORITY = 'PRIORITY';

    public const UNPRIORITY = 'UNPRIORITY';

    private const LIMIT = 300;

    /** As notas não contam com os registros automáticos, que numa conversa movimentada as tirariam da tela. */
    private const NOTES = 1000;

    public function __construct(private WhatsAppAccess $access, private AlertsService $alerts) {}

    /** @param array<string, mixed> $payload @param ?string $userId quem fez; nulo, o sistema */
    public static function add(WhatsAppConversation $c, string $type, array $payload = [], ?string $userId = null): WhatsAppConversationEvent
    {
        return WhatsAppConversationEvent::query()->create(['tenantId' => $c->tenantId, 'conversationId' => $c->id, 'userId' => $userId, 'type' => $type, 'payload' => $payload === [] ? null : $payload]);
    }

    /**
     * O cliente escreveu (`MESSAGE`), ou uma mensagem do escritório não saiu (`UNSENT`): a conversa fechada reabre, e a adiada
     * volta às caixas antes da hora.
     *
     * @return array<string, mixed> o que gravar nela
     */
    public static function reopen(WhatsAppConversation $c, string $reason = 'MESSAGE'): array
    {
        if ($c->status === 'CLOSED') {
            self::add($c, self::REOPENED, ['reason' => $reason]);
        } elseif ($c->snoozedUntil !== null) {
            self::add($c, self::WOKE, ['reason' => $reason]);
        }

        return ['status' => 'OPEN', 'snoozedUntil' => null, 'snoozedById' => null];
    }

    /**
     * A mensagem do escritório falhou, ou ficou sem confirmação, depois que a tela já tinha seguido em frente: a conversa fechada
     * ou adiada volta às caixas, e quem escreveu recebe um aviso. Nada é enviado de novo: quem decide é a pessoa.
     */
    public function unsent(WhatsAppConnection $connection, string $messageId): void
    {
        $m = WhatsAppMessage::query()->where('id', $messageId)->where('origin', 'OFFICE')->whereIn('status', ['FAILED', 'UNCONFIRMED'])->first();
        if (! $m) {
            return;
        }
        $c = Db::tx(static function () use ($m) {
            $row = WhatsAppConversation::query()->where('id', $m->conversationId)->lockForUpdate()->firstOrFail();
            if ($row->status === 'CLOSED' || $row->snoozedUntil !== null) {
                $row->update(self::reopen($row, 'UNSENT'));
            }

            return $row;
        });
        $author = array_values(array_intersect($this->access->userIds($connection), [$m->sentById]));
        $this->notifyUnsent($c, $m, $author !== [] ? $author : $this->access->alertIds($connection, $c));
    }

    /** Os mais recentes, em ordem de leitura. @return array{items: list<array<string, mixed>>} */
    public function items(string $conversationId): array
    {
        $c = $this->access->conversation($conversationId);
        $latest = static fn (string $operator, int $limit) => WhatsAppConversationEvent::query()->where('conversationId', $c->id)->where('type', $operator, self::NOTE)
            ->orderByDesc('createdAt')->orderByDesc('id')->limit($limit)->select('id');
        $rows = WhatsAppConversationEvent::query()->where('conversationId', $c->id)
            ->where(static fn ($w) => $w->whereIn('id', $latest('=', self::NOTES))->orWhereIn('id', $latest('<>', self::LIMIT)))
            ->orderBy('createdAt')->orderBy('id')->get()->all();

        return ['items' => self::present($rows)];
    }

    /** @param list<string> $mentionIds @return array<string, mixed> */
    public function note(string $conversationId, string $body, array $mentionIds): array
    {
        $c = $this->access->conversation($conversationId);
        $connection = WhatsAppConnection::query()->where('id', $c->connectionId)->firstOrFail();
        // Só quem atende o número abre a conversa: mencionar outra pessoa não a deixaria ler a nota.
        $mentionIds = array_values(array_intersect($this->access->userIds($connection), array_unique($mentionIds)));
        $row = WhatsAppConversationEvent::query()->create([
            'tenantId' => $c->tenantId, 'conversationId' => $c->id, 'userId' => Ctx::userId(), 'type' => self::NOTE, 'body' => $body, 'mentionIds' => $mentionIds,
        ])->refresh();
        $this->access->changed($connection, $c->id);
        $this->notifyMentioned($c, array_values(array_diff($mentionIds, [Ctx::userId()])));

        return self::present([$row])[0];
    }

    /** Quem escreveu a nota a apaga; administradores e coordenadores, a de qualquer pessoa. */
    public function remove(string $id): void
    {
        $row = WhatsAppConversationEvent::query()->where('id', $id)->where('type', self::NOTE)->first() ?? throw Errors::notFound('Nota não encontrada.');
        $c = $this->access->conversation($row->conversationId);
        if (! self::canRemove($row)) {
            throw Errors::forbidden('Só quem escreveu a nota pode apagá-la.');
        }
        $row->delete();
        $this->access->changed(WhatsAppConnection::query()->where('id', $c->connectionId)->firstOrFail(), $c->id);
    }

    private static function canRemove(WhatsAppConversationEvent $row): bool
    {
        return $row->type === self::NOTE && ($row->userId === Ctx::userId() || Permissions::can(Ctx::member(), 'records.editOthers'));
    }

    /** @param list<WhatsAppConversationEvent> $rows @return list<array<string, mixed>> */
    private static function present(array $rows): array
    {
        $ids = [];
        foreach ($rows as $r) {
            array_push($ids, $r->userId, ((array) $r->payload)['toId'] ?? null, ...$r->mentionIds);
        }
        $names = User::admin()->whereIn('id', array_values(array_unique(array_filter($ids))))->pluck('name', 'id');
        $person = static fn (?string $id) => $id === null ? null : ['id' => $id, 'name' => $names[$id] ?? 'Usuário'];

        return array_map(static function (WhatsAppConversationEvent $r) use ($person) {
            $payload = (array) $r->payload;

            return [
                'id' => $r->id, 'type' => $r->type, 'by' => $person($r->userId), 'at' => $r->createdAt->toIso8601String(), 'body' => $r->body,
                'mentions' => array_map($person, $r->mentionIds), 'to' => $person($payload['toId'] ?? null), 'until' => $payload['until'] ?? null, 'reason' => $payload['reason'] ?? null,
                'canDelete' => self::canRemove($r),
            ];
        }, $rows);
    }

    /** A nota mais recente de cada conversa, para a prévia da lista. @param list<string> $conversationIds @return array<string, array{body: string, by: ?string, at: string}> */
    public static function latestNotes(array $conversationIds): array
    {
        if ($conversationIds === []) {
            return [];
        }
        $rows = WhatsAppConversationEvent::query()->whereIn('id', WhatsAppConversation::query()->whereIn('id', $conversationIds)
            ->selectRaw('(SELECT e."id" FROM "WhatsAppConversationEvent" e WHERE e."conversationId" = "WhatsAppConversation"."id" AND e."type" = \'NOTE\' ORDER BY e."createdAt" DESC, e."id" DESC LIMIT 1)'))->get();
        $names = User::admin()->whereIn('id', $rows->pluck('userId')->filter()->unique()->values()->all())->pluck('name', 'id');

        return $rows->mapWithKeys(static fn ($r) => [$r->conversationId => ['body' => mb_substr((string) $r->body, 0, 300), 'by' => $names[$r->userId] ?? null, 'at' => $r->createdAt->toIso8601String()]])->all();
    }

    /** O aviso diz quem mencionou e onde, sem o texto da nota. @param list<string> $userIds */
    private function notifyMentioned(WhatsAppConversation $c, array $userIds): void
    {
        if ($userIds === []) {
            return;
        }
        try {
            $author = User::admin()->where('id', Ctx::userId())->value('name') ?? 'Alguém';
            $this->alerts->notify($userIds, [
                'tenantId' => $c->tenantId, 'category' => 'OTHER', 'title' => $author.' mencionou você na conversa com '.self::nameOf($c).' no WhatsApp',
                'link' => '/app/crm/conversas/'.$c->id, 'prefKey' => 'whatsapp',
            ]);
        } catch (Throwable $e) {
            Log::warning('[WhatsApp] Aviso de menção não criado: '.$e->getMessage());
        }
    }

    /** Um aviso por conversa enquanto a pessoa não o lê, sem o texto da mensagem. @param list<string> $userIds */
    private function notifyUnsent(WhatsAppConversation $c, WhatsAppMessage $m, array $userIds): void
    {
        $link = '/app/crm/conversas/'.$c->id;
        $title = 'A mensagem para '.self::nameOf($c).' no WhatsApp '.($m->status === 'FAILED' ? 'não saiu' : 'ficou sem confirmação');
        try {
            $waiting = Alert::admin()->where('tenantId', $c->tenantId)->where('link', $link)->where('title', $title)->whereNull('readAt')->pluck('userId')->all();
            $this->alerts->notify(array_values(array_diff($userIds, $waiting)), [
                'tenantId' => $c->tenantId, 'category' => 'OTHER', 'title' => $title, 'body' => $m->errorText, 'link' => $link, 'prefKey' => 'whatsapp',
            ]);
        } catch (Throwable $e) {
            Log::warning('[WhatsApp] Aviso de mensagem não enviada não criado: '.$e->getMessage());
        }
    }

    public static function nameOf(WhatsAppConversation $c): string
    {
        return ($c->contactId ? $c->contact?->name : null) ?? $c->profileName ?? Numbers::display($c->waId) ?? ($c->isGroup ? 'um grupo' : 'um cliente');
    }
}
