-- Additive weekly-report inputs. Existing rows stay null.

ALTER TABLE "Workspace" ADD COLUMN "closedDates" JSONB;

ALTER TABLE "Conversation" ADD COLUMN "qualifiedAt" TIMESTAMP(3);
ALTER TABLE "Conversation" ADD COLUMN "viewingRequestedAt" TIMESTAMP(3);
ALTER TABLE "Conversation" ADD COLUMN "viewingConfirmedAt" TIMESTAMP(3);
