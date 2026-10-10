ALTER TABLE "Workspace" ADD COLUMN "deletedAt" TIMESTAMP(3);

CREATE TABLE "AdminNote" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "authorEmail" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminNote_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AdminNote_workspaceId_createdAt_idx" ON "AdminNote"("workspaceId", "createdAt");

CREATE TABLE "WorkspaceTag" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkspaceTag_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WorkspaceTag_workspaceId_tag_key" ON "WorkspaceTag"("workspaceId", "tag");
