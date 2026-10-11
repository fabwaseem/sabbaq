/**
 * Plan caps (doc 05). Prices live in `apps/site/src/lib/plans.ts` and Paddle; this is what the API enforces.
 * `llmMonthlyCapUsd` is an internal cost cap, never shown on the pricing page.
 */
export const PLANS = ["trial", "starter", "growth", "scale", "enterprise"] as const;
export type Plan = (typeof PLANS)[number];

export const BILLING_STATUSES = ["trialing", "active", "past_due", "paused", "canceled"] as const;
export type BillingStatus = (typeof BILLING_STATUSES)[number];

export interface PlanLimits {
  /** Active agents, or null for no cap. */
  agents: number | null;
  numbers: number;
  /** Lead conversations per calendar month, or null for custom. */
  conversations: number | null;
  llmMonthlyCapUsd: number | null;
}

export const PLAN_LIMITS: Record<Plan, PlanLimits> = {
  trial: { agents: 5, numbers: 1, conversations: 100, llmMonthlyCapUsd: 10 },
  starter: { agents: 5, numbers: 1, conversations: 300, llmMonthlyCapUsd: 25 },
  growth: { agents: 20, numbers: 1, conversations: 1000, llmMonthlyCapUsd: 60 },
  scale: { agents: null, numbers: 3, conversations: 3000, llmMonthlyCapUsd: 150 },
  enterprise: { agents: null, numbers: 10, conversations: null, llmMonthlyCapUsd: null },
};

export const PAID_PLANS = ["starter", "growth", "scale"] as const;
export type PaidPlan = (typeof PAID_PLANS)[number];
export const BILLING_INTERVALS = ["month", "year"] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];

/**
 * Display prices, excluding VAT. Paddle charges the USD figure; AED is shown next to it.
 * Annual is 10 × monthly. Must match `apps/site/src/lib/plans.ts` and the Paddle catalog.
 */
export const PLAN_PRICES: Record<PaidPlan, { aed: number; usd: number }> = {
  starter: { aed: 790, usd: 215 },
  growth: { aed: 1490, usd: 406 },
  scale: { aed: 2990, usd: 814 },
};

export function isPaidPlan(value: unknown): value is PaidPlan {
  return typeof value === "string" && (PAID_PLANS as readonly string[]).includes(value);
}

export function isBillingInterval(value: unknown): value is BillingInterval {
  return typeof value === "string" && (BILLING_INTERVALS as readonly string[]).includes(value);
}

export function planPrice(plan: PaidPlan, interval: BillingInterval): { aed: number; usd: number } {
  const monthly = PLAN_PRICES[plan];
  return interval === "year" ? { aed: monthly.aed * 10, usd: monthly.usd * 10 } : { ...monthly };
}

export const TRIAL_DAYS = 14;
/** First brokerages, or until the founding window closes. */
export const FOUNDING_TRIAL_DAYS = 30;
/** After an ended trial, drafts keep working this long so the brokerage can export. */
export const TRIAL_DRAFT_GRACE_DAYS = 7;
/** `past_due` keeps its current shadow flag this long before shadow is forced. */
export const PAST_DUE_GRACE_DAYS = 3;

/**
 * Knowledge cost caps. Not on the pricing page. Every plan can upload files, crawl a website, and add notes.
 * A cardless trial (including founding) stays on the trial row. A paid plan uses its own row.
 * A website crawl that would pass the passage cap keeps the first passages and is marked partial.
 */
export const KNOWLEDGE_CAPS: Record<Plan, { sources: number; chunks: number; filePages: number; crawlPages: number }> = {
  trial: { sources: 10, chunks: 500, filePages: 20, crawlPages: 20 },
  starter: { sources: 25, chunks: 2000, filePages: 80, crawlPages: 40 },
  growth: { sources: 50, chunks: 8000, filePages: 200, crawlPages: 80 },
  scale: { sources: 100, chunks: 20000, filePages: 400, crawlPages: 150 },
  enterprise: { sources: 200, chunks: 50000, filePages: 800, crawlPages: 300 },
};

