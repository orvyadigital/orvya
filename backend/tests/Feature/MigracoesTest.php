<?php

namespace Tests\Feature;

use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use RuntimeException;
use Tests\TestCase;

/** `orvya:migrate` com uma pasta só do teste, que cria uma tabela só dele. */
class MigracoesTest extends TestCase
{
    private string $name;

    private string $dir;

    protected function setUp(): void
    {
        parent::setUp();
        $this->name = 'teste_'.self::uid();
        $this->dir = sys_get_temp_dir().'/'.$this->name;
        File::makeDirectory("{$this->dir}/migrations", 0755, true);
        File::makeDirectory("{$this->dir}/sql/migrations/{$this->name}", 0755, true);
        // Sem IF NOT EXISTS e com a própria transação, como parte das migrations do sistema.
        File::put("{$this->dir}/sql/migrations/{$this->name}/migration.sql", "BEGIN;\n\nCREATE TABLE \"{$this->name}\" (id INTEGER);\n\nCOMMIT;\n");
        $this->app->useDatabasePath($this->dir);
    }

    protected function tearDown(): void
    {
        $owner = DB::connection('owner');
        $owner->statement("DROP TABLE IF EXISTS \"{$this->name}\"");
        $owner->table('_prisma_migrations')->where('migration_name', $this->name)->delete();
        // A trava do comando vale enquanto a conexão dele existir.
        DB::purge('owner');
        File::deleteDirectory($this->dir);
        parent::tearDown();
    }

    /** @return array{0: bool, 1: int} se a tabela existe e quantas vezes a migration consta como concluída */
    private function state(): array
    {
        $owner = DB::connection('owner');

        return [
            $owner->selectOne('SELECT to_regclass(?) IS NOT NULL AS found', ["\"{$this->name}\""])->found,
            $owner->table('_prisma_migrations')->where('migration_name', $this->name)->whereNotNull('finished_at')->count(),
        ];
    }

    public function test_queda_antes_do_registro_desfaz_a_migration_e_a_subida_seguinte_a_aplica(): void
    {
        $down = true;
        DB::connection('owner')->beforeExecuting(static function (string $query) use (&$down): void {
            if ($down && preg_match('/^(insert into|update) "_prisma_migrations" .*"finished_at"/', $query)) {
                throw new RuntimeException('queda');
            }
        });
        try {
            Artisan::call('orvya:migrate');
            $this->fail('A queda não aconteceu.');
        } catch (RuntimeException $e) {
            $this->assertSame('queda', $e->getMessage());
        }
        $this->assertSame([false, 0], $this->state());

        $down = false;
        $this->assertSame(0, Artisan::call('orvya:migrate'));
        $this->assertSame([true, 1], $this->state());
        $this->assertSame(0, Artisan::call('orvya:migrate'));
        $this->assertSame([true, 1], $this->state());
    }

    public function test_indice_criado_pela_metade_e_refeito_na_subida_seguinte(): void
    {
        $owner = DB::connection('owner');
        $index = "{$this->name}_idx";
        $owner->unprepared("CREATE TABLE \"{$this->name}\" (id INTEGER); INSERT INTO \"{$this->name}\" VALUES (1), (1)");
        try {
            // O valor repetido interrompe a criação no meio, como faria uma queda.
            $owner->unprepared("CREATE UNIQUE INDEX CONCURRENTLY \"$index\" ON \"{$this->name}\" (id)");
            $this->fail('O índice único aceitou valores repetidos.');
        } catch (QueryException) {
        }
        $valid = static fn () => $owner->selectOne('SELECT indisvalid, indisunique FROM pg_index WHERE indexrelid = to_regclass(?)', ["\"$index\""]);
        $this->assertFalse($valid()->indisvalid);

        File::put("{$this->dir}/sql/migrations/{$this->name}/migration.sql", "-- Índice.\nCREATE INDEX CONCURRENTLY IF NOT EXISTS \"$index\" ON \"{$this->name}\" (id);\n");
        $this->assertSame(0, Artisan::call('orvya:migrate'));
        $this->assertSame([true, false], [$valid()->indisvalid, $valid()->indisunique]);
        $this->assertSame([true, 1], $this->state());
    }

    public function test_a_segunda_preparacao_espera_a_primeira(): void
    {
        $first = DB::connection('admin');
        $first->select('SELECT pg_advisory_lock(hashtextextended(?, 0))', ['orvya:migrate']);
        $before = null;
        $tries = 0;
        DB::connection('owner')->beforeExecuting(function (string $query) use ($first, &$before, &$tries): void {
            if (str_contains($query, 'pg_try_advisory_lock') && ++$tries === 2) {
                $before = $first->selectOne('SELECT to_regclass(?) IS NOT NULL AS found', ["\"{$this->name}\""])->found;
                $first->select('SELECT pg_advisory_unlock(hashtextextended(?, 0))', ['orvya:migrate']);
            }
        });
        $this->assertSame(0, Artisan::call('orvya:migrate'));
        $this->assertStringContainsString('Outra preparação do banco está em andamento', Artisan::output());
        $this->assertSame([2, false], [$tries, $before], 'a segunda preparação não esperou');
        $this->assertSame([true, 1], $this->state());
    }
}
