-- New workspaces no longer inherit the unsourced lead-leak figures
-- (78 min, 19% unanswered, 30% slow, 600 leads/month, AED 60).
-- Existing rows keep the values already stored. No columns are dropped.

ALTER TABLE "Workspace" ALTER COLUMN "beforeMedianMinutes" DROP NOT NULL;
ALTER TABLE "Workspace" ALTER COLUMN "beforeMedianMinutes" DROP DEFAULT;
ALTER TABLE "Workspace" ALTER COLUMN "beforeUnansweredPct" DROP NOT NULL;
ALTER TABLE "Workspace" ALTER COLUMN "beforeUnansweredPct" DROP DEFAULT;
ALTER TABLE "Workspace" ALTER COLUMN "beforeSlowPct" DROP NOT NULL;
ALTER TABLE "Workspace" ALTER COLUMN "beforeSlowPct" DROP DEFAULT;
ALTER TABLE "Workspace" ALTER COLUMN "beforeLeadsPerMonth" DROP NOT NULL;
ALTER TABLE "Workspace" ALTER COLUMN "beforeLeadsPerMonth" DROP DEFAULT;
ALTER TABLE "Workspace" ALTER COLUMN "beforeCostPerLeadAed" DROP NOT NULL;
ALTER TABLE "Workspace" ALTER COLUMN "beforeCostPerLeadAed" DROP DEFAULT;
