<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Número de WhatsApp conectado por QR Code (docs/modulos/whatsapp-qr.md). Fica aqui, e não em database/sql, porque altera as
 * tabelas criadas pela 2026_12_28_120000_whatsapp_crm. Só acrescenta: a versão anterior funciona com ela.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::connection('owner')->unprepared(<<<'SQL'
            -- Restrição que o WhatsApp pôs no número (só no modo QR) e até quando vale, e se os grupos entram no Orvya.
            ALTER TABLE "WhatsAppConnection" ADD COLUMN "restriction" TEXT;
            ALTER TABLE "WhatsAppConnection" ADD COLUMN "restrictedUntil" TIMESTAMP(3);
            ALTER TABLE "WhatsAppConnection" ADD COLUMN "groupsEnabled" BOOLEAN NOT NULL DEFAULT false;

            -- Endereço da conversa no aparelho conectado: só as conversas do modo QR têm.
            ALTER TABLE "WhatsAppConversation" ADD COLUMN "chatId" TEXT;
            ALTER TABLE "WhatsAppConversation" ADD COLUMN "isGroup" BOOLEAN NOT NULL DEFAULT false;
            ALTER TABLE "WhatsAppConversation" ADD COLUMN "photoKey" TEXT;
            ALTER TABLE "WhatsAppConversation" ADD COLUMN "photoAt" TIMESTAMP(3);

            -- Quem escreveu, nas conversas de grupo.
            ALTER TABLE "WhatsAppMessage" ADD COLUMN "authorId" TEXT;
            ALTER TABLE "WhatsAppMessage" ADD COLUMN "authorName" TEXT;

            -- Aparelho conectado de cada número, desde a leitura do código: a sessão no serviço, o segredo dos eventos dela e
            -- quem aceitou o risco. Sem número lido, "connectionId" fica nulo.
            CREATE TABLE "WhatsAppQrSession" (
                "id" TEXT NOT NULL,
                "tenantId" TEXT NOT NULL,
                "connectionId" TEXT,
                "name" TEXT NOT NULL,
                "secretEnc" TEXT NOT NULL,
                "state" TEXT NOT NULL DEFAULT 'STARTING',
                "stateReason" TEXT,
                "stateAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "groupsEnabled" BOOLEAN NOT NULL DEFAULT false,
                "acceptedById" TEXT NOT NULL,
                "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "updatedAt" TIMESTAMP(3) NOT NULL,
                CONSTRAINT "WhatsAppQrSession_pkey" PRIMARY KEY ("id")
            );
            CREATE UNIQUE INDEX "WhatsAppQrSession_name_key" ON "WhatsAppQrSession"("name");
            CREATE UNIQUE INDEX "WhatsAppQrSession_connectionId_key" ON "WhatsAppQrSession"("connectionId");
            CREATE INDEX "WhatsAppQrSession_tenantId_idx" ON "WhatsAppQrSession"("tenantId");
            ALTER TABLE "WhatsAppQrSession" ADD CONSTRAINT "WhatsAppQrSession_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "WhatsAppConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        SQL);
    }
};
