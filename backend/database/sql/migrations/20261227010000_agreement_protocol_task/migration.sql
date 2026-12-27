-- Tarefa do protocolo do acordo no processo, à parte da que acompanha os pagamentos.
ALTER TABLE "Agreement" ADD COLUMN "protocolActivityId" TEXT;
ALTER TABLE "Agreement" ADD COLUMN "protocolAttachedAt" TIMESTAMP(3);
ALTER TABLE "Agreement" ADD COLUMN "protocolSlipsAttachedAt" TIMESTAMP(3);
