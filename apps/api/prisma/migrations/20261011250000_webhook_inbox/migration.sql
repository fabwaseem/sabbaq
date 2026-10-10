CREATE INDEX "WebhookEvent_provider_status_receivedAt_idx" ON "WebhookEvent"("provider", "status", "receivedAt");

ALTER TABLE "PiiAccessLog" ALTER COLUMN "conversationId" DROP NOT NULL;
ALTER TABLE "PiiAccessLog" ADD COLUMN "targetType" TEXT NOT NULL DEFAULT 'conversation';
ALTER TABLE "PiiAccessLog" ADD COLUMN "targetId" TEXT;

CREATE INDEX "PiiAccessLog_targetType_targetId_idx" ON "PiiAccessLog"("targetType", "targetId");
