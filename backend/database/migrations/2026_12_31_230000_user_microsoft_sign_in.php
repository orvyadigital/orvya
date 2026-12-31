<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Entrar e cadastrar com a Microsoft: o vínculo na conta, como os do Google e da Apple, e o canal próprio na origem do escritório. */
return new class extends Migration
{
    public function up(): void
    {
        DB::connection('owner')->unprepared(<<<'SQL'
            ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "microsoftSub" TEXT;
            ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "microsoftEmail" TEXT;
            ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "microsoftLinkedAt" TIMESTAMP(3);
            CREATE UNIQUE INDEX IF NOT EXISTS "User_microsoftSub_key" ON "User"("microsoftSub");
            ALTER TABLE "TenantAttribution" DROP CONSTRAINT IF EXISTS "TenantAttribution_channel_check";
            ALTER TABLE "TenantAttribution" ADD CONSTRAINT "TenantAttribution_channel_check" CHECK ("channel" IN ('EMAIL', 'GOOGLE', 'APPLE', 'MICROSOFT'));
        SQL);
    }

    public function down(): void
    {
        DB::connection('owner')->unprepared(<<<'SQL'
            UPDATE "TenantAttribution" SET "channel" = 'EMAIL' WHERE "channel" = 'MICROSOFT';
            ALTER TABLE "TenantAttribution" DROP CONSTRAINT IF EXISTS "TenantAttribution_channel_check";
            ALTER TABLE "TenantAttribution" ADD CONSTRAINT "TenantAttribution_channel_check" CHECK ("channel" IN ('EMAIL', 'GOOGLE', 'APPLE'));
            DROP INDEX IF EXISTS "User_microsoftSub_key";
            ALTER TABLE "User" DROP COLUMN IF EXISTS "microsoftLinkedAt";
            ALTER TABLE "User" DROP COLUMN IF EXISTS "microsoftEmail";
            ALTER TABLE "User" DROP COLUMN IF EXISTS "microsoftSub";
        SQL);
    }
};
