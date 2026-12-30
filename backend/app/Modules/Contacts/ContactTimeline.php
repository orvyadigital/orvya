<?php

namespace App\Modules\Contacts;

use App\Core\Context\Ctx;
use App\Core\Context\MemberCtx;
use App\Core\Database\Db;
use App\Core\Errors\Errors;
use App\Core\Shared\Enums;
use App\Core\Shared\Permissions;
use App\Core\Support\Js;
use App\Core\Support\Pagination;
use App\Core\Support\Sanitize;
use App\Models\Activity;
use App\Models\Comment;
use App\Models\Consultation;
use App\Models\ConsultationNote;
use App\Models\Contact;
use App\Models\ContactMessage;
use App\Models\Document;
use App\Models\FinancialEntry;
use App\Models\Matter;
use App\Models\OdsignEnvelope;
use App\Models\User;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Modules\Activities\ActivityUtils;
use App\Modules\Odsign\OdsignCatalog;
use App\Modules\WhatsApp\MessageParser;
use App\Modules\WhatsApp\WhatsAppAccess;
use App\Modules\WhatsApp\WhatsAppPlatform;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * Tudo o que o escritório fez com o contato, numa linha do tempo só: conversas do WhatsApp, e-mails, atendimentos,
 * atividades concluídas, documentos, cobranças, assinaturas e comentários. Cada item segue a visibilidade do módulo dele,
 * então a linha não mostra o que a pessoa não veria abrindo a aba. As atividades em aberto ficam fora: a ficha as mostra
 * à parte, como o que ainda falta fazer.
 */
class ContactTimeline
{
    /** Filtros da tela; `CHARGE` reúne a cobrança criada e o pagamento. */
    public const TYPES = ['WHATSAPP', 'MESSAGE', 'NOTE', 'ACTIVITY', 'DOCUMENT', 'CHARGE', 'SIGNATURE', 'COMMENT'];

    private const TEXT = 600;

    private const DAY = '((("sentAt" AT TIME ZONE \'UTC\') AT TIME ZONE \'America/Sao_Paulo\')::date)';

    public function __construct(private WhatsAppAccess $whatsapp, private WhatsAppPlatform $platform) {}

    /** @return list<string> números cujas conversas a pessoa vê; vazio sem o módulo */
    private function connectionIds(): array
    {
        return $this->platform->availableFor(Ctx::tenantId()) ? $this->whatsapp->connectionIds() : [];
    }

    private static function visibleMessages(MemberCtx $m): Builder
    {
        return ContactMessage::query()->where(static fn ($q) => $q->whereNull('matterId')->orWhereHas('matter', ActivityUtils::visibleMatterWhere($m)));
    }

    /** Envelopes do contato, inclusive como um dos destinatários. */
    public static function envelopes(string $contactId, MemberCtx $m): Builder
    {
        return OdsignEnvelope::query()->whereNull('deletedAt')->where(ActivityUtils::visibleEnvelopeWhere($m))
            ->where(static fn ($q) => $q->where('contactId', $contactId)->orWhereRaw('"recipients" @> ?::jsonb', [json_encode([['contactId' => $contactId]])]));
    }

    /** Conversas do WhatsApp do contato nos números que a pessoa atende. */
    public function conversations(string $contactId): ?Builder
    {
        $ids = $this->connectionIds();

        return $ids === [] ? null : WhatsAppConversation::query()->where('contactId', $contactId)->where('isGroup', false)->whereIn('connectionId', $ids);
    }

    // ---------------------------------------------------------------- última interação

    /**
     * Datas em que o escritório e o contato se falaram (WhatsApp, e-mail e atendimento), só do que a pessoa vê. Consulta com
     * as colunas `cid` e `at`, uma passada por tabela, para a lista ordenar e filtrar sem repetir a busca a cada contato.
     *
     * @param  list<string>|null  $contactIds  só destes; nulo, de todo o escritório
     * @return array{0: string, 1: list<mixed>}
     */
    public function interactions(?array $contactIds = null): array
    {
        $m = Ctx::member();
        $tenantId = Ctx::tenantId();
        $parts = [
            self::visibleMessages($m)->where('tenantId', $tenantId)->when($contactIds !== null, static fn ($q) => $q->whereIn('contactId', $contactIds))
                ->selectRaw('"contactId" AS cid, "createdAt" AS at'),
            Consultation::query()->where('tenantId', $tenantId)->whereNull('deletedAt')->whereNotNull('lastNoteAt')->where(ActivityUtils::visibleConsultationWhere($m))
                ->when($contactIds !== null, static fn ($q) => $q->whereRaw('"clientIds" && ?::text[]', [Db::arrayParam($contactIds)]))
                ->selectRaw('unnest("clientIds") AS cid, "lastNoteAt" AS at'),
        ];
        $connections = $this->connectionIds();
        if ($connections !== []) {
            $parts[] = WhatsAppConversation::query()->where('tenantId', $tenantId)->whereIn('connectionId', $connections)->where('isGroup', false)
                ->whereNotNull('contactId')->whereNotNull('lastMessageAt')->when($contactIds !== null, static fn ($q) => $q->whereIn('contactId', $contactIds))
                ->selectRaw('"contactId" AS cid, "lastMessageAt" AS at');
        }
        $sql = [];
        $bindings = [];
        foreach ($parts as $part) {
            $base = $part->toBase();
            $sql[] = $base->toSql();
            array_push($bindings, ...$base->getBindings());
        }

        return [implode(' UNION ALL ', $sql), $bindings];
    }

