-- One reminder claim per confirmed viewing time. Null until that send is claimed.

ALTER TABLE "Conversation" ADD COLUMN "viewingReminderFor" TEXT;
