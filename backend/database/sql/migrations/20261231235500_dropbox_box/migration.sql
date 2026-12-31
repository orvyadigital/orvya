-- Dropbox e Box de cada pessoa do escritório (tokens cifrados) e a pasta de cada processo, contato e atendimento em cada um.
CREATE TABLE "DropboxConnection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "refreshTokenEnc" TEXT NOT NULL,
    "accessTokenEnc" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DropboxConnection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DropboxConnection_tenantId_userId_key" ON "DropboxConnection"("tenantId", "userId");
ALTER TABLE "DropboxConnection" ADD CONSTRAINT "DropboxConnection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DropboxConnection" ADD CONSTRAINT "DropboxConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "DropboxFolder" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "matterId" TEXT,
    "contactId" TEXT,
    "consultationId" TEXT,
    "folderId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DropboxFolder_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DropboxFolder_um_registro" CHECK (num_nonnulls("matterId", "contactId", "consultationId") = 1)
);
CREATE UNIQUE INDEX "DropboxFolder_tenantId_matterId_key" ON "DropboxFolder"("tenantId", "matterId");
CREATE UNIQUE INDEX "DropboxFolder_tenantId_contactId_key" ON "DropboxFolder"("tenantId", "contactId");
CREATE UNIQUE INDEX "DropboxFolder_tenantId_consultationId_key" ON "DropboxFolder"("tenantId", "consultationId");
-- A pasta é só um vínculo: sai com o registro, sem segurá-lo na lixeira. No Dropbox, nada muda.
ALTER TABLE "DropboxFolder" ADD CONSTRAINT "DropboxFolder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DropboxFolder" ADD CONSTRAINT "DropboxFolder_matterId_fkey" FOREIGN KEY ("matterId") REFERENCES "Matter"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DropboxFolder" ADD CONSTRAINT "DropboxFolder_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DropboxFolder" ADD CONSTRAINT "DropboxFolder_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "BoxConnection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "refreshTokenEnc" TEXT NOT NULL,
    "accessTokenEnc" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BoxConnection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BoxConnection_tenantId_userId_key" ON "BoxConnection"("tenantId", "userId");
ALTER TABLE "BoxConnection" ADD CONSTRAINT "BoxConnection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BoxConnection" ADD CONSTRAINT "BoxConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "BoxFolder" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "matterId" TEXT,
    "contactId" TEXT,
    "consultationId" TEXT,
    "folderId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BoxFolder_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "BoxFolder_um_registro" CHECK (num_nonnulls("matterId", "contactId", "consultationId") = 1)
);
CREATE UNIQUE INDEX "BoxFolder_tenantId_matterId_key" ON "BoxFolder"("tenantId", "matterId");
CREATE UNIQUE INDEX "BoxFolder_tenantId_contactId_key" ON "BoxFolder"("tenantId", "contactId");
CREATE UNIQUE INDEX "BoxFolder_tenantId_consultationId_key" ON "BoxFolder"("tenantId", "consultationId");
ALTER TABLE "BoxFolder" ADD CONSTRAINT "BoxFolder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BoxFolder" ADD CONSTRAINT "BoxFolder_matterId_fkey" FOREIGN KEY ("matterId") REFERENCES "Matter"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BoxFolder" ADD CONSTRAINT "BoxFolder_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BoxFolder" ADD CONSTRAINT "BoxFolder_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
