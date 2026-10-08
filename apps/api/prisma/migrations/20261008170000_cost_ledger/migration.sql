-- Actual WhatsApp charges arrive from status webhooks. Earlier send-time rows stay, marked estimated.

ALTER TABLE "CostEvent" ADD COLUMN "category" TEXT;
ALTER TABLE "CostEvent" ADD COLUMN "billable" BOOLEAN;
ALTER TABLE "CostEvent" ADD COLUMN "estimated" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CostEvent" ADD COLUMN "waMessageId" TEXT;
ALTER TABLE "CostEvent" ADD COLUMN "phoneNumberId" TEXT;

UPDATE "CostEvent"
SET "estimated" = true
WHERE "kind" = 'whatsapp' AND "detail" LIKE 'service message to %';

CREATE UNIQUE INDEX "CostEvent_waMessageId_key" ON "CostEvent"("waMessageId");
