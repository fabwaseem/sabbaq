-- Off for the demo and every workspace that already exists. New workspaces opt in at creation.
ALTER TABLE "Workspace" ADD COLUMN "agentHint" BOOLEAN NOT NULL DEFAULT false;
