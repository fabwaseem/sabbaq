-- Null complaint keywords means the built-in English and Arabic list.
-- Null VIP budget means budget escalation is off.
ALTER TABLE "Workspace" ADD COLUMN "complaintKeywords" JSONB;
ALTER TABLE "Workspace" ADD COLUMN "vipBudgetAed" INTEGER;
