-- Registre des sorties des chambres froides (registre de contrôle, aucun effet sur le stock)
CREATE TABLE IF NOT EXISTS "ColdRoom" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ColdRoom_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ColdRoom_code_key" ON "ColdRoom"("code");

CREATE TABLE IF NOT EXISTS "ColdRoomExit" (
  "id" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL,
  "time" TEXT,
  "voucherNumber" TEXT NOT NULL,
  "coldRoomId" TEXT NOT NULL,
  "variantId" TEXT NOT NULL,
  "lotNumber" TEXT,
  "quantity" INTEGER NOT NULL,
  "unit" TEXT,
  "reason" TEXT NOT NULL,
  "destination" TEXT,
  "carrier" TEXT,
  "storekeeper" TEXT,
  "observations" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ColdRoomExit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ColdRoomExit_voucherNumber_key" ON "ColdRoomExit"("voucherNumber");
CREATE INDEX IF NOT EXISTS "ColdRoomExit_date_idx" ON "ColdRoomExit"("date");
CREATE INDEX IF NOT EXISTS "ColdRoomExit_coldRoomId_date_idx" ON "ColdRoomExit"("coldRoomId", "date");
CREATE INDEX IF NOT EXISTS "ColdRoomExit_variantId_date_idx" ON "ColdRoomExit"("variantId", "date");

DO $$ BEGIN
  ALTER TABLE "ColdRoomExit" ADD CONSTRAINT "ColdRoomExit_coldRoomId_fkey" FOREIGN KEY ("coldRoomId") REFERENCES "ColdRoom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ColdRoomExit" ADD CONSTRAINT "ColdRoomExit_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Les deux chambres froides de départ
INSERT INTO "ColdRoom" ("id", "code", "name", "sortOrder") VALUES
  ('coldroom_cf1', 'CF1', 'Chambre froide 1', 1),
  ('coldroom_cf2', 'CF2', 'Chambre froide 2', 2)
ON CONFLICT ("code") DO NOTHING;
