-- Programmes de production (planning, aucun effet sur le stock)
CREATE TABLE IF NOT EXISTS "ProductionProgram" (
  "id" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL,
  "title" TEXT,
  "notes" TEXT,
  "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductionProgram_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ProductionProgram_date_key" ON "ProductionProgram"("date");
CREATE INDEX IF NOT EXISTS "ProductionProgram_createdAt_idx" ON "ProductionProgram"("createdAt");

CREATE TABLE IF NOT EXISTS "ProductionProgramLine" (
  "id" TEXT NOT NULL,
  "programId" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "productCode" TEXT NOT NULL,
  "unit" TEXT NOT NULL DEFAULT 'Kg',
  "plannedQty" INTEGER NOT NULL DEFAULT 0,
  "shift" TEXT,
  "observations" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductionProgramLine_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ProductionProgramLine_programId_idx" ON "ProductionProgramLine"("programId");

DO $$ BEGIN
  ALTER TABLE "ProductionProgram" ADD CONSTRAINT "ProductionProgram_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ProductionProgramLine" ADD CONSTRAINT "ProductionProgramLine_programId_fkey" FOREIGN KEY ("programId") REFERENCES "ProductionProgram"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
