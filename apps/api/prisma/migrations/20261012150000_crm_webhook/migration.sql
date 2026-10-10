-- Per-workspace CRM webhook. Null URL means the desk does not POST.
ALTER TABLE "Workspace" ADD COLUMN "crmWebhookUrl" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "crmWebhookSecretEnc" TEXT;

CREATE TABLE "CrmDelivery" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastStatus" INTEGER,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),

    CONSTRAINT "CrmDelivery_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CrmDelivery_workspaceId_createdAt_idx" ON "CrmDelivery"("workspaceId", "createdAt");
CREATE INDEX "CrmDelivery_status_createdAt_idx" ON "CrmDelivery"("status", "createdAt");

ALTER TABLE "CrmDelivery" ADD CONSTRAINT "CrmDelivery_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
