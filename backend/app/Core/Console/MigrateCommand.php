<?php

namespace App\Core\Console;

use Illuminate\Console\Command;
use Illuminate\Database\Connection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Aplica o esquema: o SQL original (database/sql/migrations, sem alterações) e depois as migrations Laravel novas.
 * O registro em _prisma_migrations mantém a compatibilidade com bancos que já vieram da aplicação anterior.
 */
class MigrateCommand extends Command
{
    protected $signature = 'orvya:migrate';

    protected $description = 'Aplica as migrations SQL do esquema Orvya e as migrations Laravel';

    public function handle(): int
    {
        $db = DB::connection('owner');
        // Uma preparação do banco por vez. A trava dura até o processo sair: cobre também o RLS e os catálogos do orvya:setup. A
        // espera é daqui, e não do banco: o CREATE INDEX CONCURRENTLY da primeira esperaria a consulta parada da segunda.
        for ($tries = 0; ! $db->selectOne('SELECT pg_try_advisory_lock(hashtextextended(?, 0)) AS locked', ['orvya:migrate'])->locked; $tries++) {
            if ($tries === 0) {
                $this->warn('Outra preparação do banco está em andamento: esperando ela terminar.');
            }
            sleep(1);
        }
        $db->unprepared(<<<'SQL'
            CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
                id VARCHAR(36) PRIMARY KEY NOT NULL,
                checksum VARCHAR(64) NOT NULL,
                finished_at TIMESTAMPTZ,
                migration_name VARCHAR(255) NOT NULL,
                logs TEXT,
                rolled_back_at TIMESTAMPTZ,
                started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                applied_steps_count INTEGER NOT NULL DEFAULT 0
            )
        SQL);

        $applied = $db->table('_prisma_migrations')->whereNotNull('finished_at')->whereNull('rolled_back_at')->pluck('migration_name')->all();
        $directories = glob(database_path('sql/migrations/*'), GLOB_ONLYDIR) ?: [];
        sort($directories);
        $count = 0;
        foreach ($directories as $directory) {
            $name = basename($directory);
            if (in_array($name, $applied, true)) {
                continue;
            }
            $file = (string) file_get_contents($directory.'/migration.sql');
            $record = ['id' => (string) Str::uuid(), 'checksum' => hash('sha256', $file), 'migration_name' => $name, 'applied_steps_count' => 1];
            // A transação é a daqui, e não a do arquivo: o registro entra junto com o esquema. Gravado depois, uma queda entre os
            // dois deixaria a migration aplicada sem constar, e a subida seguinte pararia ao repeti-la.
            $sql = trim($file);
            if (str_starts_with($sql, 'BEGIN;') && str_ends_with($sql, 'COMMIT;')) {
                $sql = substr($sql, strlen('BEGIN;'), -strlen('COMMIT;'));
            }
            $apply = static function () use ($db, $sql, $record): void {
                $db->unprepared($sql);
                $db->table('_prisma_migrations')->insert($record + ['finished_at' => now()]);
            };
            // Ficam fora da transação, e por isso precisam poder rodar de novo, o CONCURRENTLY, que o PostgreSQL recusa nela, e o
            // arquivo com um COMMIT no meio, que a encerraria.
            if (preg_match('/\bCONCURRENTLY\b|^COMMIT;/m', $sql)) {
                $this->dropHalfBuiltIndex($db, $sql);
                $apply();
            } else {
                $db->transaction($apply);
            }
            $count++;
        }
        $this->info("Migrations SQL aplicadas: $count");

        return $this->call('migrate', ['--database' => 'owner', '--force' => true]);
    }

    /** O CONCURRENTLY interrompido deixa um índice inválido, que ninguém usa e que o IF NOT EXISTS tomaria por pronto. */
    private function dropHalfBuiltIndex(Connection $db, string $sql): void
    {
        if (! preg_match('/INDEX CONCURRENTLY IF NOT EXISTS ("[^"]+")/', $sql, $m)) {
            return;
        }
        if ($db->selectOne('SELECT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid = to_regclass(?) AND NOT indisvalid) AS half', [$m[1]])->half) {
            $db->unprepared("DROP INDEX CONCURRENTLY {$m[1]}");
        }
    }
}
