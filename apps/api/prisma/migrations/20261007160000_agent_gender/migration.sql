ALTER TABLE "Agent" ADD COLUMN "gender" TEXT;

UPDATE "Agent" SET "gender" = 'female' WHERE "name" IN ('Layla Hassan', 'Sara Quinn') AND "gender" IS NULL;
UPDATE "Agent" SET "gender" = 'male' WHERE "name" = 'Omar Farid' AND "gender" IS NULL;
