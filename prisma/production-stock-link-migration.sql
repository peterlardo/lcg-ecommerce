-- Production reliée au catalogue et au stock (2026-12-01)
-- 1. Chaque paramètre de production est rattaché à un format vendu (ProductVariant).
-- 2. Chaque lot du registre garde le lot de stock créé à partir de sa quantité conforme.
-- À exécuter après production-program-migration.sql. Sans effet sur les données existantes.

ALTER TABLE "ProductionParam" ADD COLUMN IF NOT EXISTS "variantId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "ProductionParam_variantId_key" ON "ProductionParam"("variantId");
DO $$ BEGIN
  ALTER TABLE "ProductionParam" ADD CONSTRAINT "ProductionParam_variantId_fkey"
    FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "ProductionRegisterEntry" ADD COLUMN IF NOT EXISTS "stockLotId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "ProductionRegisterEntry_stockLotId_key" ON "ProductionRegisterEntry"("stockLotId");
DO $$ BEGIN
  ALTER TABLE "ProductionRegisterEntry" ADD CONSTRAINT "ProductionRegisterEntry_stockLotId_fkey"
    FOREIGN KEY ("stockLotId") REFERENCES "ProductionLot"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
