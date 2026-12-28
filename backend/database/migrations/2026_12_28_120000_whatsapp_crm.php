<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * WhatsApp dos escritórios no CRM (docs/modulos/whatsapp.md). Fica aqui, e não em database/sql: numa instalação nova o SQL
 * roda antes destas migrations, sem a tabela dos assistentes, e a 2026_12_08_190000 apagaria "WhatsAppTemplate". Onde a
 * 3.4.1 já criou as tabelas pelo SQL, não faz nada.
 */
return new class extends Migration
{
    public function up(): void
    {
        $db = DB::connection('owner');
        if ($db->scalar("SELECT to_regclass('\"WhatsAppConnection\"')") !== null) {
            return;
        }
        $db->unprepared(<<<'SQL'
            -- WhatsApp do escritório no CRM: números conectados pela API oficial da Meta, conversas, mensagens e modelos aprovados.
            -- As tabelas de 2026_11_15 (WhatsApp antigo) já saíram; estas nascem sem nenhum dado.

            ALTER TABLE "Plan" ADD COLUMN "whatsappNumbers" INTEGER NOT NULL DEFAULT 0;
            UPDATE "Plan" SET "whatsappNumbers" = CASE "code"
                WHEN 'ESSENCIAL' THEN 1 WHEN 'PROFISSIONAL' THEN 1 WHEN 'BUSINESS' THEN 2 WHEN 'ENTERPRISE' THEN 5
                WHEN 'PRIVADO' THEN 5 WHEN 'INTERNO' THEN 5 WHEN 'UP' THEN 1 ELSE 0 END;

            -- Resposta rápida: o atalho digitado depois da barra e o anexo que vai junto.
            ALTER TABLE "MessageTemplate" ADD COLUMN "shortcut" TEXT;
            ALTER TABLE "MessageTemplate" ADD COLUMN "attachment" JSONB;
            CREATE UNIQUE INDEX "MessageTemplate_tenantId_shortcut_key" ON "MessageTemplate"("tenantId", lower("shortcut")) WHERE "shortcut" IS NOT NULL;

            CREATE TABLE "WhatsAppConnection" (
                "id" TEXT NOT NULL,
                "tenantId" TEXT NOT NULL,
                "name" TEXT NOT NULL,
                "mode" TEXT NOT NULL,
                "wabaId" TEXT NOT NULL,
                "phoneNumberId" TEXT NOT NULL,
                "businessId" TEXT,
                "displayPhone" TEXT NOT NULL,
                "verifiedName" TEXT,
                "qualityRating" TEXT,
                "tokenEnc" TEXT,
                "pinEnc" TEXT,
                "status" TEXT NOT NULL DEFAULT 'ACTIVE',
                "statusReason" TEXT,
                "suspended" BOOLEAN NOT NULL DEFAULT false,
                "paymentIssueAt" TIMESTAMP(3),
                "accessMode" TEXT NOT NULL DEFAULT 'ALL',
                "aiMode" TEXT NOT NULL DEFAULT 'SUGGEST',
                "aiAssistantId" TEXT,
                "contactsSync" TEXT NOT NULL DEFAULT 'NONE',
                "historySync" TEXT NOT NULL DEFAULT 'NONE',
                "historyProgress" INTEGER NOT NULL DEFAULT 0,
                "syncDeadlineAt" TIMESTAMP(3),
                "templatesSyncedAt" TIMESTAMP(3),
                "lastWebhookAt" TIMESTAMP(3),
                "connectedById" TEXT,
                "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "disconnectedAt" TIMESTAMP(3),
                "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "updatedAt" TIMESTAMP(3) NOT NULL,
                CONSTRAINT "WhatsAppConnection_pkey" PRIMARY KEY ("id")
            );
            -- O mesmo número na Meta tem uma linha por escritório (reconectar reaproveita as conversas) e só um escritório ativo.
            CREATE UNIQUE INDEX "WhatsAppConnection_tenantId_phoneNumberId_key" ON "WhatsAppConnection"("tenantId", "phoneNumberId");
            CREATE UNIQUE INDEX "WhatsAppConnection_phoneNumberId_live_key" ON "WhatsAppConnection"("phoneNumberId") WHERE "status" <> 'DISCONNECTED';
            CREATE INDEX "WhatsAppConnection_wabaId_idx" ON "WhatsAppConnection"("wabaId");
            ALTER TABLE "WhatsAppConnection" ADD CONSTRAINT "WhatsAppConnection_aiAssistantId_fkey" FOREIGN KEY ("aiAssistantId") REFERENCES "CaptainAssistant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

            CREATE TABLE "WhatsAppConnectionAccess" (
                "id" TEXT NOT NULL,
                "tenantId" TEXT NOT NULL,
                "connectionId" TEXT NOT NULL,
                "userId" TEXT,
                "teamId" TEXT,
                CONSTRAINT "WhatsAppConnectionAccess_pkey" PRIMARY KEY ("id"),
                CONSTRAINT "WhatsAppConnectionAccess_target_check" CHECK (("userId" IS NULL) <> ("teamId" IS NULL))
            );
            CREATE UNIQUE INDEX "WhatsAppConnectionAccess_connectionId_userId_key" ON "WhatsAppConnectionAccess"("connectionId", "userId");
            CREATE UNIQUE INDEX "WhatsAppConnectionAccess_connectionId_teamId_key" ON "WhatsAppConnectionAccess"("connectionId", "teamId");
            CREATE INDEX "WhatsAppConnectionAccess_tenantId_userId_idx" ON "WhatsAppConnectionAccess"("tenantId", "userId");
            ALTER TABLE "WhatsAppConnectionAccess" ADD CONSTRAINT "WhatsAppConnectionAccess_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "WhatsAppConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
            ALTER TABLE "WhatsAppConnectionAccess" ADD CONSTRAINT "WhatsAppConnectionAccess_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

            CREATE TABLE "WhatsAppConversation" (
                "id" TEXT NOT NULL,
                "tenantId" TEXT NOT NULL,
                "connectionId" TEXT NOT NULL,
                "waId" TEXT,
                "bsuid" TEXT,
                "profileName" TEXT,
                "contactId" TEXT,
                "matterId" TEXT,
                "assignedToId" TEXT,
                "status" TEXT NOT NULL DEFAULT 'OPEN',
                "aiState" TEXT NOT NULL DEFAULT 'IDLE',
                "handoffReason" TEXT,
                "handoffAt" TIMESTAMP(3),
                "unreadCount" INTEGER NOT NULL DEFAULT 0,
                "lastInboundAt" TIMESTAMP(3),
                "lastMessageAt" TIMESTAMP(3),
                "lastPreview" TEXT,
                "lastDirection" TEXT,
                "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "updatedAt" TIMESTAMP(3) NOT NULL,
                CONSTRAINT "WhatsAppConversation_pkey" PRIMARY KEY ("id"),
                CONSTRAINT "WhatsAppConversation_identity_check" CHECK ("waId" IS NOT NULL OR "bsuid" IS NOT NULL)
            );
            CREATE UNIQUE INDEX "WhatsAppConversation_connectionId_waId_key" ON "WhatsAppConversation"("connectionId", "waId");
            CREATE UNIQUE INDEX "WhatsAppConversation_connectionId_bsuid_key" ON "WhatsAppConversation"("connectionId", "bsuid");
            CREATE INDEX "WhatsAppConversation_tenantId_lastMessageAt_idx" ON "WhatsAppConversation"("tenantId", "lastMessageAt");
            CREATE INDEX "WhatsAppConversation_tenantId_contactId_idx" ON "WhatsAppConversation"("tenantId", "contactId");
            CREATE INDEX "WhatsAppConversation_tenantId_assignedToId_idx" ON "WhatsAppConversation"("tenantId", "assignedToId");
            ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "WhatsAppConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
            ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
            ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_matterId_fkey" FOREIGN KEY ("matterId") REFERENCES "Matter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

            CREATE TABLE "WhatsAppMessage" (
                "id" TEXT NOT NULL,
                "tenantId" TEXT NOT NULL,
                "conversationId" TEXT NOT NULL,
                "seq" BIGINT GENERATED BY DEFAULT AS IDENTITY NOT NULL,
                "wamid" TEXT,
                "clientId" TEXT,
                "direction" TEXT NOT NULL,
                "origin" TEXT NOT NULL,
                "type" TEXT NOT NULL,
                "body" TEXT,
                "payload" JSONB,
                "replyToWamid" TEXT,
                "reactions" JSONB NOT NULL DEFAULT '{}',
                "mediaId" TEXT,
                "mediaStatus" TEXT,
                "mediaKey" TEXT,
                "mediaMime" TEXT,
                "mediaName" TEXT,
                "mediaSize" INTEGER,
                "transcript" TEXT,
                "transcriptStatus" TEXT,
                "status" TEXT NOT NULL,
                "errorCode" INTEGER,
                "errorText" TEXT,
                "isHistory" BOOLEAN NOT NULL DEFAULT false,
                "sentById" TEXT,
                "sentAt" TIMESTAMP(3) NOT NULL,
                "editedAt" TIMESTAMP(3),
                "revokedAt" TIMESTAMP(3),
                "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "updatedAt" TIMESTAMP(3) NOT NULL,
                CONSTRAINT "WhatsAppMessage_pkey" PRIMARY KEY ("id")
            );
            CREATE UNIQUE INDEX "WhatsAppMessage_tenantId_wamid_key" ON "WhatsAppMessage"("tenantId", "wamid");
            CREATE UNIQUE INDEX "WhatsAppMessage_conversationId_clientId_key" ON "WhatsAppMessage"("conversationId", "clientId");
            CREATE INDEX "WhatsAppMessage_conversationId_sentAt_seq_idx" ON "WhatsAppMessage"("conversationId", "sentAt", "seq");
            CREATE INDEX "WhatsAppMessage_tenantId_mediaStatus_idx" ON "WhatsAppMessage"("tenantId", "mediaStatus");
            ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "WhatsAppConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

            CREATE TABLE "WhatsAppTemplate" (
                "id" TEXT NOT NULL,
                "tenantId" TEXT NOT NULL,
                "connectionId" TEXT NOT NULL,
                "metaId" TEXT NOT NULL,
                "name" TEXT NOT NULL,
                "language" TEXT NOT NULL,
                "category" TEXT NOT NULL,
                "status" TEXT NOT NULL,
                "parameterFormat" TEXT NOT NULL DEFAULT 'POSITIONAL',
                "components" JSONB NOT NULL DEFAULT '[]',
                "rejectedReason" TEXT,
                "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "updatedAt" TIMESTAMP(3) NOT NULL,
                CONSTRAINT "WhatsAppTemplate_pkey" PRIMARY KEY ("id")
            );
            CREATE UNIQUE INDEX "WhatsAppTemplate_connectionId_metaId_key" ON "WhatsAppTemplate"("connectionId", "metaId");
            CREATE INDEX "WhatsAppTemplate_tenantId_status_idx" ON "WhatsAppTemplate"("tenantId", "status");
            ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "WhatsAppConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        SQL);
    }
};
