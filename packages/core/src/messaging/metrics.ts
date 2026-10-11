import { csvLine } from "../listings/csv";
import { isPortalSource } from "./portal-email";

export interface LeadTiming {
  status: string;
  firstInboundAt: Date | null;
  firstReplyAt: Date | null;
  viewingBooked: boolean;
  /** Email receipt, when the lead has not opened a WhatsApp window yet. */
  contactStartedAt?: Date | null;
}

/** Earlier of the email receipt and the first WhatsApp inbound. */
export function contactStart(lead: { contactStartedAt?: Date | null; firstInboundAt?: Date | null }): Date | null {
  const times = [lead.contactStartedAt, lead.firstInboundAt].filter(
    (value): value is Date => value instanceof Date && !Number.isNaN(value.getTime()),
  );
  if (times.length === 0) return null;
  return new Date(Math.min(...times.map((value) => value.getTime())));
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
  const started = contactStart(lead);
  if (!started) return false;
  const end = lead.firstReplyAt ?? now;
  return end.getTime() - started.getTime() > LEAK_WINDOW_MS;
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
    const started = contactStart(lead);
    if (!started) continue;
    withInbound += 1;
    if (!lead.firstReplyAt) {
      noReply += 1;
      replyMs.push(UNANSWERED_MS);
      continue;
    }
    const delta = Math.max(0, lead.firstReplyAt.getTime() - started.getTime());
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
  /** Set for a portal email lead. The first-contact clock starts here. */
  contactStartedAt?: Date | null;
  /** property_finder, bayut, dubizzle, or unknown. Absent for a WhatsApp inbound. */
  source?: string | null;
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
  /** Leads whose source is a portal email, including the generic fallback. */
  portalEmailLeads: number;
  bySource: Record<string, number>;
}

/** Non-demo workspaces default to WhatsApp so simulator traffic stays out of the guarantee. */
export function defaultMetricsChannel(slug: string): MetricsChannel {
  return slug === "demo" ? "all" : "whatsapp";
}

