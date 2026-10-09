-- Additive. A rejected template keeps its own error, and a conversation
-- with no stored inbound time uses the latest lead message.

ALTER TABLE "WhatsAppTemplate" ADD COLUMN "error" TEXT;

UPDATE "Conversation" AS c
SET "lastInboundAt" = inbound.latest
FROM (
  SELECT "conversationId", MAX("createdAt") AS latest
  FROM "Message"
  WHERE audience = 'lead' AND direction = 'in'
  GROUP BY "conversationId"
) AS inbound
WHERE c.id = inbound."conversationId"
  AND c."lastInboundAt" IS NULL;
