-- CreateEnum
CREATE TYPE "MaterialIssueStatus" AS ENUM ('PENDING_APPROVAL', 'COMPLETED', 'REJECTED');

-- AlterTable
ALTER TABLE "MaterialIssue" ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedById" TEXT,
ADD COLUMN     "rejectionReason" TEXT,
ADD COLUMN     "requiresApproval" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "status" "MaterialIssueStatus" NOT NULL DEFAULT 'COMPLETED',
ADD COLUMN     "totalEstimatedValue" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "totalQty" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "StockAdjustment" ADD COLUMN     "idempotencyKey" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "StockTransfer" ADD COLUMN     "idempotencyKey" TEXT;

-- AlterTable
ALTER TABLE "SystemSetting" ADD COLUMN     "issueQtyThreshold" INTEGER NOT NULL DEFAULT 25,
ADD COLUMN     "issueValueThreshold" DECIMAL(12,2) NOT NULL DEFAULT 10000.00;

-- CreateIndex
CREATE INDEX "MaterialIssue_status_issuedAt_idx" ON "MaterialIssue"("status", "issuedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "StockAdjustment_idempotencyKey_key" ON "StockAdjustment"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "StockTransfer_idempotencyKey_key" ON "StockTransfer"("idempotencyKey");

-- AddForeignKey
ALTER TABLE "MaterialIssue" ADD CONSTRAINT "MaterialIssue_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
