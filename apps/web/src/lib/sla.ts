export type SlaState = "on-track" | "at-risk" | "breached" | "met" | "paused" | "live";

export interface SlaInput {
  status: string;
  agent: { name: string } | null;
  firstReplyMs: number | null;
  waitingMs: number | null;
  slaRemainingMs: number | null;
  slaAlertedAt: string | null;
  agentAckAt: string | null;
  shadowMode?: boolean;
  slaMinutes: number;
}

const RANK: Record<SlaState, number> = {
  breached: 0,
  live: 1,
  "at-risk": 2,
  "on-track": 3,
  met: 4,
  paused: 5,
};

export function slaRank(state: SlaState): number {
  return RANK[state];
}

export function slaOf(lead: SlaInput): { state: SlaState; ms: number | null } {
  if (lead.status === "lost") return { state: "paused", ms: null };
  if (lead.slaAlertedAt) {
    const over = lead.slaRemainingMs != null && lead.slaRemainingMs < 0 ? -lead.slaRemainingMs : null;
    return { state: "breached", ms: over };
  }
  if (lead.agentAckAt || lead.status === "viewing_booked") {
    return { state: "met", ms: lead.firstReplyMs };
  }
  if (lead.shadowMode && lead.status === "handed_off") return { state: "paused", ms: null };
  if (lead.slaRemainingMs != null) {
    const windowMs = Math.max(1, lead.slaMinutes) * 60_000;
    if (lead.slaRemainingMs < 0) return { state: "breached", ms: -lead.slaRemainingMs };
    if (lead.slaRemainingMs <= windowMs * 0.5 || lead.slaRemainingMs < 2 * 60_000) {
      return { state: "at-risk", ms: lead.slaRemainingMs };
    }
    return { state: "on-track", ms: lead.slaRemainingMs };
  }
  if (!lead.agent && lead.firstReplyMs == null) return { state: "live", ms: lead.waitingMs };
  if (lead.firstReplyMs == null && lead.waitingMs != null) return { state: "live", ms: lead.waitingMs };
  if (lead.firstReplyMs != null) return { state: "on-track", ms: lead.firstReplyMs };
  return { state: "paused", ms: null };
}

/** m:ss, Western digits, LTR. Breached values keep a leading +. */
export function formatClock(ms: number | null | undefined, breached = false): string {
  if (ms == null || Number.isNaN(ms)) return "—";
  const negative = breached || ms < 0;
  const total = Math.max(0, Math.floor(Math.abs(ms) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  const body = `${minutes}:${seconds.toString().padStart(2, "0")}`;
  return negative ? `+${body}` : body;
}

export function formatReply(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return formatClock(ms);
}
