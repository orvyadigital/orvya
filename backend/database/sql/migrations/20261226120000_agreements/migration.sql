-- Acordos de pagamento feitos pelo assistente de WhatsApp do escritório: configuração, acordo, parcelas, autorização da
-- equipe e avisos ao sistema de atendimento. Nada aqui liga a integração: a linha de configuração nasce sem chave.

-- Marcação da equipe: a parte cobrada tem advogado, e o assistente não negocia direto com ela.
ALTER TABLE "Matter" ADD COLUMN "debtorHasLawyer" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "AgreementSettings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "writesEnabled" BOOLEAN NOT NULL DEFAULT false,
    "keyHash" TEXT,
    "keyCreatedAt" TIMESTAMP(3),
    "keyCreatedById" TEXT,
    "inboxId" TEXT,
    "technicalUserId" TEXT,
    "maxInstallments" INTEGER NOT NULL DEFAULT 3,
    "minInstallment" DECIMAL(14,2) NOT NULL DEFAULT 100,
    "surchargePct" DECIMAL(5,2) NOT NULL DEFAULT 8,
    "roundTo" DECIMAL(14,2) NOT NULL DEFAULT 5,
    "firstDueDays" INTEGER NOT NULL DEFAULT 30,
    "templateId" TEXT,
    "accountId" TEXT,
    "titleItemId" TEXT,
    "responsibleId" TEXT,
    "responsibleTeamId" TEXT,
    "webhookUrl" TEXT,
    "webhookSecretEnc" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AgreementSettings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AgreementSettings_tenantId_key" ON "AgreementSettings"("tenantId");
CREATE UNIQUE INDEX "AgreementSettings_keyHash_key" ON "AgreementSettings"("keyHash");

CREATE TABLE "Agreement" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "matterId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "previewId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "previewMessageId" TEXT NOT NULL,
    "confirmMessageId" TEXT NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "phone" TEXT NOT NULL,
    "authorizationId" TEXT,
    "documentId" TEXT,
    "envelopeId" TEXT,
    "envelopeRequestedAt" TIMESTAMP(3),
    "lastResentAt" TIMESTAMP(3),
    "signedDocumentId" TEXT,
    "signedAt" TIMESTAMP(3),
    "activityId" TEXT,
    "attachedAt" TIMESTAMP(3),
    "slipsDocumentId" TEXT,
    "slipsAttachedAt" TIMESTAMP(3),
    "failedStep" TEXT,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "retryAt" TIMESTAMP(3),
    "notes" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Agreement_pkey" PRIMARY KEY ("id")
);
-- A mesma prévia nunca vira dois acordos, e um processo nunca tem dois acordos em andamento.
CREATE UNIQUE INDEX "Agreement_tenantId_previewId_key" ON "Agreement"("tenantId", "previewId");
CREATE UNIQUE INDEX "Agreement_matterId_active_key" ON "Agreement"("tenantId", "matterId") WHERE "status" IN ('PREPARING', 'AWAITING_SIGNATURE', 'SIGNED');
CREATE INDEX "Agreement_tenantId_matterId_idx" ON "Agreement"("tenantId", "matterId");
CREATE INDEX "Agreement_tenantId_contactId_idx" ON "Agreement"("tenantId", "contactId");
CREATE INDEX "Agreement_tenantId_envelopeId_idx" ON "Agreement"("tenantId", "envelopeId");
CREATE INDEX "Agreement_status_retryAt_idx" ON "Agreement"("status", "retryAt");
ALTER TABLE "Agreement" ADD CONSTRAINT "Agreement_matterId_fkey" FOREIGN KEY ("matterId") REFERENCES "Matter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Agreement" ADD CONSTRAINT "Agreement_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "AgreementInstallment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "agreementId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "dueDate" DATE NOT NULL,
    "value" DECIMAL(14,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "paidAt" DATE,
    "chargeRef" TEXT NOT NULL,
    "chargeId" TEXT,
    "chargeRequestedAt" TIMESTAMP(3),
    "chargeIssuedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AgreementInstallment_pkey" PRIMARY KEY ("id")
);
-- Um boleto por parcela: a referência é a chave de idempotência aqui e no emissor.
CREATE UNIQUE INDEX "AgreementInstallment_agreementId_number_key" ON "AgreementInstallment"("agreementId", "number");
CREATE UNIQUE INDEX "AgreementInstallment_chargeRef_key" ON "AgreementInstallment"("chargeRef");
CREATE INDEX "AgreementInstallment_tenantId_chargeId_idx" ON "AgreementInstallment"("tenantId", "chargeId");
ALTER TABLE "AgreementInstallment" ADD CONSTRAINT "AgreementInstallment_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "Agreement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AgreementAuthorization" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "matterId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestKey" TEXT,
    "conversationId" TEXT,
    "reason" TEXT,
    "requested" JSONB NOT NULL DEFAULT '[]',
    "granted" JSONB,
    "note" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AgreementAuthorization_pkey" PRIMARY KEY ("id")
);
-- O mesmo pedido repetido não abre outro enquanto a equipe não decide.
CREATE UNIQUE INDEX "AgreementAuthorization_requestKey_pending_key" ON "AgreementAuthorization"("tenantId", "requestKey") WHERE "status" = 'PENDING';
CREATE INDEX "AgreementAuthorization_tenantId_matterId_idx" ON "AgreementAuthorization"("tenantId", "matterId");
CREATE INDEX "AgreementAuthorization_tenantId_status_createdAt_idx" ON "AgreementAuthorization"("tenantId", "status", "createdAt");
ALTER TABLE "AgreementAuthorization" ADD CONSTRAINT "AgreementAuthorization_matterId_fkey" FOREIGN KEY ("matterId") REFERENCES "Matter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AgreementEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AgreementEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AgreementEvent_tenantId_dedupeKey_key" ON "AgreementEvent"("tenantId", "dedupeKey");
CREATE INDEX "AgreementEvent_status_nextAttemptAt_idx" ON "AgreementEvent"("status", "nextAttemptAt");
