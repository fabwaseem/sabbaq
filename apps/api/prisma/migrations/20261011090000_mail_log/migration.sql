-- AlterTable
ALTER TABLE "Workspace" ADD COLUMN "mailLocale" TEXT NOT NULL DEFAULT 'en';

-- CreateTable
CREATE TABLE "MailLog" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MailLog_workspaceId_kind_key" ON "MailLog"("workspaceId", "kind");

-- AddForeignKey
ALTER TABLE "MailLog" ADD CONSTRAINT "MailLog_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