/** Trial knowledge caps from doc 06. */
export const TRIAL_KNOWLEDGE_CAPS = KNOWLEDGE_CAPS.trial;

/** Caps in force. A cardless trial uses the trial row even when founding removes the agent cap. */
export function knowledgeCapsFor(input: WorkspacePlan = {}): (typeof KNOWLEDGE_CAPS)[Plan] {
  const plan = planOf(input.plan);
  const status = input.billingStatus ?? null;
  const onCardlessTrial = status === "trialing" || (status === null && plan === "trial");
  if (onCardlessTrial) return KNOWLEDGE_CAPS.trial;
  return KNOWLEDGE_CAPS[plan];
}

export function isPlan(value: unknown): value is Plan {
  return typeof value === "string" && (PLANS as readonly string[]).includes(value);
}

export function isBillingStatus(value: unknown): value is BillingStatus {
  return typeof value === "string" && (BILLING_STATUSES as readonly string[]).includes(value);
}

/** An unknown or missing plan is the trial, so a workspace never gets more than it paid for. */
export function planOf(value: unknown): Plan {
  const key = typeof value === "string" ? value.trim().toLowerCase() : "";
  return isPlan(key) ? key : "trial";
}

export function planLimits(plan: unknown): PlanLimits {
  return PLAN_LIMITS[planOf(plan)];
}

export interface WorkspacePlan {
  plan?: unknown;
  founding?: boolean | null;
  billingStatus?: string | null;
}

/**
 * Caps in force for this workspace.
 * A standard trial is 5 agents, 1 number, and 100 conversations.
 * A founding trial has no agent cap, and the same number and conversation caps.
 * Go-live replaces them: an active paid plan uses that plan's caps.
 */
export function workspacePlanLimits(input: WorkspacePlan = {}): PlanLimits {
  const plan = planOf(input.plan);
  const status = input.billingStatus ?? null;
  const onCardlessTrial = status === "trialing" || (status === null && plan === "trial");
  if (onCardlessTrial) {
    return { ...PLAN_LIMITS.trial, agents: input.founding === true ? null : PLAN_LIMITS.trial.agents };
  }
  if (input.founding === true && status === null) return { ...planLimits(plan), agents: null };
  return planLimits(plan);
}

/** The 100-conversation trial cap is a notice. Replies continue and nothing is billed. */
export function trialConversationSoft(input: WorkspacePlan = {}): boolean {
  const plan = planOf(input.plan);
  const status = input.billingStatus ?? null;
  return status === "trialing" || (status === null && plan === "trial");
}

export function conversationAllowance(
  usage: number,
  input: WorkspacePlan = {},
): { cap: number | null; overageBlocks: number; soft: boolean } {
  const limits = workspacePlanLimits(input);
  const soft = trialConversationSoft(input);
  return {
    cap: limits.conversations,
    overageBlocks: soft ? 0 : overageBlocks(usage, limits.conversations),
    soft,
  };
}

/** Only an active subscription may reply without approval. */
export function billingActive(status: unknown): boolean {
  return status === "active";
}

/** The trial or a subscription has started, which is enough for shadow mode. */
export function billingStarted(status: unknown): boolean {
  return isBillingStatus(status);
}

