import type { ListingCsvRow } from "@sabbaq/core";

/** Prisma columns for a parsed row. An absent permit field is left out so an update keeps the stored value. */
export function listingData(row: ListingCsvRow, workspaceId: string) {
  const { permitExpiresOn, ...rest } = row;
  return {
    ...rest,
    workspaceId,
    ...(permitExpiresOn === undefined ? {} : { permitExpiresOn: permitExpiresOn ? new Date(`${permitExpiresOn}T00:00:00.000Z`) : null }),
  };
}
