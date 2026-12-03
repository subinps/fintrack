-- Groups shared between FinTrack users: invites linked to real accounts, a per-group
-- posting mode, and per-member approvals for APPROVE groups.

CREATE TYPE "SplitPostingMode" AS ENUM ('AUTO', 'DRAFT', 'APPROVE');
CREATE TYPE "SplitMemberStatus" AS ENUM ('ACTIVE', 'INVITED', 'DECLINED');

ALTER TABLE "SplitGroup" ADD COLUMN "postingMode" "SplitPostingMode" NOT NULL DEFAULT 'DRAFT';

ALTER TABLE "SplitMember"
  ADD COLUMN "userId" TEXT,
  ADD COLUMN "status" "SplitMemberStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "postAccountId" INTEGER,
  ADD COLUMN "invitedAt" TIMESTAMP(3),
  ADD COLUMN "respondedAt" TIMESTAMP(3);

-- The owner's own member row belongs to the owner's account.
UPDATE "SplitMember" m
SET "userId" = g."userId"
FROM "SplitGroup" g
WHERE m."groupId" = g."id" AND m."isMe" = TRUE;

ALTER TABLE "SplitMember"
  ADD CONSTRAINT "SplitMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "SplitMember_userId_idx" ON "SplitMember"("userId");

ALTER TABLE "SplitExpense" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'APPROVED';

CREATE TABLE "SplitApproval" (
    "id" TEXT NOT NULL,
    "expenseId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "respondedAt" TIMESTAMP(3),
    CONSTRAINT "SplitApproval_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SplitApproval_expenseId_memberId_key" ON "SplitApproval"("expenseId", "memberId");
CREATE INDEX "SplitApproval_memberId_idx" ON "SplitApproval"("memberId");

ALTER TABLE "SplitApproval"
  ADD CONSTRAINT "SplitApproval_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "SplitExpense"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "SplitApproval_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "SplitMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A posted share belongs to the member who posted it, not only to the owner.
ALTER TABLE "SplitShare" ADD COLUMN "transactionId" INTEGER;

UPDATE "SplitShare" s
SET "transactionId" = e."transactionId"
FROM "SplitExpense" e, "SplitMember" m
WHERE s."expenseId" = e."id" AND s."memberId" = m."id" AND m."isMe" = TRUE;
