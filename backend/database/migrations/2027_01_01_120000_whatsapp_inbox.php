<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Caixa de entrada: adiar, prioridade, quem começou a conversa e o registro dela (notas internas da equipe e o que foi feito).
 * As notas ficam em tabela própria, e não entre as mensagens: nada do que é interno passa pelo envio, pelo Orvya IA nem pelos
 * aplicativos já instalados. Só acrescenta: a versão anterior funciona com ela.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::connection('owner')->unprepared(<<<'SQL'
            ALTER TABLE "WhatsAppConversation" ADD COLUMN "snoozedUntil" TIMESTAMP(3);
            ALTER TABLE "WhatsAppConversation" ADD COLUMN "snoozedById" TEXT;
            ALTER TABLE "WhatsAppConversation" ADD COLUMN "priority" BOOLEAN NOT NULL DEFAULT false;
            ALTER TABLE "WhatsAppConversation" ADD COLUMN "createdById" TEXT;
            CREATE INDEX "WhatsAppConversation_snoozedUntil_idx" ON "WhatsAppConversation"("snoozedUntil") WHERE "snoozedUntil" IS NOT NULL;

            CREATE TABLE "WhatsAppConversationEvent" (
                "id" TEXT NOT NULL,
                "tenantId" TEXT NOT NULL,
                "conversationId" TEXT NOT NULL,
                "userId" TEXT,
                "type" TEXT NOT NULL,
                "body" TEXT,
                "mentionIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
                "payload" JSONB,
                "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT "WhatsAppConversationEvent_pkey" PRIMARY KEY ("id")
            );
            CREATE INDEX "WhatsAppConversationEvent_conversationId_createdAt_idx" ON "WhatsAppConversationEvent"("conversationId", "createdAt");
            CREATE INDEX "WhatsAppConversationEvent_tenantId_idx" ON "WhatsAppConversationEvent"("tenantId");
            CREATE INDEX "WhatsAppConversationEvent_mentionIds_idx" ON "WhatsAppConversationEvent" USING GIN ("mentionIds");
            ALTER TABLE "WhatsAppConversationEvent" ADD CONSTRAINT "WhatsAppConversationEvent_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "WhatsAppConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        SQL);
    }
};
