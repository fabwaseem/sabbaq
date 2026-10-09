-- Per-session logout. Additive only: a new table, no changes to existing tables.
-- A copied cookie can be revoked without bumping sessionVersion, so other devices stay signed in.
-- Cookies signed before this change have no sid and stay valid until they expire.

CREATE TABLE "RevokedSession" (
    "sid" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevokedSession_pkey" PRIMARY KEY ("sid")
);

CREATE INDEX "RevokedSession_expiresAt_idx" ON "RevokedSession"("expiresAt");
