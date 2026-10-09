ALTER TABLE "WebhookEvent" ADD COLUMN "lane" TEXT NOT NULL DEFAULT '';

CREATE INDEX "WebhookEvent_lane_status_receivedAt_idx" ON "WebhookEvent"("lane", "status", "receivedAt");
