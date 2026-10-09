-- Paddle ids and the founding price lock. Card data and raw webhook bodies are never stored here.
ALTER TABLE "Workspace" ADD COLUMN "paddleCustomerId" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "paddleSubscriptionId" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "paddlePriceId" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "founding" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Workspace" ADD COLUMN "priceLockedUntil" TIMESTAMP(3);

CREATE INDEX "Workspace_paddleCustomerId_idx" ON "Workspace"("paddleCustomerId");
CREATE UNIQUE INDEX "Workspace_paddleSubscriptionId_key" ON "Workspace"("paddleSubscriptionId");
