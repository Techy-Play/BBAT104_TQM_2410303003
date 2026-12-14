-- M14.1: Multi-Tenant Platform Foundation (Non-Destructive Additive Migration + Backfill)

-- 1. Add SUPER_ADMIN role and StoreStatus enum
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'SUPER_ADMIN';

CREATE TYPE "StoreStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- 2. Create Store table
CREATE TABLE "Store" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "location" TEXT,
    "status" "StoreStatus" NOT NULL DEFAULT 'ACTIVE',
    "currencyCode" TEXT NOT NULL DEFAULT 'INR',
    "currencySymbol" TEXT NOT NULL DEFAULT '₹',
    "adjustmentQtyThreshold" INTEGER NOT NULL DEFAULT 25,
    "adjustmentValueThreshold" DECIMAL(12,2) NOT NULL DEFAULT 10000.00,
    "issueQtyThreshold" INTEGER NOT NULL DEFAULT 25,
    "issueValueThreshold" DECIMAL(12,2) NOT NULL DEFAULT 10000.00,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Store_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Store_code_key" ON "Store"("code");
CREATE INDEX "Store_status_code_idx" ON "Store"("status", "code");

-- 3. Seed default flagship store SF-MAIN preserving any existing GLOBAL SystemSetting thresholds
INSERT INTO "Store" (
    "id",
    "code",
    "name",
    "location",
    "status",
    "currencyCode",
    "currencySymbol",
    "adjustmentQtyThreshold",
    "adjustmentValueThreshold",
    "issueQtyThreshold",
    "issueValueThreshold",
    "updatedAt"
)
SELECT
    'store-sf-main',
    'SF-MAIN',
    'StockFlow Flagship Store',
    'Haldwani, Uttarakhand',
    'ACTIVE',
    COALESCE((SELECT "currencyCode" FROM "SystemSetting" WHERE "id" = 'GLOBAL' LIMIT 1), 'INR'),
    COALESCE((SELECT "currencySymbol" FROM "SystemSetting" WHERE "id" = 'GLOBAL' LIMIT 1), '₹'),
    COALESCE((SELECT "adjustmentQtyThreshold" FROM "SystemSetting" WHERE "id" = 'GLOBAL' LIMIT 1), 25),
    COALESCE((SELECT "adjustmentValueThreshold" FROM "SystemSetting" WHERE "id" = 'GLOBAL' LIMIT 1), 10000.00),
    COALESCE((SELECT "issueQtyThreshold" FROM "SystemSetting" WHERE "id" = 'GLOBAL' LIMIT 1), 25),
    COALESCE((SELECT "issueValueThreshold" FROM "SystemSetting" WHERE "id" = 'GLOBAL' LIMIT 1), 10000.00),
    CURRENT_TIMESTAMP
ON CONFLICT ("code") DO NOTHING;

-- 4. Add additive storeId / cross-store columns
ALTER TABLE "CustomRole" ADD COLUMN "storeId" TEXT;
ALTER TABLE "User" ADD COLUMN "storeId" TEXT;
ALTER TABLE "SystemSetting" ADD COLUMN "storeId" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN "storeId" TEXT;
ALTER TABLE "Category" ADD COLUMN "storeId" TEXT;
ALTER TABLE "Supplier" ADD COLUMN "storeId" TEXT, ADD COLUMN "linkedStoreId" TEXT;
ALTER TABLE "Product" ADD COLUMN "storeId" TEXT;
ALTER TABLE "Warehouse" ADD COLUMN "storeId" TEXT;
ALTER TABLE "StockBalance" ADD COLUMN "storeId" TEXT;
ALTER TABLE "StockMovement" ADD COLUMN "storeId" TEXT;
ALTER TABLE "PurchaseRequest" ADD COLUMN "storeId" TEXT;
ALTER TABLE "PurchaseOrder" ADD COLUMN "storeId" TEXT;
ALTER TABLE "GoodsReceipt" ADD COLUMN "storeId" TEXT;
ALTER TABLE "MaterialIssue" ADD COLUMN "storeId" TEXT;
ALTER TABLE "MaterialReturn" ADD COLUMN "storeId" TEXT;
ALTER TABLE "StockAdjustment" ADD COLUMN "storeId" TEXT;
ALTER TABLE "StockTransfer" ADD COLUMN "storeId" TEXT;
ALTER TABLE "SavedSearchPreset" ADD COLUMN "storeId" TEXT;
ALTER TABLE "PerformanceBenchmark" ADD COLUMN "storeId" TEXT;
ALTER TABLE "DefectLog" ADD COLUMN "storeId" TEXT;
ALTER TABLE "PdcaAction" ADD COLUMN "storeId" TEXT;
ALTER TABLE "PosSale" ADD COLUMN "storeId" TEXT;
ALTER TABLE "PosReturn" ADD COLUMN "storeId" TEXT;
ALTER TABLE "CustomerOrder" ADD COLUMN "storeId" TEXT, ADD COLUMN "buyerStoreId" TEXT;
ALTER TABLE "SupplierDispatch" ADD COLUMN "storeId" TEXT;
ALTER TABLE "Notification" ADD COLUMN "storeId" TEXT;

-- 5. Backfill all existing M0-M13 records to SF-MAIN (non-destructive)
UPDATE "User"
SET "storeId" = 'store-sf-main'
WHERE "storeId" IS NULL
  AND "role" IN ('ADMIN', 'INVENTORY_MANAGER', 'PURCHASE_MANAGER', 'STOREKEEPER', 'BILLING_CASHIER', 'TQM_AUDITOR');

