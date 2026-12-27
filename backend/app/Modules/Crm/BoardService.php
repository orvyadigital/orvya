<?php

namespace App\Modules\Crm;

use App\Core\Context\Ctx;
use App\Core\Errors\Errors;
use App\Core\Support\Js;
use App\Core\Support\Pagination;
use App\Models\Activity;
use App\Models\ActivityStage;
use App\Modules\Activities\ActivitiesService;
use App\Modules\Activities\ActivityUtils;
use Closure;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;

/**
 * Quadro do CRM: as atividades do escritório em colunas, uma por fase. Lê as próprias atividades, com a mesma visibilidade
 * das listas; nada é copiado para o quadro, então toda atividade criada, por qualquer caminho, já está nele.
 */
class BoardService
{
    public function __construct(private ActivitiesService $activities, private StagesService $stages) {}

    /**
     * Todas as colunas, com a primeira página e o total de cada uma.
     *
     * @param  array<string, mixed>  $q
     * @return array{columns: list<array<string, mixed>>, total: int, canManage: bool}
     */
    public function board(array $q): array
    {
        $stages = $this->stages->all();
        $columns = $stages->map(fn (ActivityStage $s) => ['stage' => StagesService::present($s)] + $this->page($s, $stages, $q))->values()->all();

        return ['columns' => $columns, 'total' => array_sum(array_column($columns, 'total')), 'canManage' => StagesService::canManage(Ctx::member())];
    }

    /** Próxima página de uma coluna. @param array<string, mixed> $q @return array<string, mixed> */
    public function column(string $stageId, array $q): array
    {
        $stages = $this->stages->all();
        $stage = $stages->firstWhere('id', $stageId) ?? throw Errors::notFound('Status não encontrado.');

        return $this->page($stage, $stages, $q);
    }

    /**
     * Leva a atividade para outra fase. Entre fases da mesma situação, só muda a fase; para outra situação, conclui, cancela
     * ou reabre pelo caminho de sempre, com as permissões, o histórico e os avisos dele.
     *
     * @param  array{stageId: string, result?: string}  $b
     */
    public function move(string $id, array $b): array
    {
        $a = $this->activities->findVisible($id);
        if ($a->type === 'RECORD') {
            throw Errors::rule('RECORD_READONLY', 'Registros não têm status.');
        }
        $stages = $this->stages->all();
        $to = $stages->firstWhere('id', $b['stageId']) ?? throw Errors::notFound('Este status não existe mais. Atualize o quadro.');
        $from = StagesService::of($a, $stages);
        $perms = $this->activities->perms(Ctx::member(), $a);
        $sameStatus = $to->status === $a->status;
        if (! $perms['canComplete'] && ! ($sameStatus && $perms['canEdit'])) {
            throw Errors::forbidden();
        }
        if (! $sameStatus) {
            $this->activities->setStatus($id, $to->status, ['result' => Js::truthy($b['result'] ?? null) ? $b['result'] : null]);
        }
        // Na fase padrão não se grava nada; a fase de outra situação fica guardada, para a atividade voltar a ela se reaberta.
        $kept = $stages->firstWhere('id', $a->stageId);
        $stageId = $to->isDefault ? ($kept?->status === $to->status ? null : $a->stageId) : $to->id;
        if ($stageId !== $a->stageId) {
            Activity::query()->where('id', $id)->update(['stageId' => $stageId]);
        }
        // Concluir, cancelar e reabrir já se registram; para a fase padrão, o histórico deles basta.
        if ($from->id !== $to->id && ($sameStatus || ! $to->isDefault)) {
            $this->activities->history($id, (Ctx::get()->userName ?? 'Sistema')." alterou o status de \"{$from->name}\" para \"{$to->name}\".");
        }

        return $this->activities->detail($id);
    }

    /**
     * @param  Collection<int, ActivityStage>  $stages
     * @param  array<string, mixed>  $q
     * @return array{items: list<array<string, mixed>>, nextCursor: string|null, total: int}
     */
    private function page(ActivityStage $stage, Collection $stages, array $q): array
    {
        $where = $this->activities->buildWhere(self::filters($q), Ctx::member());
        $rows = static fn () => Activity::query()->where($where)->where(self::inStage($stage, $stages));
        $offset = Pagination::decodeCursor($q['cursor'] ?? null);
        $found = self::order($rows()->with(ActivitiesService::listWith()), $q['sort'] ?? null, $stage->status)->offset($offset)->limit($q['limit'] + 1)->get()->all();
        // Coube tudo na primeira página: o total já se sabe, sem outra consulta.
        $total = $offset === 0 && count($found) <= $q['limit'] ? count($found) : $rows()->count();
        $page = Pagination::toPage($found, $offset, $q['limit'], $total);
        $today = ActivityUtils::spToday();
        $page['items'] = array_map(fn (Activity $a) => $this->activities->out($a, $today), $page['items']);

        return $page;
    }

    /** Filtros do quadro no formato da listagem de atividades. @param array<string, mixed> $q @return array<string, mixed> */
    private static function filters(array $q): array
    {
        $filters = array_intersect_key($q, array_flip(['types', 'people', 'roles', 'q', 'priority']));
        $today = ActivityUtils::spToday();

        return $filters + match ($q['due'] ?? null) {
            'TODAY' => ['from' => $today, 'to' => $today],
            'OVERDUE' => ['status' => 'OVERDUE'],
            'UPCOMING' => ['from' => ActivityUtils::addDaysIso($today, 1)],
            default => [],
        };
    }

    /** Atividades da fase, com a mesma regra de `StagesService::of`. @param Collection<int, ActivityStage> $stages */
    private static function inStage(ActivityStage $stage, Collection $stages): Closure
    {
        return static function ($w) use ($stage, $stages) {
            $w->where('status', $stage->status);
            if (! $stage->isDefault) {
                $w->where('stageId', $stage->id);

                return;
            }
            $others = $stages->filter(static fn (ActivityStage $s) => $s->status === $stage->status && ! $s->isDefault)->pluck('id')->all();
            if ($others !== []) {
                $w->where(static fn ($or) => $or->whereNull('stageId')->orWhereNotIn('stageId', $others));
            }
        };
    }

    /** Sem escolha, as em aberto vão pela data mais próxima e as encerradas, da última para a primeira. */
    private static function order(Builder $query, ?string $sort, string $status): Builder
    {
        $chosen = Pagination::parseSort($sort, Schemas::SORTS, []);
        $field = array_key_first($chosen);
        $dir = $field === null ? 'asc' : $chosen[$field];
        if ($field === null && $status !== 'OPEN') {
            return $query->orderByRaw('"completedAt" DESC NULLS LAST')->orderBy('id');
        }
        if ($field === 'title' || $field === 'createdAt') {
            return $query->orderBy($field, $dir)->orderBy('id');
        }
        if ($field === 'priority') {
            return $query->orderBy('priority', $dir)->orderByRaw('"dueDate" ASC NULLS LAST')->orderBy('id');
        }
        $order = $dir === 'desc' ? 'DESC' : 'ASC';

        return $query->orderByRaw("\"dueDate\" $order NULLS LAST")->orderByRaw("\"startAt\" $order NULLS LAST")->orderBy('createdAt', 'desc')->orderBy('id');
    }
}
