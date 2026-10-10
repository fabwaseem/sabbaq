CREATE TABLE "EvalRun" (
    "id" TEXT NOT NULL,
    "suite" TEXT NOT NULL,
    "gitSha" TEXT,
    "passed" INTEGER NOT NULL,
    "failed" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvalRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EvalRun_suite_createdAt_idx" ON "EvalRun"("suite", "createdAt");

CREATE TABLE "ReplyFlag" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "rating" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "authorEmail" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReplyFlag_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReplyFlag_messageId_authorEmail_key" ON "ReplyFlag"("messageId", "authorEmail");
CREATE INDEX "ReplyFlag_rating_createdAt_idx" ON "ReplyFlag"("rating", "createdAt");
