-- Per-workspace lead export. Null URL means the desk does not POST.
ALTER TABLE "Workspace" ADD COLUMN "leadExportUrl" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "leadExportSecretEnc" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "leadExportStatus" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "leadExportError" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "leadExportAt" TIMESTAMP(3);
