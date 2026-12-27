<?php

namespace App\Modules\Crm;

use App\Core\Context\Ctx;
use App\Core\Context\MemberCtx;
use App\Core\Database\Db;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Support\Js;
use App\Models\Activity;
use App\Models\ActivityStage;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\UniqueConstraintViolationException;

/**
 * Fases do quadro do CRM, que são o status das atividades do escritório. Cada fase pertence a uma situação (a concluir,
 * concluída ou cancelada), que segue mandando nos avisos, nos relatórios e nos aplicativos. Cada situação tem uma fase
 * padrão: nela aparecem as atividades sem fase própria, criadas por qualquer caminho, e por isso ela não é excluída.
 */
class StagesService
{
    /** As fases com que o quadro nasce; a primeira de cada situação é a padrão. */
    private const INITIAL = [
        ['name' => 'A concluir', 'color' => 'blue', 'status' => 'OPEN', 'isDefault' => true],
        ['name' => 'Em andamento', 'color' => 'yellow', 'status' => 'OPEN', 'isDefault' => false],
        ['name' => 'Aguardando', 'color' => 'amber', 'status' => 'OPEN', 'isDefault' => false],
        ['name' => 'Concluída', 'color' => 'green', 'status' => 'DONE', 'isDefault' => true],
        ['name' => 'Cancelada', 'color' => 'gray', 'status' => 'CANCELED', 'isDefault' => true],
    ];

    public function __construct(private AuditService $audit) {}

    /** Quem cria, renomeia, ordena e exclui fases: administradores e coordenadores. */
    public static function canManage(MemberCtx $m): bool
    {
        return $m->isAdmin || $m->profile === 'COORDINATOR';
    }

    /** Fases na ordem do quadro; no primeiro acesso do escritório, cria as iniciais. @return Collection<int, ActivityStage> */
    public function all(): Collection
    {
        $stages = self::ordered();
        if ($stages->isNotEmpty()) {
            return $stages;
        }

        return Db::tx(static function () {
            self::lock();
            // Duas pessoas abrindo o quadro ao mesmo tempo: a segunda encontra as fases da primeira.
            if (self::ordered()->isEmpty()) {
                foreach (self::INITIAL as $position => $stage) {
                    ActivityStage::query()->create($stage + ['tenantId' => Ctx::tenantId(), 'position' => $position]);
                }
            }

            return self::ordered();
        });
    }

    /** @return list<array<string, mixed>> */
    public function list(): array
    {
        return $this->all()->map(self::present(...))->values()->all();
    }

    /** @return array{id: string, name: string, color: string, status: string, isDefault: bool} */
    public static function present(ActivityStage $s): array
    {
        return ['id' => $s->id, 'name' => $s->name, 'color' => $s->color, 'status' => $s->status, 'isDefault' => $s->isDefault];
    }

    /**
     * Fase em que a atividade aparece. A gravada só vale enquanto é da situação da atividade: concluída por outro caminho,
     * ela vai para a fase padrão das concluídas e, reaberta, volta à fase em que estava.
     *
     * @param  Collection<int, ActivityStage>  $stages
     */
    public static function of(Activity $a, Collection $stages): ActivityStage
    {
        return $stages->first(static fn (ActivityStage $s) => $s->id === $a->stageId && $s->status === $a->status)
            ?? $stages->first(static fn (ActivityStage $s) => $s->isDefault && $s->status === $a->status);
    }

    /** Fase da atividade no formato da API; o registro não tem conclusão nem fase. @return array<string, mixed>|null */
    public function forActivity(Activity $a): ?array
    {
        return $a->type === 'RECORD' ? null : self::present(self::of($a, $this->all()));
    }

    /** Fase escolhida ao criar a atividade, que nasce sempre em aberto; a padrão não se grava. */
    public function initialStageId(?string $stageId): ?string
    {
        if (! Js::truthy($stageId)) {
            return null;
        }
        $stage = $this->all()->firstWhere('id', $stageId);
        if (! $stage || $stage->status !== 'OPEN') {
            throw Errors::field('stageId', 'Status não encontrado.');
        }

        return $stage->isDefault ? null : $stage->id;
    }