    /** @param list<string> $contactIds @return array<string, string> contato => data da última interação */
    public function lastInteractions(array $contactIds): array
    {
        if ($contactIds === []) {
            return [];
        }
        [$sql, $bindings] = $this->interactions($contactIds);
        $rows = Db::app()->select("SELECT cid, max(at) AS at FROM ($sql) i WHERE cid = ANY(?::text[]) GROUP BY cid", [...$bindings, Db::arrayParam($contactIds)]);
        $out = [];
        foreach ($rows as $row) {
            $out[$row->cid] = self::iso($row->at);
        }

        return $out;
    }

    private static function iso(string $at): string
    {
        return Js::isoFromMs(Carbon::parse($at, 'UTC')->getTimestampMs());
    }

    // ---------------------------------------------------------------- linha do tempo

    /** Tipos que a pessoa pode ver neste escritório. @return list<string> */
    private function available(MemberCtx $m): array
    {
        $hidden = [];
        if (! Permissions::can($m, 'financial.access')) {
            $hidden[] = 'CHARGE';
        }
        if ($this->connectionIds() === []) {
            $hidden[] = 'WHATSAPP';
        }

        return array_values(array_diff(self::TYPES, $hidden));
    }

    /**
     * @param  array{types?: list<string>, q?: string, limit: int, cursor?: string}  $q
     * @return array{items: list<array<string, mixed>>, nextCursor: ?string, types: list<string>}
     */
    public function list(string $contactId, array $q): array
    {
        if (! Contact::query()->where('id', $contactId)->whereNull('deletedAt')->exists()) {
            throw Errors::notFound('Contato não encontrado.');
        }
        $m = Ctx::member();
        $available = $this->available($m);
        $types = ($q['types'] ?? []) === [] ? $available : array_values(array_intersect($available, $q['types']));
        $term = trim((string) ($q['q'] ?? ''));
        $offset = Pagination::decodeCursor($q['cursor'] ?? null);
        $parts = [];
        foreach ($types as $type) {
            array_push($parts, ...$this->source($type, $contactId, $m, $term === '' ? null : '%'.Db::likeEscape($term).'%'));
        }
        if ($parts === []) {
            return ['items' => [], 'nextCursor' => null, 'types' => $available];
        }
        $union = array_shift($parts)->toBase();
        foreach ($parts as $part) {
            $union->unionAll($part->toBase());
        }
        $rows = Db::app()->table($union, 't')->orderByDesc('at')->orderBy('kind')->orderBy('id')->offset($offset)->limit($q['limit'] + 1)->get()->all();
        $page = Pagination::toPage($rows, $offset, $q['limit']);

        return ['items' => $this->present($page['items']), 'nextCursor' => $page['nextCursor'], 'types' => $available];
    }

