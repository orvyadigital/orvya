<?php

namespace App\Modules\Alerts;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Errors\Errors;
use App\Core\Services\EventsService;
use App\Core\Shared\Enums;
use App\Core\Support\Js;
use App\Core\Support\Pagination;
use App\Models\Activity;
use App\Models\Alert;
use App\Models\Consultation;
use App\Models\Document;
use App\Models\HearingSuggestionFeedback;
use App\Models\Matter;
use App\Models\Movement;
use App\Modules\Activities\ActivityUtils;
use Closure;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB as Database;

/** Central de notificações do usuário (lógica de alerts.controller.ts). */
class AlertsInboxService
{
    public function __construct(
        private EventsService $events,
        private MovementSuggestionsService $movementSuggestions,
        private AlertContextService $alertContext,
        private PushService $push,
    ) {}

    /**
     * Registro do aviso (coluna do `Alert` → modelo): o processo do andamento, a atividade, o documento ou o
     * atendimento. Quem deixa de ver o registro deixa de ver o aviso.
     */
    public const SCOPES = [
        'movementMatterId' => Matter::class,
        'activityId' => Activity::class,
        'documentId' => Document::class,
        'consultationId' => Consultation::class,
        'matterId' => Matter::class,
    ];

    /** Regra de visibilidade do registro para o membro atual. */
    private static function visible(string $column): Closure
    {
        $m = Ctx::member();

        return match ($column) {
            'movementMatterId' => ActivityUtils::visibleMatterWhere($m),
            'activityId' => ActivityUtils::visibleActivityWhere($m),
            'documentId' => ActivityUtils::visibleDocumentWhere($m),
            'consultationId' => ActivityUtils::visibleConsultationWhere($m),
            'matterId' => ActivityUtils::visibleMatterWhere($m),
        };
    }

    /**
     * O acesso pode ter sido revogado depois da entrega: lista, contadores e ações usam a mesma regra. O banco confere aviso a
     * aviso, porque os avisos não são apagados, e buscar os ids de todos ficaria mais lento a cada mês.
     */
    public static function accessibleWhere(): Closure
    {
        return static function ($q) {
            $q->where('userId', Ctx::userId());
            foreach (self::SCOPES as $column => $model) {
                $record = $model::query()->whereColumn((new $model)->qualifyColumn('id'), "Alert.$column")->where(self::visible($column))->toBase();
                $q->where(static fn ($w) => $w->whereNull("Alert.$column")->orWhereExists($record));
            }
        };
    }

    /** Mesma regra de `accessibleWhere`, conferida só para este alerta (sem varrer todos os do usuário). */
    public function own(string $id): Alert
    {
        $a = Alert::query()->where('id', $id)->where('userId', Ctx::userId())->first();
        if (! $a) {
            throw Errors::notFound();
        }
        foreach (self::SCOPES as $column => $model) {
            if ($a->{$column} && ! $model::query()->where('id', $a->{$column})->where(self::visible($column))->exists()) {
                throw Errors::notFound();
            }
        }

        return $a;
    }

    /**
     * Um aviso com o vínculo, como na lista: a notificação do Android e o aviso tocado no celular leem só este.
     *
     * @return array<string, mixed>
     */
    public function detail(string $id): array
    {
        [$row] = $this->alertContext->decorate([$this->own($id)->toArray()]);

        return $row;
    }

    /** Aviso na lixeira ou fora dela: listas, contadores e ações em massa só veem os de fora. */
    private static function inTrash(bool $trashed): Closure
    {
        return static fn ($q) => $trashed ? $q->whereNotNull('trashedAt') : $q->whereNull('trashedAt');
    }

    /** @param array<string, mixed> $q */
    public function list(array $q): array
    {
        $offset = Pagination::decodeCursor($q['cursor'] ?? null);
        $where = self::accessibleWhere();
        $filtered = static function ($query) use ($where, $q) {
            $query->where($where)->where(self::inTrash(! empty($q['trashed'])));
            if (! empty($q['category'])) {
                $query->where('category', $q['category']);
            }
            if (! empty($q['important'])) {
                $query->where('important', true);
            }
            if (! empty($q['unread'])) {
                $query->whereNull('readAt');
            } elseif (! empty($q['read'])) {
                $query->whereNotNull('readAt');
            }
        };
        $rows = Alert::query()->where($filtered)->orderByDesc('createdAt')->orderByDesc('id')->offset($offset)->limit($q['limit'] + 1)->get()->all();
        $total = Alert::query()->where($filtered)->count();
        $page = Pagination::toPage($rows, $offset, $q['limit'], $total);
        $items = array_map(static fn (Alert $a) => $a->toArray(), $page['items']);
        $page['items'] = $this->alertContext->decorate($this->movementSuggestions->decorate($items));

        return $page;
    }

