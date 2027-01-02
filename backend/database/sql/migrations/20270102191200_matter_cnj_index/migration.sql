-- Processo pelo número: a importação o procura em cada linha, e a coleta nos tribunais, em todos os escritórios.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "Matter_cnjNumber_idx" ON "Matter"("cnjNumber");