    /**
     * Consultas de um tipo, todas com as mesmas colunas: `kind`, `id`, `at` e `n` (mensagens do dia, no WhatsApp).
     *
     * @return list<Builder>
     */
    private function source(string $type, string $contactId, MemberCtx $m, ?string $like): array
    {
        $columns = static fn (string $kind, string $at) => "'$kind' AS kind, \"id\"::text AS id, $at AS at, 1 AS n";
        /** @param list<string> $fields */
        $match = static fn (Builder $query, array $fields) => $like === null ? $query : $query->where(static function ($w) use ($fields, $like) {
            foreach ($fields as $field) {
                $w->orWhereRaw(Db::textLike($field), [$like]);
            }
        });

        switch ($type) {
            case 'WHATSAPP':
                $conversations = $this->conversations($contactId);

                // Uma linha por conversa e dia: mensagem a mensagem, ela esconderia o resto do histórico.
                return $conversations === null ? [] : [
                    $match(WhatsAppMessage::query()->whereIn('conversationId', $conversations->select('id'))->where('type', '<>', 'notice')->whereNull('revokedAt'), ['body', 'transcript'])
                        ->selectRaw('\'WHATSAPP\' AS kind, (array_agg("id" ORDER BY "sentAt" DESC, "seq" DESC))[1]::text AS id, max("sentAt") AS at, count(*)::int AS n')
                        ->groupByRaw('"conversationId", '.self::DAY),
                ];

            case 'MESSAGE':
                // O WhatsApp aberto pelo aplicativo também fica aqui: é o único registro dele.
                return [$match(self::visibleMessages($m)->where('contactId', $contactId), ['subject', 'body'])->selectRaw($columns('MESSAGE', '"createdAt"'))];

            case 'NOTE':
                return [$match(ConsultationNote::query()->whereHas('consultation', static fn ($q) => $q->whereNull('deletedAt')->whereRaw('? = ANY("clientIds")', [$contactId])
                    ->where(ActivityUtils::visibleConsultationWhere($m))), ['contentHtml'])->selectRaw($columns('NOTE', '"occurredAt"'))];

            case 'ACTIVITY':
                return [$match(Activity::query()->whereNull('deletedAt')->where('type', '<>', 'RECORD')->where('status', '<>', 'OPEN')
                    ->where(ActivityUtils::ofContactWhere($contactId))->where(ActivityUtils::visibleActivityWhere($m)), ['title', 'description'])
                    ->selectRaw($columns('ACTIVITY', 'coalesce("completedAt", "updatedAt")'))];

            case 'DOCUMENT':
                return [$match(Document::query()->where('contactId', $contactId)->whereNull('deletedAt')->where(ActivityUtils::visibleDocumentWhere($m)), ['description', 'fileName'])
                    ->selectRaw($columns('DOCUMENT', '"createdAt"'))];

            case 'CHARGE':
                $entries = static fn () => $match(FinancialEntry::query()->where('counterpartId', $contactId)->where('direction', 'IN')->whereNull('deletedAt'), ['description']);

                // O pagamento é um dia, sem hora: o meio-dia o mantém no mesmo dia em qualquer fuso do país.
                return [
                    $entries()->selectRaw($columns('CHARGE', '"createdAt"')),
                    $entries()->where('settled', true)->whereNotNull('settledAt')->selectRaw($columns('PAYMENT', '("settledAt"::timestamp + interval \'15 hours\')')),
                ];

            case 'SIGNATURE':
                return [$match(self::envelopes($contactId, $m), ['subject'])->selectRaw($columns('SIGNATURE', 'coalesce("completedAt", "declinedAt", "voidedAt", "sentAt", "createdAt")'))];

            default:
                return [$match(Comment::query()->where('contactId', $contactId)->where('kind', 'MANUAL'), ['text'])->selectRaw($columns('COMMENT', '"createdAt"'))];
        }
    }

    /** Texto corrido, sem marcação, no tamanho da linha do tempo. */
    private static function text(?string $html): ?string
    {
        $text = Sanitize::plainText((string) preg_replace('~</(p|div|li|h[1-4]|blockquote|tr)>|<br\s*/?>~iu', ' ', (string) $html));

        return self::short(html_entity_decode($text, ENT_QUOTES | ENT_HTML5));
    }

    private static function short(?string $text): ?string
    {
        $text = trim((string) preg_replace('/\s+/u', ' ', (string) $text));

        return $text === '' ? null : (mb_strlen($text) > self::TEXT ? rtrim(mb_substr($text, 0, self::TEXT)).'…' : $text);
    }