export function trialEndFrom(start: Date): Date {
  return new Date(start.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
}

/** Whole days left, rounded up; 0 once it has ended. Null when there is no trial. */
export function trialDaysLeft(endsAt: Date | string | null | undefined, now = new Date()): number | null {
  if (!endsAt) return null;
  const end = new Date(endsAt).getTime();
  if (Number.isNaN(end)) return null;
  return Math.max(0, Math.ceil((end - now.getTime()) / (24 * 60 * 60 * 1000)));
}

export function trialExpired(input: { billingStatus?: unknown; trialEndsAt?: Date | string | null }, now = new Date()): boolean {
  if (input.billingStatus !== "trialing" || !input.trialEndsAt) return false;
  const end = new Date(input.trialEndsAt).getTime();
  return !Number.isNaN(end) && end <= now.getTime();
}

/** First 10 paying brokerages, or until the end of 31 Dec 2026 in Dubai, whichever comes first. */
export const FOUNDING_SPOTS = 10;
export const FOUNDING_ENDS_AT = new Date("2026-12-31T20:00:00.000Z");
/** Founding price lock: 12 months on a monthly price, 24 on an annual one. */
export const FOUNDING_LOCK_MONTHS = { month: 12, year: 24 } as const;

/** Spots still open, or 0 once the offer is over. Reads the FoundingSpot count, never a constant. */
export function foundingSpotsLeft(taken: number, now = new Date()): number {
  if (now.getTime() >= FOUNDING_ENDS_AT.getTime()) return 0;
  return Math.max(0, FOUNDING_SPOTS - Math.max(0, Math.floor(taken)));
}

/** Self-serve signup flag. Counts founding workspaces, not paying FoundingSpot rows. */
export const FOUNDING_SIGNUP_CAP = FOUNDING_SPOTS;
export const FOUNDING_SIGNUP_UNTIL = "2026-12-31";

export function dubaiDate(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** True while fewer than 10 founding workspaces exist and the Dubai date is on or before 31 Dec 2026. */
export function foundingSignupOpen(taken: number, now = new Date()): boolean {
  if (dubaiDate(now) > FOUNDING_SIGNUP_UNTIL) return false;
  return Math.max(0, Math.floor(taken)) < FOUNDING_SIGNUP_CAP;
}

/** Calendar months later, clamped to the last day (31 Jan + 1 month is 28 or 29 Feb). */
export function addMonths(start: Date, months: number): Date {
  const date = new Date(start.getTime());
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return date;
}

/** `past_due` for at least PAST_DUE_GRACE_DAYS: shadow is forced from here on. */
export function pastDueGraceOver(since: Date | string | null | undefined, now = new Date()): boolean {
  if (!since) return false;
  const start = new Date(since).getTime();
  return !Number.isNaN(start) && now.getTime() - start >= PAST_DUE_GRACE_DAYS * 24 * 60 * 60 * 1000;
}

/** An ended trial keeps drafting until this is true, then it is canceled. */
export function trialDraftGraceOver(endsAt: Date | string | null | undefined, now = new Date()): boolean {
  if (!endsAt) return false;
  const end = new Date(endsAt).getTime();
  return !Number.isNaN(end) && now.getTime() - end >= TRIAL_DRAFT_GRACE_DAYS * 24 * 60 * 60 * 1000;
}

/** Extra lead conversations are sold in blocks of 100: AED 50, charged as USD 13.61 (doc 05). */
export const OVERAGE_BLOCK_SIZE = 100;
export const OVERAGE_BLOCK_PRICE = { aed: 50, usd: 13.61 } as const;
/** Percent of the monthly conversation cap at which the owner gets one email per month. */
export const USAGE_NOTICE_THRESHOLDS = [80, 100] as const;
export type UsageThreshold = (typeof USAGE_NOTICE_THRESHOLDS)[number];

/** `ceil(max(0, usage - cap) / 100)`. No cap means no overage. */
export function overageBlocks(usage: number, cap: number | null): number {
  if (cap === null || !Number.isFinite(usage) || usage <= cap) return 0;
  return Math.ceil((usage - cap) / OVERAGE_BLOCK_SIZE);
}

/**
 * The thresholds this usage has reached, lowest first.
 * A trial emails once, at 100%. A paid plan still emails at 80% and at 100%.
 */
export function usageThresholdsReached(usage: number, cap: number | null, trial = false): UsageThreshold[] {
  if (cap === null || cap <= 0) return [];
  const thresholds: readonly UsageThreshold[] = trial ? [100] : USAGE_NOTICE_THRESHOLDS;
  return thresholds.filter((threshold) => usage * 100 >= cap * threshold);
}

/** `YYYY-MM` of the month before. */
export function previousMonthLabel(label: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(label);
  if (!match) throw new Error("month must be YYYY-MM");
  const year = Number(match[1]);
  const month = Number(match[2]);
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
}

/** What the owner sees and the server allows: the owner's own choice, or shadow forced by billing. */
export function effectiveShadow(input: { shadowMode: boolean; shadowForced?: boolean | null }): boolean {
  return input.shadowMode || input.shadowForced === true;
}
