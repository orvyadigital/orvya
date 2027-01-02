-- Publicações pelo número do processo, para vincular as que chegaram antes do cadastro dele.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "Publication_tenantId_cnjNumber_idx" ON "Publication"("tenantId", "cnjNumber");
