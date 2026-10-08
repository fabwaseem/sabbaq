-- CreateTable
CREATE TABLE "DemoRequest" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "name" TEXT NOT NULL,
    "brokerage" TEXT NOT NULL,
    "whatsapp" TEXT NOT NULL,
    "agents" TEXT NOT NULL,
    "leadVolume" TEXT,
    "locale" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'site',
    "pagePath" TEXT,
    "utm" JSONB,
    "ipHash" TEXT,
    "userAgent" TEXT,
    "status" TEXT NOT NULL DEFAULT 'new',

    CONSTRAINT "DemoRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DemoRequest_createdAt_idx" ON "DemoRequest"("createdAt");

-- CreateIndex
CREATE INDEX "DemoRequest_whatsapp_createdAt_idx" ON "DemoRequest"("whatsapp", "createdAt");

-- CreateIndex
CREATE INDEX "DemoRequest_ipHash_createdAt_idx" ON "DemoRequest"("ipHash", "createdAt");
