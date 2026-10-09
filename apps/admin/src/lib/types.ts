export interface DemoItem {
  id: string;
  createdAt: string;
  name: string;
  brokerage: string;
  whatsapp: string;
  agents: string;
  leadVolume: string | null;
  locale: string;
  status: string;
  notes: string | null;
  statusUpdatedAt: string | null;
  updatedAt: string;
  updatedBy: string | null;
}

export interface DemoList {
  items: DemoItem[];
  page: number;
  pageSize: number;
  total: number;
  newCount: number;
}

export interface WorkspaceRow {
  id: string;
  slug: string;
  name: string;
  brandName: string;
  connected: boolean;
  tokenStatus: string;
  simulatorEnabled: boolean;
  /** Billing fields. Older API builds omit them. */
  plan?: string;
  billingStatus?: string | null;
  paidUntil?: string | null;
  shadowForced?: boolean;
  founding?: boolean;
}

export interface InviteResult {
  emailed: boolean;
  /** Present only when Resend is not configured on the API. */
  link?: string;
}

export interface CreatedWorkspace {
  workspace: { id: string; slug: string; name: string; brandName: string; shadowMode: boolean; timezone: string };
  invite: InviteResult | null;
  inviteError: string | null;
  inviteSkipped?: string;
}

export interface WebhookRow {
  id: string;
  /** "whatsapp" or "paddle". Older API builds omit it. */
  provider?: string;
  workspaceId: string | null;
  status: string;
  attempts: number;
  lastError: string | null;
  receivedAt: string;
  processedAt: string | null;
  nextAttemptAt: string;
}

export interface RefundRow {
  id: string;
  createdAt: string;
  actorEmail: string;
  workspaceId: string | null;
  adjustmentId: string | null;
  month: string | null;
  medianMs: number | null;
}

export interface GuaranteeReport {
  workspace: { id: string; slug: string; brandName: string; plan: string | null; billingStatus: string | null; timezone: string };
  month: string;
  from: string;
  to: string;
  liveSince: string | null;
  leads: number;
  answered: number;
  unanswered: number;
  medianFirstReplyMs: number | null;
  medianUnanswered: boolean;
  verdict: "refund" | "keep" | "no_live_leads";
  refunds: RefundRow[];
}

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string; fields?: Record<string, string> };

export const DEMO_STATUSES = ["new", "contacted", "booked", "won", "lost"] as const;

export const STATUS_LABEL: Record<string, string> = {
  new: "New",
  contacted: "Contacted",
  booked: "Booked",
  won: "Won",
  lost: "Lost",
};
