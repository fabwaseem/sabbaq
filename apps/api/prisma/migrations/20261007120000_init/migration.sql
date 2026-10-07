-- CreateTable
CREATE TABLE "Settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "brokerageName" TEXT NOT NULL,
    "slaMinutes" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "shadowMode" BOOLEAN NOT NULL DEFAULT false,
    "managerName" TEXT NOT NULL,
    "managerPhone" TEXT NOT NULL,
    "rrCursor" INTEGER NOT NULL DEFAULT 0,
    "beforeMedianMinutes" DOUBLE PRECISION NOT NULL DEFAULT 78,
    "beforeUnansweredPct" DOUBLE PRECISION NOT NULL DEFAULT 19,
    "beforeSlowPct" DOUBLE PRECISION NOT NULL DEFAULT 30,
    "beforeLeadsPerMonth" INTEGER NOT NULL DEFAULT 600,
    "beforeCostPerLeadAed" DOUBLE PRECISION NOT NULL DEFAULT 60,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Agent" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "languages" TEXT[],
    "areas" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Agent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Listing" (
    "id" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "community" TEXT NOT NULL,
    "building" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "bedrooms" INTEGER NOT NULL,
    "bathrooms" INTEGER NOT NULL,
    "sizeSqft" INTEGER NOT NULL,
    "priceAed" INTEGER NOT NULL,
    "furnishing" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Listing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL,
    "leadPhone" TEXT NOT NULL,
    "leadName" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'simulator',
    "state" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "language" TEXT NOT NULL DEFAULT 'en',
    "assignedAgentId" TEXT,
    "firstInboundAt" TIMESTAMP(3),
    "firstReplyAt" TIMESTAMP(3),
    "handedOffAt" TIMESTAMP(3),
    "agentAckAt" TIMESTAMP(3),
    "slaAlertedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "interactive" JSONB,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "waMessageId" TEXT,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CostEvent" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "model" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "audioSeconds" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "usd" DOUBLE PRECISION NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CostEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Listing_ref_key" ON "Listing"("ref");

-- CreateIndex
CREATE UNIQUE INDEX "Conversation_leadPhone_key" ON "Conversation"("leadPhone");

-- CreateIndex
CREATE UNIQUE INDEX "Message_waMessageId_key" ON "Message"("waMessageId");

-- CreateIndex
CREATE INDEX "Message_conversationId_createdAt_idx" ON "Message"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "Message_audience_phone_idx" ON "Message"("audience", "phone");

-- CreateIndex
CREATE INDEX "CostEvent_conversationId_idx" ON "CostEvent"("conversationId");

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_assignedAgentId_fkey" FOREIGN KEY ("assignedAgentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CostEvent" ADD CONSTRAINT "CostEvent_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
