/**
 * Partner lead pull. Not implemented.
 *
 * Property Finder does not offer a public self-serve lead API for every agency.
 * Access, where it exists, is an approved Property Finder Developer Network
 * integration. Email ingestion is the path that works without that approval.
 * See docs/integrations/property-finder.md.
 */
export interface PropertyFinderLead {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  listingRef: string | null;
  receivedAt: string;
}

export interface PropertyFinderLeads {
  listSince(since: Date): Promise<PropertyFinderLead[]>;
}

export function propertyFinderLeads(): PropertyFinderLeads {
  return {
    listSince() {
      return Promise.reject(new Error("Property Finder lead API is not connected. Portal email ingestion is the supported path."));
    },
  };
}
