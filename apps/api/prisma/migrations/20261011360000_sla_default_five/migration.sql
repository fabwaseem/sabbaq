-- New rows pick up a 5 minute SLA. Existing Settings and Workspace values stay as stored.

ALTER TABLE "Settings" ALTER COLUMN "slaMinutes" SET DEFAULT 5;
ALTER TABLE "Workspace" ALTER COLUMN "slaMinutes" SET DEFAULT 5;
