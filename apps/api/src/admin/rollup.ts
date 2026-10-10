import { isPaidPlan, planPrice, strictMedian, isLeakedLead, type LeadTiming } from "@sabbaq/core";

export const ADMIN_ROLLUP_QUEUE = "admin-rollup";
export const ADMIN_ROLLUP_CRON = "5 0 * * *";
export const ROLLUP_KEEP_DAYS = 400;

export interface RollupWorkspace {
  id: string;
  plan: string;
  billingStatus: string | null;
  interval?: string | null;
  founding?: boolean;
  createdAt: Date;
  paidUntil?: Date | null;
}

export interface RollupUser {
  createdAt: Date;
  superadmin: boolean;
}

export interface RollupConversation {
  id: string;
  workspaceId: string;
  firstInboundAt: Date | null;
  firstReplyAt?: Date | null;
  systemThread?: boolean;
  isTest?: boolean;
  slaDue?: Date | null;
}

export interface RollupMessage {
  workspaceId: string;
  createdAt: Date;
  direction: string;
  status: string;
}

export interface RollupCost {
  workspaceId: string;
  usd: number;
  createdAt: Date;
}

export interface RollupAudit {
  action: string;
  workspaceId?: string | null;
  createdAt: Date;
}

export interface RollupSource {
  workspaces: RollupWorkspace[];
  users: RollupUser[];
  conversations: RollupConversation[];
  messages: RollupMessage[];
  costs: RollupCost[];
  audits: RollupAudit[];
}

export interface WorkspaceDayRow {
  day: string;
  workspaceId: string;
  leads: number;
  conversations: number;
  messagesIn: number;
  messagesOut: number;
  medianFirstReplyMs: number | null;
  slaMisses: number;
  aiCostUsd: number;
  failedSends: number;
  leaked: number;
  revenueUsd: number;
}

export interface PlatformDayRow {
  day: string;
  mrrUsd: number;
  arrUsd: number;
  trialsStarted: number;
  trialsConverted: number;
  churned: number;
  activeWorkspaces: number;
  signups: number;
  workspacesCreated: number;
  leads: number;
  messagesIn: number;
  messagesOut: number;
  medianFirstReplyMs: number | null;
  slaMisses: number;
  aiCostUsd: number;
  failedSends: number;
  errorCount: number;
  workspaces: WorkspaceDayRow[];
}

