-- Keep the demo default for databases that already applied the workspace migration.
-- Drop these defaults in a later migration, after every running app writes workspaceId itself.

ALTER TABLE "Agent" ALTER COLUMN "workspaceId" SET DEFAULT 'demo';
ALTER TABLE "Listing" ALTER COLUMN "workspaceId" SET DEFAULT 'demo';
ALTER TABLE "Conversation" ALTER COLUMN "workspaceId" SET DEFAULT 'demo';
ALTER TABLE "CostEvent" ALTER COLUMN "workspaceId" SET DEFAULT 'demo';
ALTER TABLE "WhatsAppConnection" ALTER COLUMN "workspaceId" SET DEFAULT 'demo';
