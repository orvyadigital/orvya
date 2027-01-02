-- Ficha do processo: o limite por escritório, contadas as excluídas, passa de 9999 para 999999. Só alarga as regras: a
-- versão anterior do sistema continua funcionando com elas.
ALTER TABLE "Matter" DROP CONSTRAINT IF EXISTS "Matter_recordNumber_range";
ALTER TABLE "Matter" ADD CONSTRAINT "Matter_recordNumber_range" CHECK ("recordNumber" BETWEEN 1 AND 999999);
ALTER TABLE "MatterRecordCounter" DROP CONSTRAINT IF EXISTS "MatterRecordCounter_value_check";
ALTER TABLE "MatterRecordCounter" ADD CONSTRAINT "MatterRecordCounter_value_check" CHECK ("value" BETWEEN 0 AND 999999);

CREATE OR REPLACE FUNCTION assign_matter_record_number() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "MatterRecordCounter" ("tenantId", "value") VALUES (NEW."tenantId", 1)
  ON CONFLICT ("tenantId") DO UPDATE SET "value" = "MatterRecordCounter"."value" + 1
    WHERE "MatterRecordCounter"."value" < 999999
  RETURNING "value" INTO NEW."recordNumber";
  IF NEW."recordNumber" IS NULL THEN
    RAISE EXCEPTION 'MATTER_RECORD_NUMBER_EXHAUSTED';
  END IF;
  RETURN NEW;
END;
$$;
