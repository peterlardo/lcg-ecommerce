-- Controlled drop for client/B2B/partner fusion legacy only.
-- Excludes unrelated datasource-drift objects (LotStock/SellerDailyStock/backup tables, LotAllocation.pointOfSaleId, StockMovement.sellerDailyStockId, CashMovement default) not part of this migration.

-- DropForeignKey
ALTER TABLE "Order" DROP CONSTRAINT IF EXISTS "Order_b2bClientId_fkey";

-- DropForeignKey
ALTER TABLE "Order" DROP CONSTRAINT IF EXISTS "Order_partnerId_fkey";

-- DropForeignKey
ALTER TABLE "PartnerPrice" DROP CONSTRAINT IF EXISTS "PartnerPrice_partnerId_fkey";

-- DropForeignKey
ALTER TABLE "PartnerPrice" DROP CONSTRAINT IF EXISTS "PartnerPrice_variantId_fkey";

-- DropIndex
DROP INDEX IF EXISTS "Order_b2bClientId_idx";

-- DropIndex
DROP INDEX IF EXISTS "Order_partnerId_idx";

-- AlterTable
ALTER TABLE "Order" DROP COLUMN IF EXISTS "b2bClientId",
DROP COLUMN IF EXISTS "partnerId";

-- DropTable
DROP TABLE IF EXISTS "PartnerPrice";

-- DropTable
DROP TABLE IF EXISTS "Partner";

-- DropTable
DROP TABLE IF EXISTS "B2BClient";

