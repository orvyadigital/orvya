-- Instância pelo número: a coleta nos tribunais a procura em todos os escritórios.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "MatterInstance_cnjNumber_idx" ON "MatterInstance"("cnjNumber");
