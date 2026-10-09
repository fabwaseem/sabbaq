-- Plan and trial state on the workspace. Nullable so rows from before billing keep working.
ALTER TABLE "Workspace" ADD COLUMN "shadowForced" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Workspace" ADD COLUMN "plan" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "billingStatus" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "paidUntil" TIMESTAMP(3);
ALTER TABLE "Workspace" ADD COLUMN "trialEndsAt" TIMESTAMP(3);

-- The daily job looks for trials that have ended.
CREATE INDEX "Workspace_billingStatus_trialEndsAt_idx" ON "Workspace"("billingStatus", "trialEndsAt");