UPDATE "AuditLog" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "Category" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "Supplier" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "Product" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "Warehouse" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "StockBalance" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "StockMovement" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "PurchaseRequest" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "PurchaseOrder" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "GoodsReceipt" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "MaterialIssue" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "MaterialReturn" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "StockAdjustment" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "StockTransfer" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "DefectLog" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "PdcaAction" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "PosSale" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "PosReturn" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "CustomerOrder" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;
UPDATE "SupplierDispatch" SET "storeId" = 'store-sf-main' WHERE "storeId" IS NULL;

-- 6. Create tenant indexes
CREATE INDEX "CustomRole_storeId_idx" ON "CustomRole"("storeId");
CREATE INDEX "User_storeId_role_isActive_idx" ON "User"("storeId", "role", "isActive");
CREATE UNIQUE INDEX "SystemSetting_storeId_key" ON "SystemSetting"("storeId");
CREATE INDEX "AuditLog_storeId_createdAt_idx" ON "AuditLog"("storeId", "createdAt" DESC);
CREATE INDEX "Category_storeId_idx" ON "Category"("storeId");
CREATE INDEX "Supplier_storeId_status_idx" ON "Supplier"("storeId", "status");
CREATE INDEX "Supplier_linkedStoreId_idx" ON "Supplier"("linkedStoreId");
CREATE INDEX "Product_storeId_status_idx" ON "Product"("storeId", "status");
CREATE INDEX "Warehouse_storeId_isActive_idx" ON "Warehouse"("storeId", "isActive");
CREATE INDEX "StockBalance_storeId_idx" ON "StockBalance"("storeId");
CREATE INDEX "StockMovement_storeId_createdAt_idx" ON "StockMovement"("storeId", "createdAt" DESC);
CREATE INDEX "PurchaseRequest_storeId_status_idx" ON "PurchaseRequest"("storeId", "status");
CREATE INDEX "PurchaseOrder_storeId_status_idx" ON "PurchaseOrder"("storeId", "status");
CREATE INDEX "GoodsReceipt_storeId_status_idx" ON "GoodsReceipt"("storeId", "status");
CREATE INDEX "MaterialIssue_storeId_status_idx" ON "MaterialIssue"("storeId", "status");
CREATE INDEX "MaterialReturn_storeId_returnedAt_idx" ON "MaterialReturn"("storeId", "returnedAt" DESC);
CREATE INDEX "StockAdjustment_storeId_status_idx" ON "StockAdjustment"("storeId", "status");
CREATE INDEX "StockTransfer_storeId_status_idx" ON "StockTransfer"("storeId", "status");
CREATE INDEX "SavedSearchPreset_storeId_idx" ON "SavedSearchPreset"("storeId");
CREATE INDEX "PerformanceBenchmark_storeId_idx" ON "PerformanceBenchmark"("storeId");
CREATE INDEX "DefectLog_storeId_status_idx" ON "DefectLog"("storeId", "status");
CREATE INDEX "PdcaAction_storeId_idx" ON "PdcaAction"("storeId");
CREATE INDEX "PosSale_storeId_createdAt_idx" ON "PosSale"("storeId", "createdAt" DESC);
CREATE INDEX "PosReturn_storeId_idx" ON "PosReturn"("storeId");
CREATE INDEX "CustomerOrder_storeId_status_idx" ON "CustomerOrder"("storeId", "status");
CREATE INDEX "CustomerOrder_buyerStoreId_idx" ON "CustomerOrder"("buyerStoreId");
CREATE INDEX "SupplierDispatch_storeId_idx" ON "SupplierDispatch"("storeId");
CREATE INDEX "Notification_storeId_idx" ON "Notification"("storeId");

-- 7. Add foreign keys
ALTER TABLE "CustomRole" ADD CONSTRAINT "CustomRole_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "User" ADD CONSTRAINT "User_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SystemSetting" ADD CONSTRAINT "SystemSetting_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Category" ADD CONSTRAINT "Category_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_linkedStoreId_fkey" FOREIGN KEY ("linkedStoreId") REFERENCES "Store"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Product" ADD CONSTRAINT "Product_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Warehouse" ADD CONSTRAINT "Warehouse_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StockBalance" ADD CONSTRAINT "StockBalance_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PurchaseRequest" ADD CONSTRAINT "PurchaseRequest_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GoodsReceipt" ADD CONSTRAINT "GoodsReceipt_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MaterialIssue" ADD CONSTRAINT "MaterialIssue_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MaterialReturn" ADD CONSTRAINT "MaterialReturn_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StockAdjustment" ADD CONSTRAINT "StockAdjustment_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StockTransfer" ADD CONSTRAINT "StockTransfer_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SavedSearchPreset" ADD CONSTRAINT "SavedSearchPreset_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PerformanceBenchmark" ADD CONSTRAINT "PerformanceBenchmark_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DefectLog" ADD CONSTRAINT "DefectLog_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PdcaAction" ADD CONSTRAINT "PdcaAction_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PosSale" ADD CONSTRAINT "PosSale_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PosReturn" ADD CONSTRAINT "PosReturn_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerOrder" ADD CONSTRAINT "CustomerOrder_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerOrder" ADD CONSTRAINT "CustomerOrder_buyerStoreId_fkey" FOREIGN KEY ("buyerStoreId") REFERENCES "Store"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SupplierDispatch" ADD CONSTRAINT "SupplierDispatch_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
