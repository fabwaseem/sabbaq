import { csvLine } from "./csv";

export interface LeadTiming {
  status: string;
  firstInboundAt: Date | null;
  firstReplyAt: Date | null;
  viewingBooked: boolean;
}

/** A lead with no reply inside this window counts as leaked. */
export const LEAK_WINDOW_MS = 72 * 60 * 60 * 1000;

const SLOW_REPLY_MS = 60 * 60 * 1000;
const FIVE_MIN_MS = 5 * 60 * 1000;
/** Sorts after every real reply so an unanswered lead is the slowest. */
const UNANSWERED_MS = Number.POSITIVE_INFINITY;

export interface DeskMetrics {
  leads: number;
  replied: number;
  leaked: number;
  /** leaked / leads × 100. A no-reply is not also added as a slow reply. */
  leakagePct: number;
  medianFirstReplyMs: number | null;
  /** The strict median landed on an unanswered lead. */
  medianIsUnanswered: boolean;
  noReplyPct: number;
  slowPct: number;
  answeredUnderFiveMinPct: number;
  viewingsBooked: number;
  byStatus: Record<string, number>;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * One observed value. Even counts take the higher of the two middle values,
 * never their average. A non-finite sample (an unanswered lead) stays unanswered.
 */
export function strictMedian(values: number[]): { ms: number | null; unanswered: boolean } | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const pick = sorted[Math.floor(sorted.length / 2)];
  if (pick == null || !Number.isFinite(pick)) return { ms: null, unanswered: true };
  return { ms: pick, unanswered: false };
}

export function isLeakedLead(lead: LeadTiming, now: Date): boolean {
  if (!lead.firstInboundAt) return false;
  const end = lead.firstReplyAt ?? now;
  return end.getTime() - lead.firstInboundAt.getTime() > LEAK_WINDOW_MS;
}

export function deskMetrics(leads: LeadTiming[], now: Date = new Date()): DeskMetrics {
  const byStatus: Record<string, number> = {};
  const replyMs: number[] = [];
  let replied = 0;
  let leaked = 0;
  let noReply = 0;
  let slow = 0;
  let underFive = 0;
  let withInbound = 0;
  let viewingsBooked = 0;
  for (const lead of leads) {
    byStatus[lead.status] = (byStatus[lead.status] ?? 0) + 1;
    if (lead.viewingBooked) viewingsBooked += 1;
    if (isLeakedLead(lead, now)) leaked += 1;
    if (lead.firstReplyAt) replied += 1;
    if (!lead.firstInboundAt) continue;
    withInbound += 1;
    if (!lead.firstReplyAt) {
      noReply += 1;
      replyMs.push(UNANSWERED_MS);
      continue;
    }
    const delta = Math.max(0, lead.firstReplyAt.getTime() - lead.firstInboundAt.getTime());
    replyMs.push(delta);
    if (delta <= FIVE_MIN_MS) underFive += 1;
    if (delta > SLOW_REPLY_MS) slow += 1;
  }
  const base = withInbound || 1;
  const firstReply = strictMedian(replyMs);
  return {
    leads: leads.length,
    replied,
    leaked,
    leakagePct: leads.length ? (leaked / leads.length) * 100 : 0,
    medianFirstReplyMs: firstReply?.ms ?? null,
    medianIsUnanswered: firstReply?.unanswered === true,
    noReplyPct: withInbound ? (noReply / base) * 100 : 0,
    slowPct: withInbound ? (slow / base) * 100 : 0,
    answeredUnderFiveMinPct: withInbound ? (underFive / base) * 100 : 0,
    viewingsBooked,
    byStatus,
  };
}

export interface OutcomeLead {
  status: string;
  channel: string;
  isTest: boolean;
  /** Token-health and cap notices. Never a lead. */
  systemThread?: boolean;
  createdAt: Date;
  firstInboundAt: Date | null;
  firstReplyAt: Date | null;
  handedOffAt: Date | null;
  agentAckAt: Date | null;
  slaAlerted: boolean;
  viewingRequested: boolean;
  viewingConfirmed: boolean;
  handoffReason: string | null;
  agentId: string | null;
  agentName: string | null;
}

export type MetricsPhase = "shadow" | "live" | "all";
export type MetricsChannel = "whatsapp" | "simulator" | "all";

export interface OutcomeQuery {
  from: Date | null;
  to: Date | null;
  phase: MetricsPhase;
  channel: MetricsChannel;
  liveSince: Date | null;
  timeZone: string;
  /** Clock for the 72-hour rule. Defaults to the moment the report is built. */
  now?: Date;
}

export interface AgentOutcome {
  agentId: string;
  agentName: string;
  leads: number;
  medianFirstReplyMs: number | null;
  medianPickupMs: number | null;
  viewingsConfirmed: number;
  slaAlerts: number;
}

