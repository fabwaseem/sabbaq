-- Token health from debug_token. Existing expiry timestamps stay. A null expiry means Meta reported that the token does not expire.

ALTER TABLE "WhatsAppConnection" ALTER COLUMN "tokenExpiresAt" DROP NOT NULL;
ALTER TABLE "WhatsAppConnection" ADD COLUMN "tokenIsValid" BOOLEAN;
ALTER TABLE "WhatsAppConnection" ADD COLUMN "tokenScopes" TEXT;
ALTER TABLE "WhatsAppConnection" ADD COLUMN "tokenCheckedAt" TIMESTAMP(3);
ALTER TABLE "WhatsAppConnection" ADD COLUMN "tokenInvalid" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "WhatsAppConnection" ADD COLUMN "tokenAlertedAt" TIMESTAMP(3);
ALTER TABLE "WhatsAppConnection" ADD COLUMN "systemUserTokenEnc" TEXT;
ALTER TABLE "WhatsAppConnection" ADD COLUMN "systemUserTokenLast4" TEXT;
