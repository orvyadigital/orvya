-- Contato da atividade: a que nasce na ficha dele ou numa conversa do WhatsApp continua ligada à pessoa, mesmo sem processo.
ALTER TABLE "Activity" ADD COLUMN "contactId" TEXT;
CREATE INDEX "Activity_tenantId_contactId_idx" ON "Activity"("tenantId", "contactId");
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
