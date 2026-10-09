-- More than one WhatsApp number per workspace. Additive first, then the two unique indexes go.
ALTER TABLE "WhatsAppConnection" ADD COLUMN "label" VARCHAR(40);
ALTER TABLE "WhatsAppConnection" ADD COLUMN "isPrimary" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Conversation" ADD COLUMN "phoneNumberId" TEXT;

-- Today every workspace has at most one row, so that row is the primary.
UPDATE "WhatsAppConnection" SET "isPrimary" = true;

DROP INDEX "WhatsAppConnection_workspaceId_key";
DROP INDEX "WhatsAppConnection_wabaId_key";
CREATE INDEX "WhatsAppConnection_workspaceId_idx" ON "WhatsAppConnection"("workspaceId");
CREATE INDEX "WhatsAppConnection_wabaId_idx" ON "WhatsAppConnection"("wabaId");

-- Prisma's @@unique cannot carry a filter, so these two live only here.
CREATE UNIQUE INDEX "WhatsAppConnection_workspaceId_label_key" ON "WhatsAppConnection"("workspaceId", "label") WHERE "label" IS NOT NULL;
CREATE UNIQUE INDEX "WhatsAppConnection_workspaceId_primary_key" ON "WhatsAppConnection"("workspaceId") WHERE "isPrimary";
