<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** "CaptainUsage" passa a aceitar WHATSAPP, as respostas do Orvya IA nas conversas do CRM. */
return new class extends Migration
{
    public function up(): void
    {
        DB::connection('owner')->unprepared(<<<'SQL'
            ALTER TABLE "CaptainUsage" DROP CONSTRAINT IF EXISTS "CaptainUsage_feature_check";
            ALTER TABLE "CaptainUsage" ADD CONSTRAINT "CaptainUsage_feature_check"
              CHECK ("feature" IN ('EDITOR', 'PUBLICATIONS', 'MATTERS', 'COPILOT', 'KNOWLEDGE', 'WHATSAPP'));
        SQL);
    }
};
