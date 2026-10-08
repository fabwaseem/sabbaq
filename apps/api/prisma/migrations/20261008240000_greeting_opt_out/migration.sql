-- Null greeting keeps the default introduction. Null opt-out text keeps the default confirmation.
ALTER TABLE "Workspace" ADD COLUMN "greetingEn" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "greetingAr" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "optOutEn" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "optOutAr" TEXT;
