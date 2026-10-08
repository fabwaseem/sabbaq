-- Additive workspace tenancy. Existing rows are copied into the seed workspace `demo`.
-- Settings is left in place so a rollback can keep reading the demo brokerage.

CREATE TABLE "Workspace" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "brandName" TEXT NOT NULL,
    "languages" TEXT[] DEFAULT ARRAY['en', 'ar']::TEXT[],
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Dubai',
    "businessHours" JSONB NOT NULL,
    "slotRules" JSONB NOT NULL,
    "slaMinutes" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "shadowMode" BOOLEAN NOT NULL DEFAULT false,
    "managerName" TEXT NOT NULL,
    "managerPhone" TEXT NOT NULL,
    "approverName" TEXT,
    "approverPhone" TEXT,
    "liveSince" TIMESTAMP(3),
    "llmMonthlyCapUsd" DOUBLE PRECISION,
    "llmCapNotifiedAt" TIMESTAMP(3),
    "rrCursor" INTEGER NOT NULL DEFAULT 0,
    "beforeMedianMinutes" DOUBLE PRECISION NOT NULL DEFAULT 78,
    "beforeUnansweredPct" DOUBLE PRECISION NOT NULL DEFAULT 19,
    "beforeSlowPct" DOUBLE PRECISION NOT NULL DEFAULT 30,
    "beforeLeadsPerMonth" INTEGER NOT NULL DEFAULT 600,
    "beforeCostPerLeadAed" DOUBLE PRECISION NOT NULL DEFAULT 60,
    "areas" JSONB NOT NULL,
    "fixedDemoSlots" BOOLEAN NOT NULL DEFAULT false,
    "simulatorEnabled" BOOLEAN NOT NULL DEFAULT false,
    "webhookOverride" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Workspace_slug_key" ON "Workspace"("slug");

CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "superadmin" BOOLEAN NOT NULL DEFAULT false,
    "workspaceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE INDEX "User_workspaceId_idx" ON "User"("workspaceId");

ALTER TABLE "User" ADD CONSTRAINT "User_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "Workspace" (
    "id", "slug", "name", "brandName", "languages", "timezone",
    "businessHours", "slotRules", "slaMinutes", "shadowMode",
    "managerName", "managerPhone", "rrCursor",
    "beforeMedianMinutes", "beforeUnansweredPct", "beforeSlowPct",
    "beforeLeadsPerMonth", "beforeCostPerLeadAed",
    "areas", "fixedDemoSlots", "simulatorEnabled", "webhookOverride",
    "createdAt", "updatedAt"
)
SELECT
    'demo',
    'demo',
    s."brokerageName",
    s."brokerageName",
    ARRAY['en', 'ar']::TEXT[],
    'Asia/Dubai',
    '{"sun":{"open":"09:00","close":"18:00"},"mon":{"open":"09:00","close":"18:00"},"tue":{"open":"09:00","close":"18:00"},"wed":{"open":"09:00","close":"18:00"},"thu":{"open":"09:00","close":"18:00"},"fri":null,"sat":{"open":"10:00","close":"16:00"}}'::jsonb,
    '{"slotMinutes":60,"minNoticeMinutes":60,"maxDaysAhead":14,"maxOffered":3,"fixedDemoSlots":true}'::jsonb,
    s."slaMinutes",
    s."shadowMode",
    s."managerName",
    s."managerPhone",
    s."rrCursor",
    s."beforeMedianMinutes",
    s."beforeUnansweredPct",
    s."beforeSlowPct",
    s."beforeLeadsPerMonth",
    s."beforeCostPerLeadAed",
    '[{"name":"JVC","aliases":["jvc","jumeirah village","قريه جميرا","جميرا فيلدج"]},{"name":"Dubai Marina","nameAr":"دبي مارينا","aliases":["dubai marina","marina","دبي مارينا","مارينا"]},{"name":"Downtown","nameAr":"وسط المدينة","aliases":["downtown","down town","وسط المدينه","داون تاون","برج خليفه"]},{"name":"Business Bay","nameAr":"الخليج التجاري","aliases":["business bay","الخليج التجاري","بزنس باي"]},{"name":"Dubai Hills","nameAr":"دبي هيلز","aliases":["dubai hills","دبي هيلز"]}]'::jsonb,
    true,
    true,
    false,
    CURRENT_TIMESTAMP,
    s."updatedAt"
