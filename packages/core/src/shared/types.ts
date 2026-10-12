export const AREAS = [
  "JVC",
  "Dubai Marina",
  "Downtown",
  "Business Bay",
  "Dubai Hills",
] as const;

export type Area = string;

export type Language = "en" | "ar";

export type Intent = "buy" | "rent";

export type Financing = "cash" | "mortgage";

export type Purpose = "live" | "invest";

/** Optional. Unknown agents use Arabic that avoids هو and هي. */
export type AgentGender = "female" | "male";

export type Timeline = "this_month" | "1_3_months" | "3_6_months" | "browsing";

export type LeadStatus =
  | "new"
  | "qualifying"
  | "qualified"
  | "handed_off"
  | "viewing_booked"
  | "lost";

export type QuestionId =
  | "intent"
  | "budget"
  | "area"
  | "bedrooms"
  | "timeline"
  | "financing"
  | "purpose"
  | "uae";

export type HandoffReason =
  | "qualified"
  | "negotiate"
  | "legal"
  | "mortgage_advice"
  | "human"
  | "viewing_confirm"
  | "id_document"
  | "visa"
  | "abuse"
  | "unanswered"
  | "no_match";

export interface Qualification {
  intent: Intent | null;
  budgetMinAed: number | null;
  budgetMaxAed: number | null;
  area: Area | null;
  bedrooms: number | null;
  timeline: Timeline | null;
  financing: Financing | null;
  purpose: Purpose | null;
  inUae?: boolean | null;
}

export interface Listing {
  ref: string;
  title: string;
  community: Area;
  building: string;
  purpose: "sale" | "rent";
  bedrooms: number;
  bathrooms: number;
  sizeSqft: number;
  priceAed: number;
  furnishing: string;
  description: string;
  agentId?: string | null;
  /** Undefined when the row comes from a source without permit data (demo seeds, legacy). */
  permitNumber?: string | null;
  permitExpiresOn?: Date | string | null;
}

export interface RouteAgent {
  id: string;
  name: string;
  phone: string;
  languages: Language[];
  areas: string[];
  active: boolean;
  sortOrder: number;
  gender?: AgentGender | null;
  isFallback?: boolean;
  maxOpenLeads?: number | null;
  openLeadCount?: number;
  workingHours?: Partial<Record<"sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat", { open: string; close: string } | null>> | null;
}

export interface ButtonOpt {
  id: string;
  title: string;
}

export interface ListRow {
  id: string;
  title: string;
  description?: string;
}

export interface ListSection {
  title: string;
  rows: ListRow[];
}

export type Interactive =
  | { kind: "buttons"; buttons: ButtonOpt[] }
  | { kind: "list"; button: string; sections: ListSection[] };

export interface Outbound {
  text: string;
  interactive?: Interactive;
  /** Structured copy. Sent as written; the model must not rewrite it. */
  verbatim?: boolean;
}

export interface DeskState {
  language: Language;
  qualification: Qualification;
  status: LeadStatus;
  pendingQuestion: QuestionId | null;
  deflections: number;
  greeted: boolean;
  optedOut?: boolean;
  /** When the AI disclosure line was last attached. Absent until the first one. */
  disclosedAt?: string | null;
  offeredListingRefs: string[];
  slotsOffered: boolean;
  viewing: {
    slotId: string;
    labelEn: string;
    labelAr: string;
    status: "pending" | "confirmed" | "declined";
    /** Absolute appointment time, Asia/Dubai, resolved when the lead picked the slot. */
    startsAt?: string;
  } | null;
  handoffReason: HandoffReason | null;
  handoffSent: boolean;
  /** An agent has the thread. The assistant stays silent until this is cleared. */
  humanHeld?: boolean;
  agentId: string | null;
  agentName: string | null;
  routeReason: string | null;
  escalationReason: string | null;
  agentAcknowledged: boolean;
  /** Most informative recent free-text quote. Button taps are not stored. */
  leadQuote: string | null;
  /**
   * Outcome of the scheduled viewing reminder for `startsAt`.
   * `failed` is finished. `retrying` waits until `nextAttemptAt`.
   */
  viewingReminder?: {
    startsAt: string;
    status: "retrying" | "failed";
    reason: string;
    attempts: number;
    nextAttemptAt?: string;
  } | null;
}

export interface TurnInput {
  text: string;
  selectionId?: string | null;
  /** Template quick-reply payload, separate from an in-chat list or button id. */
  buttonPayload?: string | null;
  voice?: boolean;
}

export interface TurnResult {
  state: DeskState;
  lead: Outbound[];
  agent: Outbound[];
  events: string[];
  /**
   * Exact disclosure to prepend after polish. Unset when this turn should not disclose.
   * disclosedAt is set by the desk only after a sent message or a shadow draft contains it.
   */
  disclosure?: string;
}

export function emptyQualification(): Qualification {
  return {
    intent: null,
    budgetMinAed: null,
    budgetMaxAed: null,
    area: null,
    bedrooms: null,
    timeline: null,
    financing: null,
    purpose: null,
  };
}

export function emptyState(language: Language = "en"): DeskState {
  return {
    language,
    qualification: emptyQualification(),
    status: "new",
    pendingQuestion: null,
    deflections: 0,
    greeted: false,
    optedOut: false,
    offeredListingRefs: [],
    slotsOffered: false,
    viewing: null,
    handoffReason: null,
    handoffSent: false,
    humanHeld: false,
    agentId: null,
    agentName: null,
    routeReason: null,
    escalationReason: null,
    agentAcknowledged: false,
    leadQuote: null,
  };
}
