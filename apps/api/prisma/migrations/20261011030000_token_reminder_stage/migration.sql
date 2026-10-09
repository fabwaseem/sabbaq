-- Last token-expiry email threshold sent per number, so the daily job never repeats one.
ALTER TABLE "WhatsAppConnection" ADD COLUMN "tokenReminderStage" INTEGER;
