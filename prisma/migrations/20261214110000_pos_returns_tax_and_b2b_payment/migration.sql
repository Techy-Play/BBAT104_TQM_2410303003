ALTER TYPE "ReferenceDocType" ADD VALUE IF NOT EXISTS 'POS_RETURN';
ALTER TYPE "CustomerOrderStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';

DO $$ BEGIN
  CREATE TYPE "CustomerPaymentStatus" AS ENUM ('UNPAID', 'PAID', 'WAIVED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "PosSale"
  ADD COLUMN IF NOT EXISTS "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "subtotalAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "taxAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

UPDATE "PosSale" SET "subtotalAmount" = "totalAmount" WHERE "subtotalAmount" = 0;

ALTER TABLE "PosSaleItem"
  ADD COLUMN IF NOT EXISTS "returnedQty" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "PosReturn" (
    "id" TEXT NOT NULL,
    "returnNumber" TEXT NOT NULL,
    "posSaleId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "refundAmount" DECIMAL(14,2) NOT NULL,
    "processedById" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PosReturn_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PosReturnItem" (
    "id" TEXT NOT NULL,
    "posReturnId" TEXT NOT NULL,
    "posSaleItemId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "returnQty" INTEGER NOT NULL,
    "refundLineTotal" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "PosReturnItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PosReturn_returnNumber_key" ON "PosReturn"("returnNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "PosReturn_idempotencyKey_key" ON "PosReturn"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "PosReturn_posSaleId_createdAt_idx" ON "PosReturn"("posSaleId", "createdAt" DESC);
CREATE UNIQUE INDEX IF NOT EXISTS "PosReturnItem_posReturnId_posSaleItemId_key" ON "PosReturnItem"("posReturnId", "posSaleItemId");

DO $$ BEGIN
  ALTER TABLE "PosReturn" ADD CONSTRAINT "PosReturn_posSaleId_fkey" FOREIGN KEY ("posSaleId") REFERENCES "PosSale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PosReturn" ADD CONSTRAINT "PosReturn_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PosReturn" ADD CONSTRAINT "PosReturn_processedById_fkey" FOREIGN KEY ("processedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PosReturnItem" ADD CONSTRAINT "PosReturnItem_posReturnId_fkey" FOREIGN KEY ("posReturnId") REFERENCES "PosReturn"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PosReturnItem" ADD CONSTRAINT "PosReturnItem_posSaleItemId_fkey" FOREIGN KEY ("posSaleItemId") REFERENCES "PosSaleItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PosReturnItem" ADD CONSTRAINT "PosReturnItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "CustomerOrder"
  ADD COLUMN IF NOT EXISTS "paymentStatus" "CustomerPaymentStatus" NOT NULL DEFAULT 'UNPAID',
  ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMP(3);