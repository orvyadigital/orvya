-- Processo pelo número: a importação o procura em cada linha.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "Matter_tenantId_cnjNumber_idx" ON "Matter"("tenantId", "cnjNumber");