export function dubaiDayBounds(day: string): { start: Date; end: Date } {
  const start = new Date(`${day}T00:00:00+04:00`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}

export function monthlyEquivalentUsd(workspace: Pick<RollupWorkspace, "plan" | "billingStatus" | "interval">): number {
  if (workspace.billingStatus !== "active" || !isPaidPlan(workspace.plan)) return 0;
  const interval = workspace.interval === "year" ? "year" : "month";
  const price = planPrice(workspace.plan, interval);
  return interval === "year" ? price.usd / 12 : price.usd;
}

function inside(at: Date | null | undefined, start: Date, end: Date): boolean {
  if (!at) return false;
  const time = at.getTime();
  return time >= start.getTime() && time < end.getTime();
}

/** Counts for one Dubai day. A second call with the same input returns the same row. */
export function buildRollup(day: string, source: RollupSource, now = new Date()): PlatformDayRow {
  const { start, end } = dubaiDayBounds(day);
  const leads = source.conversations.filter((row) => !row.isTest && !row.systemThread && inside(row.firstInboundAt, start, end));
  const replyMs = leads.map((row) => {
    if (!row.firstInboundAt || !row.firstReplyAt) return Number.NaN;
    return row.firstReplyAt.getTime() - row.firstInboundAt.getTime();
  });
  const median = leads.length === 0 ? null : strictMedian(replyMs);
  const messages = source.messages.filter((row) => inside(row.createdAt, start, end));
  const byWorkspace = new Map<string, WorkspaceDayRow>();
  const ensure = (workspaceId: string) => {
    const existing = byWorkspace.get(workspaceId);
    if (existing) return existing;
    const workspace = source.workspaces.find((row) => row.id === workspaceId);
    const created: WorkspaceDayRow = {
      day,
      workspaceId,
      leads: 0,
      conversations: 0,
      messagesIn: 0,
      messagesOut: 0,
      medianFirstReplyMs: null,
      slaMisses: 0,
      aiCostUsd: 0,
      failedSends: 0,
      leaked: 0,
      revenueUsd: workspace ? monthlyEquivalentUsd(workspace) : 0,
    };
    byWorkspace.set(workspaceId, created);
    return created;
  };
  for (const workspace of source.workspaces) ensure(workspace.id);
  for (const lead of leads) {
    const row = ensure(lead.workspaceId);
    row.leads += 1;
    row.conversations += 1;
    const timing: LeadTiming = { status: "open", firstInboundAt: lead.firstInboundAt, firstReplyAt: lead.firstReplyAt ?? null, viewingBooked: false };
    if (isLeakedLead(timing, now)) row.leaked += 1;
    if (lead.slaDue && (!lead.firstReplyAt || lead.firstReplyAt.getTime() > lead.slaDue.getTime())) row.slaMisses += 1;
  }
  for (const message of messages) {
    const row = ensure(message.workspaceId);
    if (message.direction === "in") row.messagesIn += 1;
    if (message.direction === "out" && message.status !== "draft") row.messagesOut += 1;
    if (message.status === "failed" || message.status === "not_sent") row.failedSends += 1;
  }
  for (const cost of source.costs) {
    if (!inside(cost.createdAt, start, end)) continue;
    ensure(cost.workspaceId).aiCostUsd += cost.usd;
  }
  for (const row of byWorkspace.values()) {
    const own = leads.filter((lead) => lead.workspaceId === row.workspaceId);
    const samples = own.map((lead) => (lead.firstInboundAt && lead.firstReplyAt ? lead.firstReplyAt.getTime() - lead.firstInboundAt.getTime() : Number.NaN));
    row.medianFirstReplyMs = own.length === 0 ? null : (strictMedian(samples)?.ms ?? null);
  }
  const mrrUsd = source.workspaces.reduce((sum, workspace) => sum + monthlyEquivalentUsd(workspace), 0);
  const workspaces = [...byWorkspace.values()];
  return {
    day,
    mrrUsd,
    arrUsd: mrrUsd * 12,
    trialsStarted: source.workspaces.filter((workspace) => inside(workspace.createdAt, start, end) && (workspace.billingStatus === "trialing" || workspace.billingStatus === "active")).length,
    trialsConverted: source.audits.filter((row) => row.action === "billing.activated" && inside(row.createdAt, start, end)).length,
    churned: source.audits.filter((row) => row.action === "billing.canceled" && inside(row.createdAt, start, end)).length,
    activeWorkspaces: source.workspaces.filter((workspace) => workspace.billingStatus === "trialing" || workspace.billingStatus === "active").length,
    signups: source.users.filter((user) => !user.superadmin && inside(user.createdAt, start, end)).length,
    workspacesCreated: source.workspaces.filter((workspace) => inside(workspace.createdAt, start, end)).length,
    leads: leads.length,
    messagesIn: messages.filter((row) => row.direction === "in").length,
    messagesOut: messages.filter((row) => row.direction === "out" && row.status !== "draft").length,
    medianFirstReplyMs: median?.ms ?? null,
    slaMisses: workspaces.reduce((sum, row) => sum + row.slaMisses, 0),
    aiCostUsd: workspaces.reduce((sum, row) => sum + row.aiCostUsd, 0),
    failedSends: messages.filter((row) => row.status === "failed" || row.status === "not_sent").length,
    errorCount: 0,
    workspaces,
  };
}

/** Drop that day, then insert. A second run does not double the counts. */
export function replaceRollupDay<T extends { day: string }>(rows: T[], next: T): T[] {
  return [...rows.filter((row) => row.day !== next.day), next];
}

export function dropOldRollups<T extends { day: string }>(rows: T[], day: string, keep = ROLLUP_KEEP_DAYS): T[] {
  const cutoff = new Date(dubaiDayBounds(day).start.getTime() - keep * 24 * 60 * 60 * 1000);
  return rows.filter((row) => new Date(`${row.day}T00:00:00+04:00`).getTime() >= cutoff.getTime());
}
