-- Portal lead email. New columns and one new table. No changes to existing columns.

ALTER TABLE "Workspace" ADD COLUMN "portalEmailEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Workspace" ADD COLUMN "inboundEmailToken" TEXT;

CREATE UNIQUE INDEX "Workspace_inboundEmailToken_key" ON "Workspace"("inboundEmailToken");

ALTER TABLE "Conversation" ADD COLUMN "source" TEXT;
ALTER TABLE "Conversation" ADD COLUMN "sourceReceivedAt" TIMESTAMP(3);
ALTER TABLE "Conversation" ADD COLUMN "listingRef" TEXT;
ALTER TABLE "Conversation" ADD COLUMN "listingLabel" TEXT;

CREATE TABLE "InboundEmail" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'inbound',
    "messageId" TEXT NOT NULL,
    "toAddress" TEXT NOT NULL DEFAULT '',
    "fromAddress" TEXT NOT NULL DEFAULT '',
    "subject" TEXT NOT NULL DEFAULT '',
    "textBody" TEXT NOT NULL DEFAULT '',
    "parseStatus" TEXT NOT NULL DEFAULT 'pending',
    "portal" TEXT,
    "parsed" JSONB,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "conversationId" TEXT,
    "rawBytes" INTEGER NOT NULL DEFAULT 0,
    "strippedAttachments" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "InboundEmail_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InboundEmail_messageId_key" ON "InboundEmail"("messageId");
CREATE INDEX "InboundEmail_status_nextAttemptAt_idx" ON "InboundEmail"("status", "nextAttemptAt");
CREATE INDEX "InboundEmail_workspaceId_receivedAt_idx" ON "InboundEmail"("workspaceId", "receivedAt");
CREATE INDEX "InboundEmail_workspaceId_parseStatus_idx" ON "InboundEmail"("workspaceId", "parseStatus");

ALTER TABLE "InboundEmail" ADD CONSTRAINT "InboundEmail_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
