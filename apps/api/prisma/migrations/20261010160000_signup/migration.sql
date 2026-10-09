ALTER TABLE "AuthToken" ADD COLUMN "locale" TEXT,
ADD COLUMN "passwordHash" TEXT;

ALTER TABLE "Workspace" ADD COLUMN "termsAcceptedAt" TIMESTAMP(3),
ADD COLUMN "termsVersion" TEXT,
ADD COLUMN "dpaAcceptedAt" TIMESTAMP(3),
ADD COLUMN "dpaVersion" TEXT;