    public function counts(): array
    {
        $accessible = self::accessibleWhere();
        $where = static fn ($q) => $q->where($accessible)->where(self::inTrash(false))->whereNull('readAt');
        $groups = Alert::query()->where($where)->select('category', Database::raw('count(*) as n'))->groupBy('category')->toBase()->get();
        $important = Alert::query()->where($where)->where('important', true)->count();
        $byCategory = array_fill_keys(Enums::ALERT_CATEGORIES, 0);
        $unread = 0;
        foreach ($groups as $group) {
            $byCategory[$group->category] = (int) $group->n;
            $unread += (int) $group->n;
        }

        // O ícone do app soma os escritórios da pessoa. Quem acessa a conta pelo suporte só vê o escritório aberto.
        $others = Ctx::get()->impersonatedBy ? 0 : $this->push->unreadCount(Ctx::userId(), Ctx::tenantId());

        return ['unread' => $unread, 'important' => $important, 'byCategory' => $byCategory, 'otherOffices' => $others];
    }

    /** Ações em massa valem para a aba aberta: categoria, importantes ou todas. @param array{category?: string, important?: bool} $b */
    private static function bulkScope(array $b): Closure
    {
        return static function ($q) use ($b) {
            if (Js::truthy($b['category'] ?? null)) {
                $q->where('category', $b['category']);
            }
            if (! empty($b['important'])) {
                $q->where('important', true);
            }
        };
    }

    /** @param array{category?: string, important?: bool} $b */
    public function readAll(array $b): array
    {
        $now = Carbon::now();
        $count = Alert::query()->where(self::accessibleWhere())->where(self::inTrash(false))->whereNull('readAt')->where('createdAt', '<=', $now)->where(self::bulkScope($b))->update(['readAt' => $now]);
        $this->events->publish(Ctx::userId(), 'alert.read', []);

        return ['updated' => $count];
    }

    /** @param array{category?: string, important?: bool} $b */
    public function unreadAll(array $b): array
    {
        $count = Alert::query()->where(self::accessibleWhere())->where(self::inTrash(false))->whereNotNull('readAt')->where(self::bulkScope($b))->update(['readAt' => null]);
        $this->events->publish(Ctx::userId(), 'alert.updated', []);

        return ['updated' => $count];
    }

    /**
     * Seleção do painel do sino: ler, voltar a não lido, excluir (vai para a lixeira, já lido) e restaurar. O aviso que
     * mudou depois de visto (novo andamento no mesmo grupo) tem outro `createdAt` e fica como está.
     *
     * @param  array{action: string, items?: list<array{id: string, createdAt: string}>, scope?: array{category?: string, unread?: bool, before: string}}  $b
     */
    public function bulk(array $b): array
    {
        $items = $b['items'] ?? null;
        $scope = $b['scope'] ?? null;
        if (($items === null) === ($scope === null)) {
            throw Errors::field('items', 'Escolha as notificações ou a aba inteira.');
        }
        $at = static fn (string $value) => Carbon::parse($value)->utc();
        $query = Alert::query()->where(self::accessibleWhere())->where(self::inTrash($b['action'] === 'RESTORE'));
        if ($items !== null) {
            $query->where(static function ($q) use ($items, $at) {
                foreach ($items as $item) {
                    $q->orWhere(static fn ($w) => $w->where('id', $item['id'])->where('createdAt', $at($item['createdAt'])));
                }
            });
        } else {
            $query->where('createdAt', '<=', $at($scope['before']))->where(self::bulkScope($scope));
            if (! empty($scope['unread'])) {
                $query->whereNull('readAt');
            }
        }
        $now = Carbon::now();
        $count = match ($b['action']) {
            'READ' => $query->whereNull('readAt')->update(['readAt' => $now]),
            'UNREAD' => $query->whereNotNull('readAt')->update(['readAt' => null]),
            // Quem já estava lido guarda a data da leitura.
            'TRASH' => $query->update(['trashedAt' => $now, 'readAt' => Database::raw('coalesce("readAt", now() at time zone \'utc\')')]),
            'RESTORE' => $query->update(['trashedAt' => null]),
        };
        $this->events->publish(Ctx::userId(), $b['action'] === 'READ' ? 'alert.read' : 'alert.updated', []);

        return ['updated' => $count];
    }

    /** @param array{createdAt?: string} $b */
    public function read(string $id, array $b): Alert
    {
        $a = $this->own($id);
        // Não marca como lidos os novos andamentos que chegaram depois da versão visualizada.
        $createdAt = Js::truthy($b['createdAt'] ?? null) ? Carbon::parse($b['createdAt'])->utc() : $a->createdAt;
        Alert::query()->where('id', $a->id)->where('userId', Ctx::userId())->where('createdAt', $createdAt)->whereNull('readAt')->update(['readAt' => Carbon::now()]);
        $this->events->publish(Ctx::userId(), 'alert.read', ['id' => $id]);

        // O acesso já foi conferido acima; só relê a linha atualizada.
        return Alert::query()->where('id', $a->id)->where('userId', Ctx::userId())->firstOrFail();
    }

