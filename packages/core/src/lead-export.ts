export type LeadExportEvent = "qualified" | "viewing_confirmed";

export interface LeadExportSnapshot {
  status: string;
  viewingConfirmed: boolean;
}

/** First time a lead is handed off, and again when a viewing is confirmed. */
export function leadExportEvent(before: LeadExportSnapshot, after: LeadExportSnapshot): LeadExportEvent | null {
  if (after.viewingConfirmed && !before.viewingConfirmed) return "viewing_confirmed";
  const handed = after.status === "handed_off" || after.status === "qualified";
  const already = before.status === "handed_off" || before.status === "qualified" || before.status === "viewing_booked";
  if (handed && !already) return "qualified";
  return null;
}

export interface LeadExportPayload {
  event: LeadExportEvent;
  eventId: string;
  sentAt: string;
  phone: string;
  name: string | null;
  language: string;
  intent: string | null;
  area: string | null;
  bedrooms: number | null;
  budgetMinAed: number | null;
  budgetMaxAed: number | null;
  timeline: string | null;
  financing: string | null;
  purpose: string | null;
  agent: string | null;
  status: string;
  viewingTime: string | null;
  listingRefs: string[];
  conversationLink: string;
  createdAt: string;
  updatedAt: string;
}