export interface DayOutcome {
  day: string;
  leads: number;
  medianFirstReplyMs: number | null;
  viewingsRequested: number;
  viewingsConfirmed: number;
  slaAlerts: number;
}

export interface OutcomeReport extends DeskMetrics {
  viewingsRequested: number;
  viewingsConfirmed: number;
  slaAlerts: number;
  medianPickupMs: number | null;
  handoffReasons: Record<string, number>;
  agents: AgentOutcome[];
  days: DayOutcome[];
}

/** Non-demo workspaces default to WhatsApp so simulator traffic stays out of the guarantee. */
export function defaultMetricsChannel(slug: string): MetricsChannel {
  return slug === "demo" ? "all" : "whatsapp";
}

export function selectOutcomeLeads(leads: OutcomeLead[], query: OutcomeQuery): OutcomeLead[] {
  return leads.filter((lead) => {
    if (lead.isTest || lead.systemThread) return false;
    if (query.channel !== "all" && lead.channel !== query.channel) return false;
    const at = lead.firstInboundAt ?? lead.createdAt;
    if (query.phase === "live" && (!query.liveSince || at < query.liveSince)) return false;
    if (query.phase === "shadow" && query.liveSince && at >= query.liveSince) return false;
    if (query.from && at < query.from) return false;
    if (query.to && at > query.to) return false;
    return true;
  });
}

export function outcomeReport(leads: OutcomeLead[], query: OutcomeQuery): OutcomeReport {
  const selected = selectOutcomeLeads(leads, query);
  const now = query.now ?? new Date();
  const base = deskMetrics(
    selected.map((lead) => ({
      status: lead.status,
      firstInboundAt: lead.firstInboundAt,
      firstReplyAt: lead.firstReplyAt,
      viewingBooked: lead.viewingConfirmed,
    })),
    now,
  );
  const pickup: number[] = [];
  let slaAlerts = 0;
  let viewingsRequested = 0;
  let viewingsConfirmed = 0;
  const handoffReasons: Record<string, number> = {};
  const byAgent = new Map<string, OutcomeLead[]>();
  const byDay = new Map<string, OutcomeLead[]>();
  for (const lead of selected) {
    if (lead.slaAlerted) slaAlerts += 1;
    if (lead.viewingRequested) viewingsRequested += 1;
    if (lead.viewingConfirmed) viewingsConfirmed += 1;
    if (lead.handedOffAt && lead.agentAckAt) {
      const delta = lead.agentAckAt.getTime() - lead.handedOffAt.getTime();
      if (delta >= 0) pickup.push(delta);
    }
    if (lead.handoffReason) handoffReasons[lead.handoffReason] = (handoffReasons[lead.handoffReason] ?? 0) + 1;
    const agentKey = lead.agentId ?? "";
    byAgent.set(agentKey, [...(byAgent.get(agentKey) ?? []), lead]);
    const day = dayKey(lead.firstInboundAt ?? lead.createdAt, query.timeZone);
    byDay.set(day, [...(byDay.get(day) ?? []), lead]);
  }
  return {
    ...base,
    viewingsRequested,
    viewingsConfirmed,
    slaAlerts,
    medianPickupMs: median(pickup),
    handoffReasons,
    agents: [...byAgent.entries()].map(([agentId, rows]) => agentOutcome(agentId, rows, now)),
    days: [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, rows]) => dayOutcome(day, rows, now)),
  };
}

export function leadLeakCsv(report: OutcomeReport): string {
  const lines = [
    ["metric", "value"],
    ["leads", String(report.leads)],
    ["replied", String(report.replied)],
    ["leaked", String(report.leaked)],
    ["leakage_pct", String(report.leakagePct)],
    ["median_first_reply_ms", report.medianFirstReplyMs == null ? "" : String(report.medianFirstReplyMs)],
    ["median_unanswered", report.medianIsUnanswered ? "true" : "false"],
    ["no_reply_pct", String(report.noReplyPct)],
    ["slow_pct", String(report.slowPct)],
    ["under_five_min_pct", String(report.answeredUnderFiveMinPct)],
    ["viewings_requested", String(report.viewingsRequested)],
    ["viewings_confirmed", String(report.viewingsConfirmed)],
    ["sla_alerts", String(report.slaAlerts)],
    ["median_pickup_ms", report.medianPickupMs == null ? "" : String(report.medianPickupMs)],
    [],
    ["day", "leads", "median_first_reply_ms", "viewings_requested", "viewings_confirmed", "sla_alerts"],
    ...report.days.map((day) => [
      day.day,
      String(day.leads),
      day.medianFirstReplyMs == null ? "" : String(day.medianFirstReplyMs),
      String(day.viewingsRequested),
      String(day.viewingsConfirmed),
      String(day.slaAlerts),
    ]),
    [],
    ["agent_id", "agent", "leads", "median_first_reply_ms", "median_pickup_ms", "viewings_confirmed", "sla_alerts"],
    ...report.agents.map((agent) => [
      agent.agentId,
      agent.agentName,
      String(agent.leads),
      agent.medianFirstReplyMs == null ? "" : String(agent.medianFirstReplyMs),
      agent.medianPickupMs == null ? "" : String(agent.medianPickupMs),
      String(agent.viewingsConfirmed),
      String(agent.slaAlerts),
    ]),
    [],
    ["handoff_reason", "count"],
    ...Object.entries(report.handoffReasons).map(([reason, count]) => [reason, String(count)]),
  ];
  return lines.map((row) => csvLine(row)).join("\n") + "\n";
}

