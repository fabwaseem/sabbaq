CREATE TABLE "PiiAccessLog" (
    "id" TEXT NOT NULL,
    "actorEmail" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PiiAccessLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PiiAccessLog_conversationId_createdAt_idx" ON "PiiAccessLog"("conversationId", "createdAt");
