CREATE TABLE "SalesTask" (
    "id" TEXT NOT NULL,
    "demoRequestId" TEXT,
    "workspaceId" TEXT,
    "dueOn" TIMESTAMP(3) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "doneAt" TIMESTAMP(3),
    "authorEmail" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesTask_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SalesTask_doneAt_dueOn_idx" ON "SalesTask"("doneAt", "dueOn");
