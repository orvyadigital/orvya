-- Google Drive de cada pessoa do escritório (tokens cifrados) e a pasta do Drive de cada processo, contato e atendimento.
CREATE TABLE "GoogleDriveConnection" (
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
    CONSTRAINT "GoogleDriveConnection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GoogleDriveConnection_tenantId_userId_key" ON "GoogleDriveConnection"("tenantId", "userId");
ALTER TABLE "GoogleDriveConnection" ADD CONSTRAINT "GoogleDriveConnection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GoogleDriveConnection" ADD CONSTRAINT "GoogleDriveConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "GoogleDriveFolder" (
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
    CONSTRAINT "GoogleDriveFolder_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GoogleDriveFolder_um_registro" CHECK (num_nonnulls("matterId", "contactId", "consultationId") = 1)
);
CREATE UNIQUE INDEX "GoogleDriveFolder_tenantId_matterId_key" ON "GoogleDriveFolder"("tenantId", "matterId");
CREATE UNIQUE INDEX "GoogleDriveFolder_tenantId_contactId_key" ON "GoogleDriveFolder"("tenantId", "contactId");
CREATE UNIQUE INDEX "GoogleDriveFolder_tenantId_consultationId_key" ON "GoogleDriveFolder"("tenantId", "consultationId");
-- A pasta é só um vínculo: sai com o registro, sem segurá-lo na lixeira. No Google Drive, nada muda.
ALTER TABLE "GoogleDriveFolder" ADD CONSTRAINT "GoogleDriveFolder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GoogleDriveFolder" ADD CONSTRAINT "GoogleDriveFolder_matterId_fkey" FOREIGN KEY ("matterId") REFERENCES "Matter"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GoogleDriveFolder" ADD CONSTRAINT "GoogleDriveFolder_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GoogleDriveFolder" ADD CONSTRAINT "GoogleDriveFolder_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
