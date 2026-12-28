<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Ações da lista de conversas do WhatsApp (fixar, silenciar, favoritar, marcar como não lida, listas e bloqueio) e os
 * navegadores que recebem as notificações push. Fica aqui, e não em database/sql, porque altera a tabela criada pela
 * 2026_12_28_120000_whatsapp_crm. Só acrescenta: a versão anterior funciona com ela.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::connection('owner')->unprepared(<<<'SQL'
            ALTER TABLE "WhatsAppConversation" ADD COLUMN "tagIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
            ALTER TABLE "WhatsAppConversation" ADD COLUMN "blockedAt" TIMESTAMP(3);
            CREATE INDEX "WhatsAppConversation_tagIds_idx" ON "WhatsAppConversation" USING GIN ("tagIds");

            CREATE TABLE "WhatsAppConversationState" (
                "id" TEXT NOT NULL,
                "tenantId" TEXT NOT NULL,
                "conversationId" TEXT NOT NULL,
                "userId" TEXT NOT NULL,
                "pinnedAt" TIMESTAMP(3),
                "favoriteAt" TIMESTAMP(3),
                "mutedUntil" TIMESTAMP(3),
                "markedUnread" BOOLEAN NOT NULL DEFAULT false,
                "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "updatedAt" TIMESTAMP(3) NOT NULL,
                CONSTRAINT "WhatsAppConversationState_pkey" PRIMARY KEY ("id")
            );
            CREATE UNIQUE INDEX "WhatsAppConversationState_conversationId_userId_key" ON "WhatsAppConversationState"("conversationId", "userId");
            CREATE INDEX "WhatsAppConversationState_tenantId_userId_idx" ON "WhatsAppConversationState"("tenantId", "userId");
            ALTER TABLE "WhatsAppConversationState" ADD CONSTRAINT "WhatsAppConversationState_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "WhatsAppConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

            CREATE TABLE "WebPushSubscription" (
                "id" TEXT NOT NULL,
                "userId" TEXT NOT NULL,
                "sessionId" TEXT NOT NULL,
                "endpoint" TEXT NOT NULL,
                "p256dh" TEXT NOT NULL,
                "auth" TEXT NOT NULL,
                "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT "WebPushSubscription_pkey" PRIMARY KEY ("id")
            );
            CREATE UNIQUE INDEX "WebPushSubscription_endpoint_key" ON "WebPushSubscription"("endpoint");
            CREATE INDEX "WebPushSubscription_userId_idx" ON "WebPushSubscription"("userId");
            CREATE INDEX "WebPushSubscription_sessionId_idx" ON "WebPushSubscription"("sessionId");
            ALTER TABLE "WebPushSubscription" ADD CONSTRAINT "WebPushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
            ALTER TABLE "WebPushSubscription" ADD CONSTRAINT "WebPushSubscription_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
            REVOKE ALL ON "WebPushSubscription" FROM PUBLIC;
        SQL);
    }
};
