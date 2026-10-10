CREATE TABLE "SchedulerHeartbeat" (
    "id" TEXT NOT NULL,
    "beatAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchedulerHeartbeat_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BackupAttestation" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ranAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "authorEmail" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BackupAttestation_pkey" PRIMARY KEY ("id")
);
