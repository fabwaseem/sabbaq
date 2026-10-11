export interface Qualification {
  intent: "buy" | "rent" | null;
  budgetMinAed: number | null;
  budgetMaxAed: number | null;
  area: string | null;
  bedrooms: number | null;
  timeline: string | null;
  financing: "cash" | "mortgage" | null;
  purpose: "live" | "invest" | null;
}

export interface InteractiveButton {
  id: string;
  title: string;
}

export interface InteractiveList {
  kind: "list";
  button: string;
  sections: Array<{ title: string; rows: Array<{ id: string; title: string; description?: string }> }>;
}

export interface InteractiveButtons {
  kind: "buttons";
  buttons: InteractiveButton[];
}

export type Interactive = InteractiveButtons | InteractiveList;

export interface ChatMessage {
  id: string;
  audience: "lead" | "agent" | "manager";
  phone: string;
  direction: "in" | "out";
  body: string;
  interactive?: Interactive | null;
  kind: string;
  status: string;
  meta?: {
    voice?: boolean;
    transcript?: string;
    echo?: boolean;
    history?: boolean;
    reason?: string;
    source?: "ai" | "fallback" | "template" | "human" | "approval" | "engine";
    draft?: string;
    internal?: boolean;
    sources?: Array<{ chunkId: string; sourceId: string; title: string }>;
    grounding?: "ok" | "blocked";
    listingRefs?: string[];
  } | null;
  createdAt: string;
}

export interface Agent {
  id: string;
  name: string;
  phone: string;
  languages: string[];
  areas: string[];
  active: boolean;
  sortOrder: number;
  gender?: string | null;
  brn?: string | null;
  isFallback?: boolean;
  maxOpenLeads?: number | null;
  specialities?: string[];
}

export interface SettingsArea {
  name: string;
  nameAr?: string;
  aliases?: string[];
}

export interface Settings {
  brokerageName: string;
  slaMinutes: number;
  shadowMode: boolean;
  managerName: string;
  managerPhone: string;
  beforeMedianMinutes: number | null;
  beforeUnansweredPct: number | null;
  beforeSlowPct: number | null;
  beforeLeadsPerMonth: number | null;
  beforeCostPerLeadAed: number | null;
  areas?: SettingsArea[];
  leadExportUrl?: string | null;
  leadExportSecretSet?: boolean;
  crmWebhookUrl?: string | null;
  crmWebhookSecretSet?: boolean;
  leadExportStatus?: string | null;
  leadExportError?: string | null;
  leadExportAt?: string | null;
  complaintKeywords?: string[] | null;
  vipBudgetAed?: number | null;
  questionSteps?: Array<{ id: "intent" | "budget" | "area" | "bedrooms" | "timeline" | "financing" | "purpose" | "uae"; enabled: boolean }> | null;
  faqs?: Array<{ label: string; answerEn: string; answerAr: string; keywords: string[] }> | null;
  greetingEn?: string | null;
  greetingAr?: string | null;
  optOutEn?: string | null;
  optOutAr?: string | null;
  disclosureEn?: string | null;
  disclosureAr?: string | null;
  agentHint?: boolean;
  reportRecipients?: Array<{ name: string; contact: string; weekday: number; time: string }>;
  name?: string;
  approverName?: string | null;
  approverPhone?: string | null;
  languages?: string[];
  timezone?: string;
  businessHours?: Partial<Record<Weekday, { open: string; close: string } | null>>;
  licenceNumber?: string | null;
  licenceDeferred?: boolean;
  closedDates?: { dates?: string[]; ramadan?: { from: string; to: string; open: string; close: string } | null } | null;
  logoKey?: string | null;
  tone?: "formal" | "warm" | "brief" | null;
  doNotSay?: string[];
  portalEmailEnabled?: boolean;
  followUpsEnabled?: boolean;
  reportOwnerFallback?: boolean;
  inboundEmailAddress?: string | null;
}

export type Weekday = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

export interface ConversationSummary {
  id: string;
  leadPhone: string;
  leadName: string | null;
  channel: string;
  source?: string | null;
  status: string;
  language: string;
  agent: { id: string; name: string; phone: string } | null;
  routeReason: string | null;
  qualification: Qualification;
  viewing: { slotId: string; labelEn: string; labelAr: string; status: string } | null;
  handoffReason: string | null;
  escalationReason?: string | null;
  firstReplyMs: number | null;
  waitingMs: number | null;
  slaRemainingMs: number | null;
  slaAlertedAt: string | null;
  agentAckAt: string | null;
  lastMessage: { body: string; direction: string; audience: string; createdAt: string } | null;
  deliveryWarning?: { status: string; reason: string } | null;
  optedOut?: boolean;
  humanHeld?: boolean;
  serviceWindowOpen?: boolean;
  updatedAt: string;
}

export interface Listing {
  id: string;
  ref: string;
  title: string;
  community: string;
  building: string;
  purpose: string;
  bedrooms: number;
  bathrooms: number;
  sizeSqft: number;
  priceAed: number;
  furnishing: string;
  description: string;
  active?: boolean;
  permitNumber?: string | null;
  /** ISO timestamp at UTC midnight. */
  permitExpiresOn?: string | null;
}

export interface ListingFeed {
  url: string | null;
  status: "pending" | "ok" | "error" | null;
  error: string | null;
  checkedAt: string | null;
}

export type GoLiveState = import("@sabbaq/core").GoLiveReport & {
  completedAt: string | null;
  shadowMode: boolean;
  shadowForced?: boolean;
  liveSince: string | null;
  billing?: { plan: string | null; status: string | null; trialEndsAt: string | null; trialDaysLeft: number | null };
};

export interface BillingState {
  plan: string | null;
  status: "trialing" | "active" | "past_due" | "paused" | "canceled" | null;
  paidUntil: string | null;
  trialEndsAt: string | null;
  trialDaysLeft: number | null;
  shadowForced: boolean;
  limits: { agents: number | null; numbers: number; conversations: number | null };
  founding?: boolean;
  checkoutEnabled: boolean;
  checkout?: { clientToken: string; environment: "sandbox" | "production" } | null;
  month?: string;
  usage?: number;
  cap?: number | null;
  overageBlocks?: number;
  foundingSpotsLeft?: number;
  portal?: boolean;
  pastDueSince?: string | null;
  guaranteeEmail?: string;
}

export type PaidPlan = "starter" | "growth" | "scale";
export type BillingInterval = "month" | "year";

export interface CheckoutSession {
  transactionId: string;
  plan: PaidPlan;
  interval: BillingInterval;
  price: { aed: number; usd: number };
  clientToken: string;
  environment: "sandbox" | "production";
  successUrl: string;
}
