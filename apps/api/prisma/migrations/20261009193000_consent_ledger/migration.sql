-- Consent ledger and AI disclosure copy. Additive only: one new table and two nullable columns.
-- ConsentEvent rows are insert-only. Nothing here updates or deletes existing data.

ALTER TABLE "Workspace" ADD COLUMN "disclosureEn" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "disclosureAr" TEXT;

CREATE TABLE "ConsentEvent" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "conversationId" TEXT,
    "phone" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "language" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsentEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ConsentEvent_workspaceId_createdAt_idx" ON "ConsentEvent"("workspaceId", "createdAt");
CREATE INDEX "ConsentEvent_workspaceId_phone_idx" ON "ConsentEvent"("workspaceId", "phone");
