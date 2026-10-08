-- Additive agent roster fields. Existing agents stay active with no cap and no private hours.

ALTER TABLE "Agent" ADD COLUMN "isFallback" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Agent" ADD COLUMN "maxOpenLeads" INTEGER;
ALTER TABLE "Agent" ADD COLUMN "workingHours" JSONB;

ALTER TABLE "Listing" ADD COLUMN "agentId" TEXT;
