-- CreateEnum
CREATE TYPE "ExcessDecision" AS ENUM ('NONE', 'PENDING', 'APPROVED_INTO_STOCK', 'RETURNED_TO_SUPPLIER');

-- CreateEnum
CREATE TYPE "DefectDecision" AS ENUM ('NONE', 'PENDING', 'RETURNED_TO_SUPPLIER', 'WRITTEN_OFF');

-- AlterTable
ALTER TABLE "GoodsReceiptItem" ADD COLUMN     "defectDecision" "DefectDecision" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "excessDecision" "ExcessDecision" NOT NULL DEFAULT 'NONE';

-- AlterTable
ALTER TABLE "PurchaseOrder" ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "rejectionReason" TEXT;

-- AlterTable
ALTER TABLE "PurchaseRequest" ADD COLUMN     "idempotencyKey" TEXT;

-- AlterTable
ALTER TABLE "StockTransfer" ADD COLUMN     "dispatchIdempotencyKey" TEXT,
ADD COLUMN     "receiveIdempotencyKey" TEXT,
ADD COLUMN     "rejectionReason" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_idempotencyKey_key" ON "PurchaseOrder"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseRequest_idempotencyKey_key" ON "PurchaseRequest"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "StockTransfer_dispatchIdempotencyKey_key" ON "StockTransfer"("dispatchIdempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "StockTransfer_receiveIdempotencyKey_key" ON "StockTransfer"("receiveIdempotencyKey");

-- Milestone 4 Data Integrity CHECK Constraints
ALTER TABLE "GoodsReceiptItem" ADD CONSTRAINT "GoodsReceiptItem_qty_nonneg" CHECK (
  "orderedQtySnapshot" > 0 AND
  "receivedQty" >= 0 AND
  "acceptedQty" >= 0 AND
  "damagedQty" >= 0 AND
  "rejectedQty" >= 0 AND
  "excessQty" >= 0 AND
  ("acceptedQty" + "damagedQty" + "rejectedQty" + "excessQty") = "receivedQty"
);

ALTER TABLE "StockTransferItem" ADD CONSTRAINT "StockTransferItem_receipt_bounds" CHECK (
  ("receivedQty" + "transitLossQty") <= "dispatchedQty" OR "dispatchedQty" = 0
);
