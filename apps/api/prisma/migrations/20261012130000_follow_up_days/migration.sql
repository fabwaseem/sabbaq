-- Day 1, 3 and 7 follow-ups. Existing workspaces stay on; the scheduler is product mode only.
ALTER TABLE "Workspace" ADD COLUMN "followUpsEnabled" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "Conversation" ADD COLUMN "followUp1At" TIMESTAMP(3);
ALTER TABLE "Conversation" ADD COLUMN "followUp3At" TIMESTAMP(3);
ALTER TABLE "Conversation" ADD COLUMN "followUp7At" TIMESTAMP(3);
ALTER TABLE "Conversation" ADD COLUMN "followUpsStopped" BOOLEAN NOT NULL DEFAULT false;
