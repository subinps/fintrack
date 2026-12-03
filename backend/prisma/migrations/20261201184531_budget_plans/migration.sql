-- CreateTable
CREATE TABLE "BudgetPlan" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Monthly plan',
    "period" TEXT NOT NULL DEFAULT 'MONTHLY',
    "mode" TEXT NOT NULL DEFAULT 'PERCENT',
    "rolloverDefault" BOOLEAN NOT NULL DEFAULT false,
    "anchorMonth" TEXT NOT NULL,
    "customStart" TIMESTAMP(3),
    "customEnd" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BudgetPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetLine" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "parentId" TEXT,
    "accountId" INTEGER,
    "label" TEXT,
    "percent" DOUBLE PRECISION,
    "targetPaise" BIGINT NOT NULL DEFAULT 0,
    "rollover" BOOLEAN NOT NULL DEFAULT false,
    "rolloverCapPaise" BIGINT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BudgetLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetWeek" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "monthKey" TEXT NOT NULL,
    "weekIndex" INTEGER NOT NULL,
    "weekStart" TIMESTAMP(3) NOT NULL,
    "incomePaise" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BudgetWeek_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetWarning" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "lineId" TEXT,
    "monthKey" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "acknowledgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BudgetWarning_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEndpoint" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "secretHash" TEXT NOT NULL,
    "events" TEXT[] DEFAULT ARRAY['budget.threshold']::TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastStatus" INTEGER,
    "lastErrorAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookEndpoint_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BudgetPlan_userId_deletedAt_idx" ON "BudgetPlan"("userId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BudgetPlan_userId_name_deletedAt_key" ON "BudgetPlan"("userId", "name", "deletedAt");

-- CreateIndex
CREATE INDEX "BudgetLine_planId_parentId_order_idx" ON "BudgetLine"("planId", "parentId", "order");

-- CreateIndex
CREATE INDEX "BudgetLine_accountId_idx" ON "BudgetLine"("accountId");

-- CreateIndex
CREATE INDEX "BudgetWeek_planId_monthKey_idx" ON "BudgetWeek"("planId", "monthKey");

-- CreateIndex
CREATE UNIQUE INDEX "BudgetWeek_planId_monthKey_weekIndex_key" ON "BudgetWeek"("planId", "monthKey", "weekIndex");

-- CreateIndex
CREATE INDEX "BudgetWarning_planId_monthKey_idx" ON "BudgetWarning"("planId", "monthKey");

-- CreateIndex
CREATE UNIQUE INDEX "BudgetWarning_planId_lineId_monthKey_level_key" ON "BudgetWarning"("planId", "lineId", "monthKey", "level");

-- CreateIndex
CREATE INDEX "WebhookEndpoint_userId_idx" ON "WebhookEndpoint"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEndpoint_userId_url_key" ON "WebhookEndpoint"("userId", "url");

-- AddForeignKey
ALTER TABLE "BudgetPlan" ADD CONSTRAINT "BudgetPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetLine" ADD CONSTRAINT "BudgetLine_planId_fkey" FOREIGN KEY ("planId") REFERENCES "BudgetPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetLine" ADD CONSTRAINT "BudgetLine_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "BudgetLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetLine" ADD CONSTRAINT "BudgetLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetWeek" ADD CONSTRAINT "BudgetWeek_planId_fkey" FOREIGN KEY ("planId") REFERENCES "BudgetPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetWarning" ADD CONSTRAINT "BudgetWarning_planId_fkey" FOREIGN KEY ("planId") REFERENCES "BudgetPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetWarning" ADD CONSTRAINT "BudgetWarning_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "BudgetLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookEndpoint" ADD CONSTRAINT "WebhookEndpoint_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "Transaction_tags_gin_idx" RENAME TO "Transaction_tags_idx";
