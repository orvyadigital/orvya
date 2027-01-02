-- Lançamentos de um contato. Só pelo contato, que é como a chave estrangeira os procura ao excluí-lo.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "FinancialEntry_counterpartId_idx" ON "FinancialEntry"("counterpartId");
