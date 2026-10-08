-- Optional RERA BRN on an agent. Existing rows stay null.
ALTER TABLE "Agent" ADD COLUMN "brn" TEXT;
