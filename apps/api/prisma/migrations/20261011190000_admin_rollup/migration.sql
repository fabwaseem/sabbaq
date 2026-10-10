CREATE INDEX "Conversation_workspaceId_firstInboundAt_idx" ON "Conversation"("workspaceId", "firstInboundAt");
CREATE INDEX "Message_createdAt_idx" ON "Message"("createdAt");
CREATE INDEX "CostEvent_workspaceId_createdAt_idx" ON "CostEvent"("workspaceId", "createdAt");

CREATE TABLE "PlatformDay" (
    "day" DATE NOT NULL,
    "mrrUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "arrUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "trialsStarted" INTEGER NOT NULL DEFAULT 0,
    "activeWorkspaces" INTEGER NOT NULL DEFAULT 0,
    "signups" INTEGER NOT NULL DEFAULT 0,
    "workspacesCreated" INTEGER NOT NULL DEFAULT 0,
    "leads" INTEGER NOT NULL DEFAULT 0,
    "messagesIn" INTEGER NOT NULL DEFAULT 0,
    "messagesOut" INTEGER NOT NULL DEFAULT 0,
    "medianFirstReplyMs" INTEGER,
    "slaMisses" INTEGER NOT NULL DEFAULT 0,
    "aiCostUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "failedSends" INTEGER NOT NULL DEFAULT 0,
    "errorCount" INTEGER NOT NULL DEFAULT 0,
    "trialsConverted" INTEGER NOT NULL DEFAULT 0,
    "churned" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "PlatformDay_pkey" PRIMARY KEY ("day")
);

CREATE TABLE "WorkspaceDay" (
    "day" DATE NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "leads" INTEGER NOT NULL DEFAULT 0,
    "conversations" INTEGER NOT NULL DEFAULT 0,
    "messagesIn" INTEGER NOT NULL DEFAULT 0,
    "messagesOut" INTEGER NOT NULL DEFAULT 0,
    "medianFirstReplyMs" INTEGER,
    "slaMisses" INTEGER NOT NULL DEFAULT 0,
    "aiCostUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "failedSends" INTEGER NOT NULL DEFAULT 0,
    "leaked" INTEGER NOT NULL DEFAULT 0,
    "revenueUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    CONSTRAINT "WorkspaceDay_pkey" PRIMARY KEY ("day","workspaceId")
);

CREATE INDEX "WorkspaceDay_workspaceId_day_idx" ON "WorkspaceDay"("workspaceId", "day");