FROM "Settings" s
WHERE s."id" = 1
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Workspace" (
    "id", "slug", "name", "brandName", "languages", "timezone",
    "businessHours", "slotRules", "slaMinutes", "shadowMode",
    "managerName", "managerPhone", "rrCursor",
    "beforeMedianMinutes", "beforeUnansweredPct", "beforeSlowPct",
    "beforeLeadsPerMonth", "beforeCostPerLeadAed",
    "areas", "fixedDemoSlots", "simulatorEnabled", "webhookOverride",
    "createdAt", "updatedAt"
)
SELECT
    'demo', 'demo', 'Meridian Properties', 'Meridian Properties',
    ARRAY['en', 'ar']::TEXT[], 'Asia/Dubai',
    '{"sun":{"open":"09:00","close":"18:00"},"mon":{"open":"09:00","close":"18:00"},"tue":{"open":"09:00","close":"18:00"},"wed":{"open":"09:00","close":"18:00"},"thu":{"open":"09:00","close":"18:00"},"fri":null,"sat":{"open":"10:00","close":"16:00"}}'::jsonb,
    '{"slotMinutes":60,"minNoticeMinutes":60,"maxDaysAhead":14,"maxOffered":3,"fixedDemoSlots":true}'::jsonb,
    10, false, 'Hana Al Maktoum', '+971500000099', 0,
    78, 19, 30, 600, 60,
    '[{"name":"JVC","aliases":["jvc","jumeirah village","قريه جميرا","جميرا فيلدج"]},{"name":"Dubai Marina","nameAr":"دبي مارينا","aliases":["dubai marina","marina","دبي مارينا","مارينا"]},{"name":"Downtown","nameAr":"وسط المدينة","aliases":["downtown","down town","وسط المدينه","داون تاون","برج خليفه"]},{"name":"Business Bay","nameAr":"الخليج التجاري","aliases":["business bay","الخليج التجاري","بزنس باي"]},{"name":"Dubai Hills","nameAr":"دبي هيلز","aliases":["dubai hills","دبي هيلز"]}]'::jsonb,
    true, true, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "Workspace" WHERE "id" = 'demo');

ALTER TABLE "Agent" ADD COLUMN "workspaceId" TEXT;
UPDATE "Agent" SET "workspaceId" = 'demo' WHERE "workspaceId" IS NULL;
ALTER TABLE "Agent" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "Agent" ALTER COLUMN "workspaceId" SET DEFAULT 'demo';
CREATE INDEX "Agent_workspaceId_idx" ON "Agent"("workspaceId");
ALTER TABLE "Agent" ADD CONSTRAINT "Agent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Listing" ADD COLUMN "workspaceId" TEXT;
UPDATE "Listing" SET "workspaceId" = 'demo' WHERE "workspaceId" IS NULL;
ALTER TABLE "Listing" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "Listing" ALTER COLUMN "workspaceId" SET DEFAULT 'demo';
DROP INDEX "Listing_ref_key";
CREATE UNIQUE INDEX "Listing_workspaceId_ref_key" ON "Listing"("workspaceId", "ref");
CREATE INDEX "Listing_workspaceId_idx" ON "Listing"("workspaceId");
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Conversation" ADD COLUMN "workspaceId" TEXT;
UPDATE "Conversation" SET "workspaceId" = 'demo' WHERE "workspaceId" IS NULL;
ALTER TABLE "Conversation" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "Conversation" ALTER COLUMN "workspaceId" SET DEFAULT 'demo';
DROP INDEX "Conversation_leadPhone_key";
CREATE UNIQUE INDEX "Conversation_workspaceId_leadPhone_key" ON "Conversation"("workspaceId", "leadPhone");
CREATE INDEX "Conversation_workspaceId_idx" ON "Conversation"("workspaceId");
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CostEvent" ADD COLUMN "workspaceId" TEXT;
UPDATE "CostEvent" AS cost
SET "workspaceId" = conversation."workspaceId"
FROM "Conversation" AS conversation
WHERE cost."conversationId" = conversation."id" AND cost."workspaceId" IS NULL;
UPDATE "CostEvent" SET "workspaceId" = 'demo' WHERE "workspaceId" IS NULL;
ALTER TABLE "CostEvent" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "CostEvent" ALTER COLUMN "workspaceId" SET DEFAULT 'demo';
CREATE INDEX "CostEvent_workspaceId_idx" ON "CostEvent"("workspaceId");
ALTER TABLE "CostEvent" ADD CONSTRAINT "CostEvent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WhatsAppConnection" ADD COLUMN "workspaceId" TEXT;
UPDATE "WhatsAppConnection" SET "workspaceId" = 'demo' WHERE "workspaceId" IS NULL;
ALTER TABLE "WhatsAppConnection" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "WhatsAppConnection" ALTER COLUMN "workspaceId" SET DEFAULT 'demo';
ALTER TABLE "WhatsAppConnection" ALTER COLUMN "settingsId" DROP NOT NULL;
ALTER TABLE "WhatsAppConnection" ALTER COLUMN "settingsId" DROP DEFAULT;
CREATE UNIQUE INDEX "WhatsAppConnection_workspaceId_key" ON "WhatsAppConnection"("workspaceId");
ALTER TABLE "WhatsAppConnection" ADD CONSTRAINT "WhatsAppConnection_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
