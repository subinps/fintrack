CREATE TABLE IF NOT EXISTS "McpOAuthClient" (
    "clientId" TEXT NOT NULL,
    "clientSecret" TEXT,
    "clientSecretExpiresAt" INTEGER,
    "clientIdIssuedAt" INTEGER NOT NULL,
    "redirectUris" TEXT[],
    "clientName" TEXT,
    "tokenEndpointAuthMethod" TEXT NOT NULL DEFAULT 'client_secret_post',
    "metadata" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "McpOAuthClient_pkey" PRIMARY KEY ("clientId")
);

CREATE TABLE IF NOT EXISTS "McpOAuthCode" (
    "code" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "codeChallenge" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY['read']::TEXT[],
    "writeMode" TEXT NOT NULL DEFAULT 'DRAFT',
    "resource" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "McpOAuthCode_pkey" PRIMARY KEY ("code")
);

CREATE TABLE IF NOT EXISTS "McpOAuthRefreshToken" (
    "tokenHash" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "patId" TEXT,
    "scopes" TEXT[] DEFAULT ARRAY['read']::TEXT[],
    "writeMode" TEXT NOT NULL DEFAULT 'DRAFT',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "McpOAuthRefreshToken_pkey" PRIMARY KEY ("tokenHash")
);

CREATE INDEX IF NOT EXISTS "McpOAuthCode_clientId_expiresAt_idx" ON "McpOAuthCode"("clientId", "expiresAt");
CREATE INDEX IF NOT EXISTS "McpOAuthRefreshToken_userId_revokedAt_idx" ON "McpOAuthRefreshToken"("userId", "revokedAt");
CREATE INDEX IF NOT EXISTS "McpOAuthRefreshToken_patId_idx" ON "McpOAuthRefreshToken"("patId");

ALTER TABLE "McpOAuthCode" ADD CONSTRAINT "McpOAuthCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "McpOAuthRefreshToken" ADD CONSTRAINT "McpOAuthRefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
