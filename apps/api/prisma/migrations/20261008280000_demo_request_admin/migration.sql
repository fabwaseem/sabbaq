-- Existing rows stay status "new". updatedAt defaults to the migration time.
ALTER TABLE "DemoRequest" ADD COLUMN "notes" TEXT;
ALTER TABLE "DemoRequest" ADD COLUMN "statusUpdatedAt" TIMESTAMP(3);
ALTER TABLE "DemoRequest" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "DemoRequest" ADD COLUMN "updatedBy" TEXT;

-- CreateIndex
CREATE INDEX "DemoRequest_status_createdAt_idx" ON "DemoRequest"("status", "createdAt");
