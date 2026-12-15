-- CreateEnum
CREATE TYPE "ComplaintCategory" AS ENUM (
  'PLATFORM_UI_UX',
  'PLATFORM_FUNCTIONALITY',
  'PRODUCT_QUALITY',
  'INVENTORY_INTERNAL',
  'SUPPLIER_PROCUREMENT',
  'STORE_INTERNAL',
  'OTHER'
);

-- CreateEnum
CREATE TYPE "ComplaintPriority" AS ENUM (
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL'
);

-- CreateEnum
CREATE TYPE "ComplaintStatus" AS ENUM (
  'OPEN',
  'IN_REVIEW',
  'RESOLVED',
  'CLOSED'
);

-- CreateTable
CREATE TABLE "Complaint" (
  "id" TEXT NOT NULL,
  "complaintNumber" TEXT NOT NULL,
  "storeId" TEXT,
  "createdById" TEXT NOT NULL,
  "createdByRole" "Role" NOT NULL,
  "category" "ComplaintCategory" NOT NULL,
  "priority" "ComplaintPriority" NOT NULL DEFAULT 'MEDIUM',
  "status" "ComplaintStatus" NOT NULL DEFAULT 'OPEN',
  "subject" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "relatedEntity" TEXT,
  "assignedRole" "Role" NOT NULL,
  "resolutionNote" TEXT,
  "resolvedById" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "Complaint_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Complaint_complaintNumber_key" ON "Complaint"("complaintNumber");

-- CreateIndex
CREATE INDEX "Complaint_storeId_assignedRole_status_createdAt_idx" ON "Complaint"("storeId", "assignedRole", "status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Complaint_assignedRole_status_createdAt_idx" ON "Complaint"("assignedRole", "status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Complaint_createdById_createdAt_idx" ON "Complaint"("createdById", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "Complaint" ADD CONSTRAINT "Complaint_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Complaint" ADD CONSTRAINT "Complaint_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Complaint" ADD CONSTRAINT "Complaint_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
