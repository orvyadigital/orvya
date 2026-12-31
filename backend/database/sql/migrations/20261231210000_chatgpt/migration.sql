-- ChatGPT de cada pessoa do escritório (tokens cifrados): as perguntas dela à IA usam o plano dela.
CREATE TABLE "ChatgptConnection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "model" TEXT,
    "refreshTokenEnc" TEXT NOT NULL,
    "accessTokenEnc" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ChatgptConnection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ChatgptConnection_tenantId_userId_key" ON "ChatgptConnection"("tenantId", "userId");
ALTER TABLE "ChatgptConnection" ADD CONSTRAINT "ChatgptConnection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatgptConnection" ADD CONSTRAINT "ChatgptConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
