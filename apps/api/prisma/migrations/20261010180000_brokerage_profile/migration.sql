ALTER TABLE "Workspace" ADD COLUMN "licenceNumber" TEXT,
ADD COLUMN "licenceDeferred" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "logoKey" TEXT;