    /**
     * @param  list<object>  $rows
     * @return list<array<string, mixed>>
     */
    private function present(array $rows): array
    {
        $ids = [];
        foreach ($rows as $row) {
            $ids[$row->kind][] = $row->id;
        }
        $load = static fn (string $model, string ...$kinds): Collection => ($wanted = array_unique(array_merge(...array_map(static fn ($k) => $ids[$k] ?? [], $kinds)))) === []
            ? collect() : $model::query()->whereIn('id', $wanted)->get()->keyBy('id');
        $entries = $load(FinancialEntry::class, 'CHARGE', 'PAYMENT');
        $records = [
            'WHATSAPP' => $load(WhatsAppMessage::class, 'WHATSAPP'), 'MESSAGE' => $load(ContactMessage::class, 'MESSAGE'), 'NOTE' => $load(ConsultationNote::class, 'NOTE'),
            'ACTIVITY' => $load(Activity::class, 'ACTIVITY'), 'DOCUMENT' => $load(Document::class, 'DOCUMENT'), 'CHARGE' => $entries, 'PAYMENT' => $entries,
            'SIGNATURE' => $load(OdsignEnvelope::class, 'SIGNATURE'), 'COMMENT' => $load(Comment::class, 'COMMENT'),
        ];
        $consultations = Consultation::query()->whereIn('id', $records['NOTE']->pluck('consultationId')->unique()->values()->all())->get(['id', 'subject', 'matterId'])->keyBy('id');
        $items = [];
        $matterIds = [];
        $userIds = [];
        foreach ($rows as $row) {
            $record = $records[$row->kind]->get($row->id);
            if (! $record) {
                continue;
            }
            $item = match ($row->kind) {
                'WHATSAPP' => self::whatsappItem($record, (int) $row->n),
                'MESSAGE' => [
                    'title' => $record->channel === 'EMAIL' ? ($record->subject ?? 'E-mail') : 'Mensagem pelo WhatsApp', 'text' => self::short($record->body),
                    'by' => $record->sentById, 'channel' => $record->channel, 'matterId' => $record->matterId,
                ],
                'NOTE' => [
                    'title' => $consultations->get($record->consultationId)->subject ?? 'Atendimento', 'text' => self::text($record->contentHtml), 'by' => $record->authorId,
                    'targetId' => $record->consultationId, 'matterId' => $consultations->get($record->consultationId)?->matterId,
                ],
                'ACTIVITY' => [
                    'title' => $record->title, 'text' => self::text($record->completionResult ?? $record->description), 'by' => $record->completedById,
                    'status' => Enums::ACTIVITY_STATUS_LABEL[$record->status] ?? null, 'activityType' => $record->type, 'matterId' => $record->matterId,
                ],
                'DOCUMENT' => ['title' => $record->description, 'text' => $record->fileName, 'by' => $record->createdById, 'matterId' => $record->matterId],
                'CHARGE' => ['title' => $record->description, 'value' => $record->value, 'dueDate' => ActivityUtils::isoOf($record->dueDate), 'by' => $record->createdById, 'matterId' => $record->matterId],
                'PAYMENT' => ['title' => $record->description, 'value' => $record->chargePaidValue ?? $record->value, 'dateOnly' => true, 'matterId' => $record->matterId],
                'SIGNATURE' => [
                    'title' => $record->subject, 'text' => $record->recipientsText !== '' ? 'Para: '.self::short($record->recipientsText) : null, 'by' => $record->createdById,
                    'status' => OdsignCatalog::statusLabel($record->status, $record->statusLabel), 'matterId' => $record->matterId,
                ],
                default => ['title' => 'Comentário', 'text' => self::short($record->text), 'by' => $record->authorId],
            };
            $matterIds[] = $item['matterId'] ?? null;
            $userIds[] = $item['by'] ?? null;
            $items[] = ['id' => "$row->kind:$row->id", 'kind' => $row->kind, 'at' => self::iso($row->at)] + $item + ['targetId' => $row->id];
        }
        $names = User::admin()->whereIn('id', array_values(array_unique(array_filter($userIds))))->pluck('name', 'id');
        $matters = Matter::query()->whereIn('id', array_values(array_unique(array_filter($matterIds))))->where(ActivityUtils::visibleMatterWhere(Ctx::member()))->pluck('title', 'id');

        return array_map(static function (array $item) use ($names, $matters) {
            $matterId = $item['matterId'] ?? null;
            unset($item['matterId']);
            // O nome de quem escreveu pelo WhatsApp já vem pronto na mensagem.
            $by = $item['byName'] ?? (isset($item['by']) ? ($names[$item['by']] ?? null) : null);
            unset($item['byName']);

            return ['by' => $by, 'matter' => $matterId !== null && isset($matters[$matterId]) ? ['id' => $matterId, 'title' => $matters[$matterId]] : null]
                + $item + ['text' => null, 'status' => null, 'dateOnly' => false];
        }, $items);
    }

    /** @return array<string, mixed> */
    private static function whatsappItem(WhatsAppMessage $m, int $count): array
    {
        return [
            'title' => 'Conversa no WhatsApp', 'text' => MessageParser::preview($m->type, $m->body), 'direction' => $m->direction, 'count' => $count,
            'by' => $m->direction === 'OUT' ? $m->sentById : null, 'byName' => $m->direction === 'OUT' && $m->origin === 'AI' ? 'Orvya IA' : null,
            'targetId' => $m->conversationId,
        ];
    }
}
