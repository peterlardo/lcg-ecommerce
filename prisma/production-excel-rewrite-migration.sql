-- Excel-aligned production rewrite (Registre des lots = source, Fiche du jour derived per day)
CREATE TABLE IF NOT EXISTS "ProductionDaySheet" (
  "id" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL,
  "sheetNumber" TEXT NOT NULL,
  "manager" TEXT,
  "qualityControl" TEXT,
  "shifts" TEXT,
  "emptyPackaging" INTEGER,
  "waterM3" DOUBLE PRECISION,
  "electricityKwh" DOUBLE PRECISION,
  "generatorLiters" DOUBLE PRECISION,
  "outageMinutes" INTEGER,
  "machineDowntimeMinutes" INTEGER,
  "incidents" TEXT,
  "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductionDaySheet_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ProductionDaySheet_date_key" ON "ProductionDaySheet"("date");
CREATE UNIQUE INDEX IF NOT EXISTS "ProductionDaySheet_sheetNumber_key" ON "ProductionDaySheet"("sheetNumber");
CREATE INDEX IF NOT EXISTS "ProductionDaySheet_createdAt_idx" ON "ProductionDaySheet"("createdAt");

DO $$ BEGIN
  ALTER TABLE "ProductionDaySheet" ADD CONSTRAINT "ProductionDaySheet_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "ProductionRegisterEntry" (
  "id" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL,
  "daySheetId" TEXT,
  "shift" TEXT,
  "productName" TEXT NOT NULL,
  "productCode" TEXT NOT NULL,
  "lotNumber" TEXT NOT NULL,
  "startTime" TEXT,
  "endTime" TEXT,
  "durationMinutes" INTEGER,
  "machine" TEXT,
  "producedQty" INTEGER NOT NULL DEFAULT 0,
  "rejectedQty" INTEGER NOT NULL DEFAULT 0,
  "conformQty" INTEGER NOT NULL DEFAULT 0,
  "rejectionRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "unit" TEXT NOT NULL DEFAULT 'Kg',
  "operator" TEXT,
  "qualityStatus" TEXT,
  "observations" TEXT,
  "isCancelled" BOOLEAN NOT NULL DEFAULT false,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductionRegisterEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ProductionRegisterEntry_lotNumber_key" ON "ProductionRegisterEntry"("lotNumber");
CREATE INDEX IF NOT EXISTS "ProductionRegisterEntry_date_idx" ON "ProductionRegisterEntry"("date");
CREATE INDEX IF NOT EXISTS "ProductionRegisterEntry_daySheetId_idx" ON "ProductionRegisterEntry"("daySheetId");
CREATE INDEX IF NOT EXISTS "ProductionRegisterEntry_productCode_date_idx" ON "ProductionRegisterEntry"("productCode", "date");

DO $$ BEGIN
  ALTER TABLE "ProductionRegisterEntry" ADD CONSTRAINT "ProductionRegisterEntry_daySheetId_fkey"
  FOREIGN KEY ("daySheetId") REFERENCES "ProductionDaySheet"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;