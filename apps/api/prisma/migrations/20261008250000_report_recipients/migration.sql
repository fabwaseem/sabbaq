-- Who should receive the weekly CSV. The desk stores this and does not send it.
ALTER TABLE "Workspace" ADD COLUMN "reportRecipients" JSONB;
