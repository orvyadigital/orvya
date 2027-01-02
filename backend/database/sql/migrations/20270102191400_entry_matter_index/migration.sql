-- Lançamentos de um processo. Só pelo processo, que é como a chave estrangeira os procura ao excluí-lo.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "FinancialEntry_matterId_idx" ON "FinancialEntry"("matterId");
