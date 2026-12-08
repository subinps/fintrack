-- AlterTable
ALTER TABLE "SplitGroup" ADD COLUMN "crossNetEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "SplitAdjustment" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "createdById" TEXT,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT NOT NULL,
    "hopsJson" JSONB NOT NULL,
    "explanation" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SplitAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SplitAdjustmentLeg" (
    "id" TEXT NOT NULL,
    "adjustmentId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "counterMemberId" TEXT NOT NULL,
    "deltaPaise" BIGINT NOT NULL,

    CONSTRAINT "SplitAdjustmentLeg_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SplitAdjustmentEntry" (
    "id" TEXT NOT NULL,
    "adjustmentId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "transactionId" INTEGER,

    CONSTRAINT "SplitAdjustmentEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SplitAdjustment_groupId_date_idx" ON "SplitAdjustment"("groupId", "date");

-- CreateIndex
CREATE INDEX "SplitAdjustmentLeg_adjustmentId_memberId_idx" ON "SplitAdjustmentLeg"("adjustmentId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "SplitAdjustmentEntry_adjustmentId_memberId_key" ON "SplitAdjustmentEntry"("adjustmentId", "memberId");

-- AddForeignKey
ALTER TABLE "SplitAdjustment" ADD CONSTRAINT "SplitAdjustment_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "SplitGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SplitAdjustmentLeg" ADD CONSTRAINT "SplitAdjustmentLeg_adjustmentId_fkey" FOREIGN KEY ("adjustmentId") REFERENCES "SplitAdjustment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SplitAdjustmentEntry" ADD CONSTRAINT "SplitAdjustmentEntry_adjustmentId_fkey" FOREIGN KEY ("adjustmentId") REFERENCES "SplitAdjustment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
