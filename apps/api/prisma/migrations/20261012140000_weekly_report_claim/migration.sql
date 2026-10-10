-- One automatic weekly report per workspace and ISO week. Manual sends use a person as the actor.
CREATE UNIQUE INDEX "ReportSend_scheduler_workspace_week"
  ON "ReportSend" ("workspaceId", "week")
  WHERE "actorEmail" = 'scheduler';
