-- Instâncias de um processo. Só pelo processo, que é como a chave estrangeira as procura ao excluí-lo.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "MatterInstance_matterId_idx" ON "MatterInstance"("matterId");
