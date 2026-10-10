CREATE TABLE "AdminCredit" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "amountUsd" DOUBLE PRECISION NOT NULL,
    "reason" TEXT NOT NULL,
    "actorEmail" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminCredit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AdminCredit_workspaceId_createdAt_idx" ON "AdminCredit"("workspaceId", "createdAt");
