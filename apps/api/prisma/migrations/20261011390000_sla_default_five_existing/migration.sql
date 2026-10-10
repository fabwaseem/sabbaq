-- Workspaces and settings still stored at the previous 10 minute default move to 5.
-- Any other stored value was chosen and stays.

UPDATE "Settings" SET "slaMinutes" = 5 WHERE "slaMinutes" = 10;
UPDATE "Workspace" SET "slaMinutes" = 5 WHERE "slaMinutes" = 10;
