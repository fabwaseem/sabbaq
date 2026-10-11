export const CRM_EVENTS = ["lead.created", "lead.updated", "lead.handoff", "viewing.booked", "webhook.test"] as const;

export type CrmEvent = (typeof CRM_EVENTS)[number];

export interface CrmLeadSnap {
  status: string;
  handedOff: boolean;
  viewingBooked: boolean;
  name: string | null;
  agent: string | null;
  language: string | null;
}

/** Lead fields a CRM may store. No secrets. */
export interface CrmLeadData {
  conversationId: string;
  phone: string;
  name: string | null;
  channel: string | null;
  source: string | null;
  status: string;
  language: string | null;
  agent: string | null;
  handedOff: boolean;
  viewingBooked: boolean;
  viewingTime: string | null;
}

export interface CrmPayload {
  id: string;
  event: CrmEvent;
  createdAt: string;
  workspaceId: string;
  data: CrmLeadData | { ok: true };
}

/**
 * Which CRM events a turn should emit.
 * A new lead emits lead.created and not lead.updated.
 * A handoff or a booked viewing emits its own event. lead.updated is the other changes.
 */
export function crmEvents(input: { created: boolean; before: CrmLeadSnap; after: CrmLeadSnap }): CrmEvent[] {
  const events: CrmEvent[] = [];
  if (input.created) events.push("lead.created");
  const handoff = input.after.handedOff && !input.before.handedOff;
  const viewing = input.after.viewingBooked && !input.before.viewingBooked;
  if (handoff) events.push("lead.handoff");
  if (viewing) events.push("viewing.booked");
  const nameSame = input.before.name === input.after.name;
  const agentSame = input.before.agent === input.after.agent;
  const languageSame = input.before.language === input.after.language;
  const statusExplained =
    input.before.status === input.after.status ||
    (viewing && input.after.status === "viewing_booked") ||
    (handoff && (input.after.status === "handed_off" || input.after.status === "qualified"));
  const changed =
    !statusExplained ||
    !nameSame ||
    !agentSame ||
    !languageSame ||
    input.before.handedOff !== input.after.handedOff ||
    input.before.viewingBooked !== input.after.viewingBooked;
  const onlySpecific = (handoff || viewing) && nameSame && agentSame && languageSame && statusExplained;
  if (!input.created && changed && !onlySpecific) events.push("lead.updated");
  return events;
}

/** Stable JSON. The HMAC is over this exact string. */
export function crmPayload(payload: CrmPayload): string {
  return JSON.stringify({
    id: payload.id,
    event: payload.event,
    createdAt: payload.createdAt,
    workspaceId: payload.workspaceId,
    data: payload.data,
  });
}
