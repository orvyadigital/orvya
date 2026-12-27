-- Tarefa de execução do acordo que a pessoa não cumpriu, aberta uma vez por acordo.
ALTER TABLE "Agreement" ADD COLUMN "defaultActivityId" TEXT;
