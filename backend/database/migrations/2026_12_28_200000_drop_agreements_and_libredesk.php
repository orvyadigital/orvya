<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Apaga o que restou dos acordos pelo WhatsApp e do vínculo com o sistema de atendimento, cujo código saiu na 3.7.0
 * (docs/modulos/descontinuados.md). A 3.7.0 não lê nada disto, então a volta para ela continua funcionando.
 *
 * Ficam a auditoria, os documentos assinados, as tarefas, as cobranças e o usuário técnico inativo que assina o
 * histórico dos acordos. As migrations SQL originais (database/sql/migrations) seguem intactas como histórico.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::connection('owner')->unprepared(<<<'SQL'
            DROP TABLE IF EXISTS "AgreementEvent", "AgreementAuthorization", "AgreementInstallment", "Agreement", "AgreementSettings", "LibredeskAgent";
            ALTER TABLE "Matter" DROP COLUMN IF EXISTS "debtorHasLawyer";
            ALTER TABLE "User" DROP COLUMN IF EXISTS "libredeskAccess", DROP COLUMN IF EXISTS "libredeskRole";
            DELETE FROM "GlobalSetting" WHERE "key" = 'ops.alert.libredesk';
        SQL);
    }
};