export function dayKey(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function agentOutcome(agentId: string, rows: OutcomeLead[], now: Date): AgentOutcome {
  const summary = deskMetrics(
    rows.map((lead) => ({
      status: lead.status,
      firstInboundAt: lead.firstInboundAt,
      firstReplyAt: lead.firstReplyAt,
      viewingBooked: lead.viewingConfirmed,
    })),
    now,
  );
  const pickup = rows
    .filter((lead) => lead.handedOffAt && lead.agentAckAt)
    .map((lead) => lead.agentAckAt!.getTime() - lead.handedOffAt!.getTime())
    .filter((delta) => delta >= 0);
  return {
    agentId,
    agentName: rows.find((lead) => lead.agentName)?.agentName ?? (agentId ? agentId : "Unassigned"),
    leads: rows.length,
    medianFirstReplyMs: summary.medianFirstReplyMs,
    medianPickupMs: median(pickup),
    viewingsConfirmed: rows.filter((lead) => lead.viewingConfirmed).length,
    slaAlerts: rows.filter((lead) => lead.slaAlerted).length,
  };
}

function dayOutcome(day: string, rows: OutcomeLead[], now: Date): DayOutcome {
  const summary = deskMetrics(
    rows.map((lead) => ({
      status: lead.status,
      firstInboundAt: lead.firstInboundAt,
      firstReplyAt: lead.firstReplyAt,
      viewingBooked: lead.viewingConfirmed,
    })),
    now,
  );
  return {
    day,
    leads: rows.length,
    medianFirstReplyMs: summary.medianFirstReplyMs,
    viewingsRequested: rows.filter((lead) => lead.viewingRequested).length,
    viewingsConfirmed: rows.filter((lead) => lead.viewingConfirmed).length,
    slaAlerts: rows.filter((lead) => lead.slaAlerted).length,
  };
}

/** A positive cost per lead is the only deal-value input. Zero and blank are not provided. */
export function hasDealValue(costPerLeadAed: number | null | undefined): costPerLeadAed is number {
  return typeof costPerLeadAed === "number" && Number.isFinite(costPerLeadAed) && costPerLeadAed > 0;
}

/** leads × leaked share × cost per lead. Null when the workspace has not given a cost. */
export function leakageAed(
  leads: number,
  leakedPct: number,
  costPerLeadAed: number | null | undefined,
): number | null {
  if (!hasDealValue(costPerLeadAed)) return null;
  if (!Number.isFinite(leads) || leads < 0 || !Number.isFinite(leakedPct) || leakedPct < 0) return null;
  return leads * (leakedPct / 100) * costPerLeadAed;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Calendar days touched by the range, including both ends. A single day is 1. */
export function inclusiveRangeDays(from: Date, to: Date): number {
  const start = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const end = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.max(1, Math.round((end - start) / DAY_MS) + 1);
}

/** leads in the range ÷ days in the range × 30. */
export function leadsPerMonth(leads: number, rangeDays: number): number {
  const days = Number.isFinite(rangeDays) && rangeDays > 0 ? rangeDays : 1;
  if (!Number.isFinite(leads) || leads < 0) return 0;
  return (leads / days) * 30;
}

/**
 * Before leakage uses the stored monthly volume. After leakage uses the same
 * month length, so a short range is not compared with a full month of leads.
 * The result is AED per month.
 */
export function recoveredMonthlyAed(input: {
  beforeLeadsPerMonth: number | null;
  beforeUnansweredPct: number | null;
  afterLeads: number;
  afterLeakagePct: number;
  rangeDays: number;
  costPerLeadAed: number | null | undefined;
}): number | null {
  if (input.beforeLeadsPerMonth == null || input.beforeUnansweredPct == null) return null;
  const before = leakageAed(input.beforeLeadsPerMonth, input.beforeUnansweredPct, input.costPerLeadAed);
  const after = leakageAed(leadsPerMonth(input.afterLeads, input.rangeDays), input.afterLeakagePct, input.costPerLeadAed);
  if (before == null || after == null) return null;
  return Math.max(0, before - after);
}
