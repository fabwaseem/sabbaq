CREATE TABLE "BillingTransaction" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "amountUsd" DOUBLE PRECISION,
    "paddleSubscriptionId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "rawEventId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingTransaction_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BillingTransaction_workspaceId_occurredAt_idx" ON "BillingTransaction"("workspaceId", "occurredAt");
CREATE INDEX "BillingTransaction_kind_occurredAt_idx" ON "BillingTransaction"("kind", "occurredAt");
