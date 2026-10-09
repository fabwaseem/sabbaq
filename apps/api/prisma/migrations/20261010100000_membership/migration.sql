ALTER TABLE "User" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3),
ADD COLUMN "googleSub" TEXT,
ADD COLUMN "lastWorkspaceId" TEXT;

CREATE UNIQUE INDEX "User_googleSub_key" ON "User"("googleSub");

CREATE TABLE "Membership" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Membership_userId_workspaceId_key" ON "Membership"("userId", "workspaceId");

CREATE INDEX "Membership_workspaceId_idx" ON "Membership"("workspaceId");

ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Membership" ADD CONSTRAINT "Membership_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Roles outside owner/manager become manager. Their ids go to the migration log.
DO $$
DECLARE
    odd RECORD;
BEGIN
    FOR odd IN
        SELECT "id", "role" FROM "User"
        WHERE "workspaceId" IS NOT NULL AND "role" NOT IN ('owner', 'manager')
    LOOP
        RAISE NOTICE 'membership backfill: user % had role %, stored as manager', odd."id", odd."role";
    END LOOP;
END $$;

INSERT INTO "Membership" ("id", "userId", "workspaceId", "role", "createdAt")
SELECT
    'mb_' || md5(u."id" || ':' || u."workspaceId"),
    u."id",
    u."workspaceId",
    CASE WHEN u."role" IN ('owner', 'manager') THEN u."role" ELSE 'manager' END,
    u."createdAt"
FROM "User" u
WHERE u."workspaceId" IS NOT NULL
ON CONFLICT ("userId", "workspaceId") DO NOTHING;

-- Every existing login was invited by the operator. Do not lock them out.
UPDATE "User" SET "emailVerifiedAt" = "createdAt" WHERE "emailVerifiedAt" IS NULL;

UPDATE "User" SET "lastWorkspaceId" = "workspaceId" WHERE "workspaceId" IS NOT NULL AND "lastWorkspaceId" IS NULL;
