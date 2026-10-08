-- Daily token-health claim so a second API instance does not check the same connection again.
ALTER TABLE "WhatsAppConnection" ADD COLUMN "tokenHealthDay" TEXT;
