-- Publicações de um processo: a ficha dele, a exclusão e a passagem para outro processo.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "Publication_tenantId_matterId_idx" ON "Publication"("tenantId", "matterId");
