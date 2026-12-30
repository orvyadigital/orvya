<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Grupos do WhatsApp nos números por QR Code (docs/modulos/whatsapp-qr.md). Fica aqui, e não em database/sql, porque altera as
 * tabelas criadas pela 2026_12_28_120000_whatsapp_crm. Só acrescenta: a versão anterior funciona com ela.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::connection('owner')->unprepared(<<<'SQL'
            -- Dados do grupo como estão no WhatsApp: descrição, permissões e membros. O nome e a foto ficam na conversa.
            CREATE TABLE "WhatsAppGroup" (
                "id" TEXT NOT NULL,
                "tenantId" TEXT NOT NULL,
                "conversationId" TEXT NOT NULL,
                "description" TEXT,
                "ownerId" TEXT,
                "groupCreatedAt" TIMESTAMP(3),
                "infoAdminsOnly" BOOLEAN NOT NULL DEFAULT false,
                "messagesAdminsOnly" BOOLEAN NOT NULL DEFAULT false,
                "membersCanAdd" BOOLEAN NOT NULL DEFAULT true,
                "membersCanShareHistory" BOOLEAN NOT NULL DEFAULT true,
                "approvalRequired" BOOLEAN NOT NULL DEFAULT false,
                "participants" JSONB NOT NULL DEFAULT '[]',
                "size" INTEGER NOT NULL DEFAULT 0,
                "myRole" TEXT NOT NULL DEFAULT 'MEMBER',
                "leftAt" TIMESTAMP(3),
                "syncedAt" TIMESTAMP(3),
                "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "updatedAt" TIMESTAMP(3) NOT NULL,
                CONSTRAINT "WhatsAppGroup_pkey" PRIMARY KEY ("id")
            );
            CREATE UNIQUE INDEX "WhatsAppGroup_conversationId_key" ON "WhatsAppGroup"("conversationId");
            CREATE INDEX "WhatsAppGroup_tenantId_idx" ON "WhatsAppGroup"("tenantId");
            ALTER TABLE "WhatsAppGroup" ADD CONSTRAINT "WhatsAppGroup_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "WhatsAppConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

            -- Nas conversas de grupo: o telefone de quem escreveu e quem recebeu e leu cada mensagem do escritório.
            ALTER TABLE "WhatsAppMessage" ADD COLUMN "authorPhone" TEXT;
            ALTER TABLE "WhatsAppMessage" ADD COLUMN "receipts" JSONB;
        SQL);
    }
};
