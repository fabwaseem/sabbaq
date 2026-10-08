export interface LeadTiming {
  status: string;
  firstInboundAt: Date | null;
  firstReplyAt: Date | null;
  viewingBooked: boolean;
}

export interface DeskMetrics {
  leads: number;
  medianFirstReplyMs: number | null;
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

export function deskMetrics(leads: LeadTiming[]): DeskMetrics {
  const byStatus: Record<string, number> = {};
  const replyMs: number[] = [];
  let noReply = 0;
  let slow = 0;
  let underFive = 0;
  let withInbound = 0;
  let viewingsBooked = 0;
  for (const lead of leads) {
    byStatus[lead.status] = (byStatus[lead.status] ?? 0) + 1;
    if (lead.viewingBooked) viewingsBooked += 1;
    if (!lead.firstInboundAt) continue;
    withInbound += 1;
    if (!lead.firstReplyAt) {
      noReply += 1;
      slow += 1;
      continue;
    }
    const delta = lead.firstReplyAt.getTime() - lead.firstInboundAt.getTime();
    replyMs.push(delta);
    if (delta <= 5 * 60_000) underFive += 1;
    if (delta > 60 * 60_000) slow += 1;
  }
  const base = withInbound || 1;
  return {
    leads: leads.length,
    medianFirstReplyMs: median(replyMs),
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
  const base = deskMetrics(
    selected.map((lead) => ({
      status: lead.status,
      firstInboundAt: lead.firstInboundAt,
      firstReplyAt: lead.firstReplyAt,
      viewingBooked: lead.viewingConfirmed,
    })),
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
    agents: [...byAgent.entries()].map(([agentId, rows]) => agentOutcome(agentId, rows)),
    days: [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, rows]) => dayOutcome(day, rows)),
  };
}

export function leadLeakCsv(report: OutcomeReport): string {
  const lines = [
    ["metric", "value"],
    ["leads", String(report.leads)],
    ["median_first_reply_ms", report.medianFirstReplyMs == null ? "" : String(report.medianFirstReplyMs)],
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
  return lines.map((row) => row.map(csvCell).join(",")).join("\n") + "\n";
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

function agentOutcome(agentId: string, rows: OutcomeLead[]): AgentOutcome {
  const summary = deskMetrics(
    rows.map((lead) => ({
      status: lead.status,
      firstInboundAt: lead.firstInboundAt,
      firstReplyAt: lead.firstReplyAt,
      viewingBooked: lead.viewingConfirmed,
    })),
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

function dayOutcome(day: string, rows: OutcomeLead[]): DayOutcome {
  const summary = deskMetrics(
    rows.map((lead) => ({
      status: lead.status,
      firstInboundAt: lead.firstInboundAt,
      firstReplyAt: lead.firstReplyAt,
      viewingBooked: lead.viewingConfirmed,
    })),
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

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** leads × (no-reply share + slow share) × cost per lead. Shares are percents. */
export function leakageAed(
  leadsPerMonth: number,
  noReplyPct: number,
  slowPct: number,
  costPerLeadAed: number,
): number {
  return leadsPerMonth * ((noReplyPct + slowPct) / 100) * costPerLeadAed;
}