    /** @param array{name: string, color: string, status: string} $b @return array<string, mixed> */
    public function create(array $b): array
    {
        $this->assertManage();
        $this->all();
        $stage = $this->write(function () use ($b) {
            $stages = self::ordered();
            if ($stages->count() >= Schemas::MAX_STAGES) {
                throw Errors::rule('STAGE_LIMIT', 'O quadro pode ter até '.Schemas::MAX_STAGES.' status.');
            }
            self::assertUnique($stages, $b['name']);
            $stage = ActivityStage::query()->create(['tenantId' => Ctx::tenantId(), 'name' => $b['name'], 'color' => $b['color'], 'status' => $b['status'], 'isDefault' => false, 'position' => $stages->count()]);
            // Entra depois da última fase da mesma situação: uma fase em aberto não fica à direita das concluídas.
            $ids = $stages->pluck('id')->all();
            $last = $stages->filter(static fn (ActivityStage $s) => $s->status === $b['status'])->keys()->last();
            array_splice($ids, $last === null ? count($ids) : $last + 1, 0, [$stage->id]);
            self::renumber($ids);

            return $stage;
        });
        $this->audit->log(['action' => 'activityStage.create', 'entity' => 'ActivityStage', 'entityId' => $stage->id, 'after' => ['name' => $stage->name, 'color' => $stage->color, 'status' => $stage->status]]);

        return self::present($stage);
    }

    /** @param array{name: string, color: string} $b @return array<string, mixed> */
    public function update(string $id, array $b): array
    {
        $this->assertManage();
        [$before, $stage] = $this->write(function () use ($id, $b) {
            $stages = self::ordered();
            $stage = self::findIn($stages, $id);
            self::assertUnique($stages, $b['name'], $id);
            $before = ['name' => $stage->name, 'color' => $stage->color];
            $stage->update(['name' => $b['name'], 'color' => $b['color']]);

            return [$before, $stage];
        });
        $this->audit->log(['action' => 'activityStage.update', 'entity' => 'ActivityStage', 'entityId' => $id, 'before' => $before, 'after' => ['name' => $stage->name, 'color' => $stage->color]]);

        return self::present($stage);
    }

    /** Nova ordem das colunas; a fase criada por outra pessoa nesse meio-tempo fica no fim. @param list<string> $ids @return list<array<string, mixed>> */
    public function reorder(array $ids): array
    {
        $this->assertManage();
        $this->write(static function () use ($ids) {
            $current = self::ordered()->pluck('id')->all();
            $known = array_values(array_intersect(array_unique($ids), $current));
            self::renumber([...$known, ...array_values(array_diff($current, $known))]);
        });

        return $this->list();
    }

    /** Exclui a fase; as atividades dela passam à fase padrão da mesma situação (a chave estrangeira limpa `stageId`). */
    public function remove(string $id): void
    {
        $this->assertManage();
        $stage = $this->write(static function () use ($id) {
            $stage = self::findIn(self::ordered(), $id);
            if ($stage->isDefault) {
                throw Errors::rule('DEFAULT_STAGE', 'Este status recebe as atividades novas, concluídas ou canceladas e não pode ser excluído. Você pode renomeá-lo.');
            }
            ActivityStage::query()->where('id', $id)->delete();

            return $stage;
        });
        $this->audit->log(['action' => 'activityStage.delete', 'entity' => 'ActivityStage', 'entityId' => $id, 'before' => ['name' => $stage->name, 'color' => $stage->color, 'status' => $stage->status]]);
    }

    /** @return Collection<int, ActivityStage> */
    private static function ordered(): Collection
    {
        return ActivityStage::query()->orderBy('position')->orderBy('createdAt')->orderBy('id')->get();
    }

    private static function lock(): void
    {
        Db::app()->select('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [Ctx::tenantId().':activity-stages']);
    }

    /** Uma mudança de fases por vez no escritório. */
    private function write(callable $fn): mixed
    {
        try {
            return Db::tx(static function () use ($fn) {
                self::lock();

                return $fn();
            });
        } catch (UniqueConstraintViolationException) {
            throw Errors::field('name', 'Já existe um status com este nome.');
        }
    }

    /** @param list<string> $ids */
    private static function renumber(array $ids): void
    {
        foreach ($ids as $position => $id) {
            ActivityStage::query()->where('id', $id)->update(['position' => $position]);
        }
    }

    /** @param Collection<int, ActivityStage> $stages */
    private static function findIn(Collection $stages, string $id): ActivityStage
    {
        return $stages->firstWhere('id', $id) ?? throw Errors::notFound('Status não encontrado.');
    }

    /** @param Collection<int, ActivityStage> $stages */
    private static function assertUnique(Collection $stages, string $name, ?string $exceptId = null): void
    {
        if ($stages->contains(static fn (ActivityStage $s) => $s->id !== $exceptId && mb_strtolower($s->name) === mb_strtolower($name))) {
            throw Errors::field('name', 'Já existe um status com este nome.');
        }
    }

    private function assertManage(): void
    {
        if (! self::canManage(Ctx::member())) {
            throw Errors::forbidden('Só administradores e coordenadores mudam os status do quadro.');
        }
    }
}
