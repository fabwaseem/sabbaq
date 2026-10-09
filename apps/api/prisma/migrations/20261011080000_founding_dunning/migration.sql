-- AlterTable
ALTER TABLE "Workspace" ADD COLUMN "pastDueSince" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "FoundingSpot" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FoundingSpot_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FoundingSpot_number_check" CHECK ("number" BETWEEN 1 AND 10)
);

-- CreateIndex
CREATE UNIQUE INDEX "FoundingSpot_workspaceId_key" ON "FoundingSpot"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "FoundingSpot_number_key" ON "FoundingSpot"("number");

-- AddForeignKey
ALTER TABLE "FoundingSpot" ADD CONSTRAINT "FoundingSpot_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;