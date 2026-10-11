-- A failed later recipient must not release the people who already got this week's mail.
ALTER TABLE "ReportSend" ADD COLUMN "recipient" TEXT NOT NULL DEFAULT '';

DROP INDEX IF EXISTS "ReportSend_scheduler_workspace_week";

CREATE UNIQUE INDEX "ReportSend_scheduler_workspace_week_recipient"
  ON "ReportSend" ("workspaceId", "week", "recipient")
  WHERE "actorEmail" = 'scheduler';

-- Empty recipient list: mail the owner from the first full week after go-live, unless this is off.
ALTER TABLE "Workspace" ADD COLUMN "reportOwnerFallback" BOOLEAN NOT NULL DEFAULT true;