    public function unread(string $id): Alert
    {
        $a = $this->own($id);
        // Não lido não fica na lixeira: a lista de não lidas e o contador do sino mostram o mesmo aviso.
        $a->update(['readAt' => null, 'trashedAt' => null]);
        $this->events->publish(Ctx::userId(), 'alert.updated', ['id' => $id]);

        return $a;
    }

    public function important(string $id, bool $important): Alert
    {
        $a = $this->own($id);
        $a->update(['important' => $important]);
        $this->events->publish(Ctx::userId(), 'alert.updated', ['id' => $id]);

        return $a;
    }

    public function handledSuggestion(string $id, string $movementId): array
    {
        $alert = $this->own($id);
        if (! in_array($movementId, $alert->movementIds, true)) {
            throw Errors::notFound();
        }
        Db::app()->update('UPDATE "Alert" SET "handledMovementIds" = array_append("handledMovementIds", ?::text) WHERE "tenantId" = ? AND id = ? AND "userId" = ? AND NOT (? = ANY("handledMovementIds"))', [$movementId, Ctx::tenantId(), $id, Ctx::userId(), $movementId]);
        $this->events->publish(Ctx::userId(), 'alert.updated', ['id' => $id]);

        return ['ok' => true];
    }

    /**
     * Polegar para cima/baixo na badge. Os dados gravados são recalculados no servidor a partir do andamento
     * (o que o usuário viu), sem confiar no corpo da requisição; um voto por usuário e andamento.
     */
    public function suggestionFeedback(string $id, string $movementId, string $vote): array
    {
        $alert = $this->own($id);
        if (! in_array($movementId, $alert->movementIds, true)) {
            throw Errors::notFound();
        }
        [$row] = $this->movementSuggestions->decorate([$alert->toArray()], false);
        $suggestion = null;
        foreach ($row['hearingSuggestions'] ?? [] as $item) {
            if ($item['movementId'] === $movementId) {
                $suggestion = $item;
                break;
            }
        }
        $this->recordVote($suggestion, $movementId, $vote, $alert->id);
        $this->events->publish(Ctx::userId(), 'alert.updated', ['id' => $id]);

        return ['ok' => true, 'vote' => $vote];
    }

    /** Desfaz o voto manual do usuário (a aplicação pela badge continua registrada). */
    public function removeSuggestionFeedback(string $id, string $movementId): array
    {
        $alert = $this->own($id);
        if (! in_array($movementId, $alert->movementIds, true)) {
            throw Errors::notFound();
        }
        HearingSuggestionFeedback::query()->where('userId', Ctx::userId())->where('movementId', $movementId)->where('source', 'USER')->delete();
        $this->events->publish(Ctx::userId(), 'alert.updated', ['id' => $id]);

        return ['ok' => true];
    }

    /** Sugestões da lista de andamentos do processo: dispensam aviso e seguem a visibilidade do processo. */
    public function matterSuggestions(string $id): array
    {
        return ['items' => $this->movementSuggestions->forMatter($id)];
    }

    /** O voto vale para o andamento: ocultar aqui também oculta a sugestão no aviso, e vice-versa. */
    public function matterSuggestionFeedback(string $id, string $movementId, string $vote): array
    {
        $suggestion = null;
        foreach ($this->movementSuggestions->forMatter($id, false) as $item) {
            if ($item['movementId'] === $movementId) {
                $suggestion = $item;
                break;
            }
        }
        $this->recordVote($suggestion, $movementId, $vote);
        $this->events->publish(Ctx::userId(), 'alert.updated', ['movementId' => $movementId]);

        return ['ok' => true, 'vote' => $vote];
    }

    public function removeMatterSuggestionFeedback(string $id, string $movementId): array
    {
        $this->movementSuggestions->assertMovement($id, $movementId);
        HearingSuggestionFeedback::query()->where('userId', Ctx::userId())->where('movementId', $movementId)->where('source', 'USER')->delete();
        $this->events->publish(Ctx::userId(), 'alert.updated', ['movementId' => $movementId]);

        return ['ok' => true];
    }

    /** @param array<string, mixed>|null $suggestion */
    private function recordVote(?array $suggestion, string $movementId, string $vote, ?string $alertId = null): void
    {
        $movement = $suggestion ? Movement::query()->where('id', $movementId)->first(['id', 'contentHtml']) : null;
        if (! $suggestion || ! $movement) {
            throw Errors::notFound('Sugestão não encontrada. Atualize as notificações.', 'HEARING_SUGGESTION_NOT_FOUND');
        }
        $detection = array_diff_key($suggestion, array_flip(['activities', 'canApply', 'feedback', 'excerpt', 'movementId', 'action']));
        HearingFeedback::recordHearingFeedback(['tenantId' => Ctx::tenantId(), 'userId' => Ctx::userId(), 'movement' => $movement, 'detection' => $detection, 'action' => $suggestion['action'], 'vote' => $vote, 'source' => 'USER', 'alertId' => $alertId]);
    }
}
