<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Assinatura do Claude de cada escritório (31/12/2026): o token cifrado, o final que a tela mostra, quando foi conectado
 * e quando a Anthropic o recusou. Migration Laravel (e não SQL), porque a tabela "CaptainAccount" nasce numa migration
 * Laravel: no banco montado do zero, o SQL rodaria antes dela existir.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::connection('owner')->unprepared(<<<'SQL'
            ALTER TABLE "CaptainAccount" ADD COLUMN IF NOT EXISTS "claudeTokenEnc" TEXT,
                ADD COLUMN IF NOT EXISTS "claudeTokenLast4" TEXT,
                ADD COLUMN IF NOT EXISTS "claudeConnectedAt" TIMESTAMP(3),
                ADD COLUMN IF NOT EXISTS "claudeRefusedAt" TIMESTAMP(3);
            SQL);
    }

    public function down(): void
    {
        DB::connection('owner')->unprepared('ALTER TABLE "CaptainAccount" DROP COLUMN IF EXISTS "claudeTokenEnc", DROP COLUMN IF EXISTS "claudeTokenLast4", DROP COLUMN IF EXISTS "claudeConnectedAt", DROP COLUMN IF EXISTS "claudeRefusedAt";');
    }
};
