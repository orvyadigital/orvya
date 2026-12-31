<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Quando os modelos de lembrete do Orvya foram enviados à análise da Meta. Só acrescenta: a versão anterior funciona com ela. */
return new class extends Migration
{
    public function up(): void
    {
        DB::connection('owner')->unprepared('ALTER TABLE "WhatsAppConnection" ADD COLUMN IF NOT EXISTS "remindersAt" TIMESTAMP(3);');
    }
};
