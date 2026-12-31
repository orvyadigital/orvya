-- Organização do menu lateral de cada pessoa (itens fixados, grupos e ordem). Nula: o menu padrão.
ALTER TABLE "UserPreference" ADD COLUMN "navigation" JSONB;
