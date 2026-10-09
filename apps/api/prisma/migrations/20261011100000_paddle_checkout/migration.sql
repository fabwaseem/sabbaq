-- Binds a Paddle transaction to the workspace that opened checkout. Webhooks do not trust client custom_data.

CREATE TABLE "PaddleCheckout" (
    "transactionId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaddleCheckout_pkey" PRIMARY KEY ("transactionId")
);

CREATE INDEX "PaddleCheckout_workspaceId_idx" ON "PaddleCheckout"("workspaceId");

ALTER TABLE "PaddleCheckout" ADD CONSTRAINT "PaddleCheckout_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
