-- Lixeira do painel do sino: o aviso excluído sai das listas e dos contadores e pode ser restaurado.
ALTER TABLE "Alert" ADD COLUMN "trashedAt" TIMESTAMP(3);
