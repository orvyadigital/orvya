-- OneDrive de cada pessoa do escritório (tokens cifrados) e a pasta do OneDrive de cada processo, contato e atendimento.
CREATE TABLE "OneDriveConnection" (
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
    CONSTRAINT "OneDriveConnection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OneDriveConnection_tenantId_userId_key" ON "OneDriveConnection"("tenantId", "userId");
ALTER TABLE "OneDriveConnection" ADD CONSTRAINT "OneDriveConnection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OneDriveConnection" ADD CONSTRAINT "OneDriveConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "OneDriveFolder" (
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
    CONSTRAINT "OneDriveFolder_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OneDriveFolder_um_registro" CHECK (num_nonnulls("matterId", "contactId", "consultationId") = 1)
);
CREATE UNIQUE INDEX "OneDriveFolder_tenantId_matterId_key" ON "OneDriveFolder"("tenantId", "matterId");
CREATE UNIQUE INDEX "OneDriveFolder_tenantId_contactId_key" ON "OneDriveFolder"("tenantId", "contactId");
CREATE UNIQUE INDEX "OneDriveFolder_tenantId_consultationId_key" ON "OneDriveFolder"("tenantId", "consultationId");
-- A pasta é só um vínculo: sai com o registro, sem segurá-lo na lixeira. No OneDrive, nada muda.
ALTER TABLE "OneDriveFolder" ADD CONSTRAINT "OneDriveFolder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OneDriveFolder" ADD CONSTRAINT "OneDriveFolder_matterId_fkey" FOREIGN KEY ("matterId") REFERENCES "Matter"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OneDriveFolder" ADD CONSTRAINT "OneDriveFolder_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OneDriveFolder" ADD CONSTRAINT "OneDriveFolder_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
