-- Per-user counterparty account mapping for shared split groups (supports any member in N-person groups).
CREATE TABLE IF NOT EXISTS "SplitCounterAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "accountId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SplitCounterAccount_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SplitCounterAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SplitCounterAccount_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "SplitGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SplitCounterAccount_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "SplitMember"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SplitCounterAccount_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "SplitCounterAccount_userId_groupId_memberId_key" ON "SplitCounterAccount"("userId", "groupId", "memberId");
CREATE INDEX IF NOT EXISTS "SplitCounterAccount_userId_groupId_idx" ON "SplitCounterAccount"("userId", "groupId");