export function selectOutcomeLeads<T extends OutcomeLead>(leads: T[], query: OutcomeQuery): T[] {
  return leads.filter((lead) => {
    if (lead.isTest || lead.systemThread) return false;
    if (query.channel !== "all" && lead.channel !== query.channel) return false;
    const at = contactStart(lead) ?? lead.createdAt;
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
      contactStartedAt: lead.contactStartedAt,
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
  const bySource: Record<string, number> = {};
  let portalEmailLeads = 0;
  for (const lead of selected) {
    if (lead.slaAlerted) slaAlerts += 1;
    if (lead.viewingRequested) viewingsRequested += 1;
    if (lead.viewingConfirmed) viewingsConfirmed += 1;
    if (lead.handedOffAt && lead.agentAckAt) {
      const delta = lead.agentAckAt.getTime() - lead.handedOffAt.getTime();
      if (delta >= 0) pickup.push(delta);
    }
    if (lead.handoffReason) handoffReasons[lead.handoffReason] = (handoffReasons[lead.handoffReason] ?? 0) + 1;
    if (lead.source) bySource[lead.source] = (bySource[lead.source] ?? 0) + 1;
    if (isPortalSource(lead.source)) portalEmailLeads += 1;
    const agentKey = lead.agentId ?? "";
    byAgent.set(agentKey, [...(byAgent.get(agentKey) ?? []), lead]);
    const day = dayKey(contactStart(lead) ?? lead.createdAt, query.timeZone);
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
    portalEmailLeads,
    bySource,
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
    [],
    ["portal_email_leads", String(report.portalEmailLeads)],
    ["source", "leads"],
    ...Object.entries(report.bySource).map(([source, count]) => [source, String(count)]),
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

function timingOf(lead: OutcomeLead): LeadTiming {
  return {
    status: lead.status,
    firstInboundAt: lead.firstInboundAt,
    firstReplyAt: lead.firstReplyAt,
    viewingBooked: lead.viewingConfirmed,
    contactStartedAt: lead.contactStartedAt,
  };
}

function agentOutcome(agentId: string, rows: OutcomeLead[], now: Date): AgentOutcome {
  const summary = deskMetrics(rows.map(timingOf), now);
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
  const summary = deskMetrics(rows.map(timingOf), now);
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

export interface WeeklyLead extends OutcomeLead {
  afterHours?: boolean;
  qualified?: boolean;
  optedOut?: boolean;
}

export interface ReportCount {
  numerator: number;
  denominator: number;
}

export const SPEED_LABEL_APPROVED = "time to approved reply";
export const SPEED_LABEL_FIRST_REPLY = "median first reply";

export interface WeeklyMedian {
  /** Strict median in milliseconds. Null when the sample is empty or the median lead is unanswered. */
  numerator: number | null;
  /** Leads with an inbound message, including unanswered ones. */
  denominator: number;
  unanswered: boolean;
}

export interface WeeklyClientReport {
  week: string;
  from: string;
  to: string;
  timeZone: string;
  shadowMode: boolean;
  speedLabel: typeof SPEED_LABEL_APPROVED | typeof SPEED_LABEL_FIRST_REPLY;
  leads: ReportCount;
  afterHoursLeads: ReportCount;
  replied: ReportCount;
  medianFirstReply: WeeklyMedian;
  underFiveMin: ReportCount;
  underFiveMinPct: number;
  qualified: ReportCount;
  viewingsRequested: ReportCount;
  viewingsConfirmed: ReportCount;
  handoffs: ReportCount;
  optedOut: ReportCount;
  leaked: ReportCount;
  /** Leads answered inside the 72-hour leak window. */
  recovered: ReportCount;
  leakagePct: number;
  portalEmailLeads: ReportCount;
  /** Distinct leads with an inbound message in the current Dubai calendar month. Display only. */
  conversationsThisMonth: number;
}

const WEEK_RE = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/;

/** ISO week of an instant in a timezone, `YYYY-Www`. */
export function isoWeekOf(date: Date, timeZone: string): string {
  const ymd = zonedYmd(date, timeZone);
  const iso = isoFromYmd(ymd.year, ymd.month, ymd.day);
  return formatWeek(iso.year, iso.week);
}

/**
 * Monday 00:00 through the last millisecond of Sunday, in the timezone.
 * `to` is inclusive, matching outcomeReport. Null when the week is not a real ISO week.
 */
export function isoWeekWindow(week: string, timeZone: string): { week: string; from: Date; to: Date } | null {
  const match = WEEK_RE.exec(week);
  if (!match) return null;
  const year = Number(match[1]);
  const weekNo = Number(match[2]);
  const monday = isoMonday(year, weekNo);
  if (!monday) return null;
  const check = isoFromYmd(monday.year, monday.month, monday.day);
  if (check.year !== year || check.week !== weekNo) return null;
  try {
    const from = zonedMidnight(monday.year, monday.month, monday.day, timeZone);
    const next = addCalendarDays(monday, 7);
    const end = zonedMidnight(next.year, next.month, next.day, timeZone);
    if (Number.isNaN(from.getTime()) || Number.isNaN(end.getTime()) || end.getTime() <= from.getTime()) return null;
    return { week: formatWeek(year, weekNo), from, to: new Date(end.getTime() - 1) };
  } catch {
    return null;
  }
}

export function weeklyClientReport(
  leads: WeeklyLead[],
  query: OutcomeQuery & { week: string },
  extras: { shadowMode: boolean; conversationsThisMonth: number },
): WeeklyClientReport {
  const outcome = outcomeReport(leads, query);
  const selected = selectOutcomeLeads(leads, query);
  const population = selected.length;
  let afterHours = 0;
  let qualified = 0;
  let optedOut = 0;
  let handoffs = 0;
  let withInbound = 0;
  let underFive = 0;
  let portalEmailLeads = 0;
  let recovered = 0;
  for (const lead of selected) {
    if (lead.afterHours) afterHours += 1;
    if (lead.qualified) qualified += 1;
    if (lead.optedOut) optedOut += 1;
    if (lead.handedOffAt) handoffs += 1;
    if (isPortalSource(lead.source)) portalEmailLeads += 1;
    const started = contactStart(lead);
    if (!started) continue;
    withInbound += 1;
    if (!lead.firstReplyAt) continue;
    const delta = Math.max(0, lead.firstReplyAt.getTime() - started.getTime());
    if (delta <= FIVE_MIN_MS) underFive += 1;
    if (delta <= LEAK_WINDOW_MS) recovered += 1;
  }
  const count = (numerator: number, denominator = population): ReportCount => ({ numerator, denominator });
  return {
    week: query.week,
    from: query.from?.toISOString() ?? "",
    to: query.to?.toISOString() ?? "",
    timeZone: query.timeZone,
    shadowMode: extras.shadowMode,
    speedLabel: extras.shadowMode ? SPEED_LABEL_APPROVED : SPEED_LABEL_FIRST_REPLY,
    leads: count(outcome.leads),
    afterHoursLeads: count(afterHours),
    replied: count(outcome.replied),
    medianFirstReply: {
      numerator: outcome.medianFirstReplyMs,
      denominator: withInbound,
      unanswered: outcome.medianIsUnanswered,
    },
    underFiveMin: { numerator: underFive, denominator: withInbound },
    underFiveMinPct: outcome.answeredUnderFiveMinPct,
    qualified: count(qualified),
    viewingsRequested: count(outcome.viewingsRequested),
    viewingsConfirmed: count(outcome.viewingsConfirmed),
    handoffs: count(handoffs),
    optedOut: count(optedOut),
    leaked: count(outcome.leaked),
    recovered: count(recovered),
    leakagePct: outcome.leakagePct,
    portalEmailLeads: count(portalEmailLeads),
    conversationsThisMonth: extras.conversationsThisMonth,
  };
}

export function weeklyReportCsv(report: WeeklyClientReport): string {
  const row = (metric: string, numerator: number | null, denominator: number | string) => [
    metric,
    numerator == null ? "" : String(numerator),
    String(denominator),
  ];
  const lines = [
    ["metric", "numerator", "denominator"],
    row("leads", report.leads.numerator, report.leads.denominator),
    row("after_hours_leads", report.afterHoursLeads.numerator, report.afterHoursLeads.denominator),
    row("replied", report.replied.numerator, report.replied.denominator),
    row("median_first_reply_ms", report.medianFirstReply.numerator, report.medianFirstReply.denominator),
    ["median_unanswered", report.medianFirstReply.unanswered ? "true" : "false", String(report.medianFirstReply.denominator)],
    row("under_five_min", report.underFiveMin.numerator, report.underFiveMin.denominator),
    row("qualified", report.qualified.numerator, report.qualified.denominator),
    row("viewings_requested", report.viewingsRequested.numerator, report.viewingsRequested.denominator),
    row("viewings_confirmed", report.viewingsConfirmed.numerator, report.viewingsConfirmed.denominator),
    row("handoffs", report.handoffs.numerator, report.handoffs.denominator),
    row("opted_out", report.optedOut.numerator, report.optedOut.denominator),
    row("leaked", report.leaked.numerator, report.leaked.denominator),
    row("recovered", report.recovered.numerator, report.recovered.denominator),
    row("portal_email_leads", report.portalEmailLeads.numerator, report.portalEmailLeads.denominator),
    row("conversations_this_month", report.conversationsThisMonth, ""),
    ["speed_label", report.speedLabel, ""],
    ["week", report.week, ""],
  ];
  return lines.map((line) => csvLine(line)).join("\n") + "\n";
}

function formatWeek(year: number, week: number): string {
  return `${year}-W${String(week).padStart(2, "0")}`;
}

function zonedYmd(date: Date, timeZone: string): { year: number; month: number; day: number } {
  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  const [year, month, day] = formatted.split("-").map(Number);
  return { year, month, day };
}

function isoFromYmd(year: number, month: number, day: number): { year: number; week: number } {
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const isoYear = date.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return { year: isoYear, week };
}

function isoMonday(isoYear: number, week: number): { year: number; month: number; day: number } | null {
  if (week < 1 || week > 53) return null;
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4Dow = jan4.getUTCDay() || 7;
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - (jan4Dow - 1) + (week - 1) * 7);
  return { year: monday.getUTCFullYear(), month: monday.getUTCMonth() + 1, day: monday.getUTCDate() };
}

function addCalendarDays(
  ymd: { year: number; month: number; day: number },
  days: number,
): { year: number; month: number; day: number } {
  const date = new Date(Date.UTC(ymd.year, ymd.month - 1, ymd.day));
  date.setUTCDate(date.getUTCDate() + days);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

function zonedMidnight(year: number, month: number, day: number, timeZone: string): Date {
  const utc = Date.UTC(year, month - 1, day, 0, 0, 0);
  const first = utc - zoneOffsetMs(new Date(utc), timeZone);
  return new Date(utc - zoneOffsetMs(new Date(first), timeZone));
}

function zoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  const asUtc = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day"),
    value("hour") % 24,
    value("minute"),
    value("second"),
  );
  return asUtc - date.getTime();
}
