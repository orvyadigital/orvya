-- Fases do quadro do CRM: o status das atividades visto pelo escritório. Cada fase pertence a uma das situações de sempre
-- (a concluir, concluída ou cancelada), que continuam mandando em avisos, relatórios e aplicativos. A atividade sem fase,
-- ou com fase de outra situação, aparece na fase padrão da situação dela: toda atividade está no quadro sem gravar nada.
CREATE TABLE "ActivityStage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "status" "ActivityStatus" NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ActivityStage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ActivityStage_tenantId_position_idx" ON "ActivityStage"("tenantId", "position");
CREATE UNIQUE INDEX "ActivityStage_tenantId_name_key" ON "ActivityStage"("tenantId", lower("name"));
CREATE UNIQUE INDEX "ActivityStage_tenantId_status_default_key" ON "ActivityStage"("tenantId", "status") WHERE "isDefault";
ALTER TABLE "Activity" ADD COLUMN "stageId" TEXT;
CREATE INDEX "Activity_tenantId_status_stageId_idx" ON "Activity"("tenantId", "status", "stageId");
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "ActivityStage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
