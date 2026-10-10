CREATE TABLE "AdminSavedView" (
    "id" TEXT NOT NULL,
    "adminUserId" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "query" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminSavedView_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AdminSavedView_adminUserId_resource_idx" ON "AdminSavedView"("adminUserId", "resource");

ALTER TABLE "AdminSavedView" ADD CONSTRAINT "AdminSavedView_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
