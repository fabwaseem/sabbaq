-- Conversations marked as tests stay out of the response-time report. Existing rows are real.

ALTER TABLE "Conversation" ADD COLUMN "isTest" BOOLEAN NOT NULL DEFAULT false;
