ALTER TABLE "Listing" ADD COLUMN "permitNumber" TEXT,
ADD COLUMN "permitExpiresOn" DATE;

ALTER TABLE "Workspace" ADD COLUMN "listingFeedUrl" TEXT,
ADD COLUMN "listingFeedStatus" TEXT,
ADD COLUMN "listingFeedError" TEXT,
ADD COLUMN "listingFeedCheckedAt" TIMESTAMP(3);
