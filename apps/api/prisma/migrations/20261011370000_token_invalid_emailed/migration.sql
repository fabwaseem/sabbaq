-- One owner email per invalid-token incident. Cleared in application code when the token is valid again.

ALTER TABLE "WhatsAppConnection" ADD COLUMN "tokenInvalidEmailedAt" TIMESTAMP(3);
