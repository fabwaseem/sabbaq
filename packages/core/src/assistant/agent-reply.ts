import { csvLine } from "../listings/csv";
import { contactStart, median, type OutcomeLead } from "../messaging/metrics";
import { isPortalSource } from "../messaging/portal-email";

/** Filters for the per-agent reply-time report. */
export const AGENT_REPORT_SOURCES = ["all", "whatsapp", "property_finder", "bayut", "dubizzle"] as const;

export type AgentReportSource = (typeof AGENT_REPORT_SOURCES)[number];

/** Four hours. The share inside this window is Sabbaq's own figure, not a Bayut score. */
export const BAYUT_WINDOW_MS = 4 * 60 * 60 * 1000;

const FIVE_MIN_MS = 5 * 60 * 1000;

export const AGENT_REPORT_NOTE =
  "Sabbaq's own figures. The 4-hour share is not Bayut Responsive Broker scoring. The response rate is not a Property Finder SuperAgent score.";

export interface AgentReplyQuery {
  from: Date | null;
  to: Date | null;
  source: AgentReportSource;
}

export interface AgentReplyRow {
  agentId: string;
  agentName: string;
  leads: number;
  replied: number;
  /** Leads with a contact-start clock. Denominator for the three rates. */
  clocked: number;
  medianFirstReplyMs: number | null;
  p90FirstReplyMs: number | null;
  underFiveMinPct: number | null;
  withinFourHoursPct: number | null;
  responseRatePct: number | null;
}

export interface AgentReplyReport {
  source: AgentReportSource;
  from: string | null;
  to: string | null;
  note: string;
  agents: AgentReplyRow[];
  totals: AgentReplyRow;
}

export function parseAgentReportSource(value: string | undefined | null): AgentReportSource | null {
  const raw = value?.trim() || "all";
  return (AGENT_REPORT_SOURCES as readonly string[]).includes(raw) ? (raw as AgentReportSource) : null;
}

/**
 * Per-agent first-reply report.
 * Median and p90 use answered replies only. Rates use every lead that has a contact start;
 * an unanswered lead is outside both windows and is not a response.
 * Totals are counted on the selected leads, not averaged from the agent rows.
 */
export function agentReplyReport(leads: OutcomeLead[], query: AgentReplyQuery): AgentReplyReport {
  const selected = leads.filter((lead) => matches(lead, query));
  const byAgent = new Map<string, OutcomeLead[]>();
  for (const lead of selected) {
    const key = lead.agentId?.trim() ? lead.agentId : "";
    byAgent.set(key, [...(byAgent.get(key) ?? []), lead]);
  }
  const agents = [...byAgent.entries()]
    .map(([agentId, rows]) => rowOf(agentId, nameOf(agentId, rows), rows))
    .sort((a, b) => {
      if (!a.agentId) return 1;
      if (!b.agentId) return -1;
      return a.agentName.localeCompare(b.agentName);
    });
  return {
    source: query.source,
    from: query.from?.toISOString() ?? null,
    to: query.to?.toISOString() ?? null,
    note: AGENT_REPORT_NOTE,
    agents,
    totals: rowOf("", "Total", selected),
  };
}

/** Nearest-rank percentile. Rank is ceil(p × n) − 1. */
export function percentileNearest(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[rank] ?? null;
}

export function agentReplyCsv(report: AgentReplyReport): string {
  const header = [
    "agent",
    "leads",
    "replied",
    "median_first_reply_ms",
    "p90_first_reply_ms",
    "under_five_min_pct",
    "within_four_hours_pct",
    "response_rate_pct",
  ];
  const lines = [
    csvLine(["note", report.note]),
    csvLine(header),
    ...report.agents.map((row) => csvLine(cells(row))),
    csvLine(cells(report.totals)),
  ];
  return `${lines.join("\n")}\n`;
}

function matches(lead: OutcomeLead, query: AgentReplyQuery): boolean {
  if (lead.isTest || lead.systemThread) return false;
  if (!sourceMatches(lead, query.source)) return false;
  const at = contactStart(lead) ?? lead.createdAt;
  if (query.from && at < query.from) return false;
  if (query.to && at > query.to) return false;
  return true;
}

function sourceMatches(lead: OutcomeLead, source: AgentReportSource): boolean {
  if (source === "all") return true;
  if (source === "whatsapp") return lead.channel === "whatsapp" && !isPortalSource(lead.source);
  return lead.source === source;
}

function nameOf(agentId: string, rows: OutcomeLead[]): string {
  if (!agentId) return "Unassigned";
  return rows.find((row) => row.agentName?.trim())?.agentName?.trim() || "Unassigned";
}

function rowOf(agentId: string, agentName: string, rows: OutcomeLead[]): AgentReplyRow {
  const deltas: number[] = [];
  let replied = 0;
  let clocked = 0;
  let underFive = 0;
  let withinFour = 0;
  for (const lead of rows) {
    const started = contactStart(lead);
    if (!started) continue;
    clocked += 1;
    if (!lead.firstReplyAt) continue;
    replied += 1;
    const delta = Math.max(0, lead.firstReplyAt.getTime() - started.getTime());
    deltas.push(delta);
    if (delta <= FIVE_MIN_MS) underFive += 1;
    if (delta <= BAYUT_WINDOW_MS) withinFour += 1;
  }
  const rate = (count: number) => (clocked ? (count / clocked) * 100 : null);
  return {
    agentId,
    agentName,
    leads: rows.length,
    replied,
    clocked,
    medianFirstReplyMs: median(deltas),
    p90FirstReplyMs: percentileNearest(deltas, 0.9),
    underFiveMinPct: rate(underFive),
    withinFourHoursPct: rate(withinFour),
    responseRatePct: rate(replied),
  };
}

function cells(row: AgentReplyRow): string[] {
  return [
    row.agentName,
    String(row.leads),
    String(row.replied),
    row.medianFirstReplyMs == null ? "" : String(row.medianFirstReplyMs),
    row.p90FirstReplyMs == null ? "" : String(row.p90FirstReplyMs),
    row.underFiveMinPct == null ? "" : String(row.underFiveMinPct),
    row.withinFourHoursPct == null ? "" : String(row.withinFourHoursPct),
    row.responseRatePct == null ? "" : String(row.responseRatePct),
  ];
}
