-- Manager token and cap notices live on an internal thread, not a lead.
ALTER TABLE "Conversation" ADD COLUMN "systemThread" BOOLEAN NOT NULL DEFAULT false;
