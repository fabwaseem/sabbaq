ALTER TABLE "CostEvent" ALTER COLUMN "conversationId" DROP NOT NULL;

ALTER TABLE "KnowledgeSource" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "nextAttemptAt" TIMESTAMP(3);

CREATE INDEX "KnowledgeSource_status_nextAttemptAt_idx" ON "KnowledgeSource"("status", "nextAttemptAt");
