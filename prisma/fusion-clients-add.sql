-- AlterTable
ALTER TABLE "Client" ADD COLUMN "b2bStatus" TEXT,
ADD COLUMN "discountPercent" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "externalB2bId" INTEGER,
ADD COLUMN "isPartner" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ClientPrice" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientPrice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClientPrice_clientId_idx" ON "ClientPrice"("clientId");

-- CreateIndex
CREATE INDEX "ClientPrice_variantId_idx" ON "ClientPrice"("variantId");

-- CreateIndex
CREATE UNIQUE INDEX "ClientPrice_clientId_variantId_key" ON "ClientPrice"("clientId", "variantId");

-- CreateIndex
CREATE UNIQUE INDEX "Client_externalB2bId_key" ON "Client"("externalB2bId");

-- AlterTable
ALTER TABLE "Order" ADD COLUMN "clientId" TEXT;

-- CreateIndex
CREATE INDEX "Order_clientId_idx" ON "Order"("clientId");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientPrice" ADD CONSTRAINT "ClientPrice_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientPrice" ADD CONSTRAINT "ClientPrice_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
