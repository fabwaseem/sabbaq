export type SlaState = "on-track" | "at-risk" | "breached" | "met" | "paused" | "live";
export type SlaMode = "up" | "down" | "still";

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

export function slaOf(lead: SlaInput): { state: SlaState; ms: number | null; mode: SlaMode } {
  if (lead.status === "lost") return { state: "paused", ms: null, mode: "still" };
  if (lead.slaAlertedAt) {
    if (lead.slaRemainingMs != null && lead.slaRemainingMs < 0) {
      return { state: "breached", ms: -lead.slaRemainingMs, mode: "up" };
    }
    const alertAt = new Date(lead.slaAlertedAt).getTime();
    const over = Number.isNaN(alertAt) ? 0 : Math.max(0, Date.now() - alertAt);
    return { state: "breached", ms: over, mode: "still" };
  }
  if (lead.agentAckAt || lead.status === "viewing_booked") {
    return { state: "met", ms: lead.firstReplyMs, mode: "still" };
  }
  if (lead.shadowMode && lead.status === "handed_off") return { state: "paused", ms: null, mode: "still" };
  if (lead.slaRemainingMs != null) {
    const windowMs = Math.max(1, lead.slaMinutes) * 60_000;
    if (lead.slaRemainingMs < 0) return { state: "breached", ms: -lead.slaRemainingMs, mode: "up" };
    if (lead.slaRemainingMs <= windowMs * 0.5 || lead.slaRemainingMs < 2 * 60_000) {
      return { state: "at-risk", ms: lead.slaRemainingMs, mode: "down" };
    }
    return { state: "on-track", ms: lead.slaRemainingMs, mode: "down" };
  }
  if (!lead.agent && lead.firstReplyMs == null) return { state: "live", ms: lead.waitingMs, mode: "up" };
  if (lead.firstReplyMs == null && lead.waitingMs != null) return { state: "live", ms: lead.waitingMs, mode: "up" };
  if (lead.firstReplyMs != null) return { state: "met", ms: lead.firstReplyMs, mode: "still" };
  return { state: "paused", ms: null, mode: "still" };
}

/** m:ss, Western digits, LTR. Breached values keep a leading +. */
export function formatClock(ms: number | null | undefined, breached = false): string {
  if (ms == null || Number.isNaN(ms)) return "—";
  const negative = breached || ms < 0;
  const abs = Math.abs(ms);
  if (!negative && abs < 1000) return "<1s";
  const total = Math.max(0, Math.floor(abs / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  const body = `${minutes}:${seconds.toString().padStart(2, "0")}`;
  return negative ? `+${body}` : body;
}

/** Under a minute reads as "1.1 s". Longer values read as "78 min". Shared by the inbox hero and the leak report. */
export function formatSpeed(ms: number): string {
  const part = formatDurationShort(ms);
  return `${part.value} ${part.unit}`;
}

/** Under a minute reads as "1.6 s". Longer values read as "1.5 min". */
export function formatDurationShort(ms: number): { value: string; unit: "s" | "min" } {
  const abs = Math.abs(ms);
  if (abs < 60_000) {
    const seconds = abs / 1000;
    if (seconds < 0.05) return { value: "<1", unit: "s" };
    const value = seconds < 10 ? (Math.round(seconds * 10) / 10).toFixed(1).replace(/\.0$/, "") : String(Math.round(seconds));
    return { value, unit: "s" };
  }
  const minutes = abs / 60_000;
  const value = minutes < 10 ? (Math.round(minutes * 10) / 10).toFixed(1).replace(/\.0$/, "") : String(Math.round(minutes));
  return { value, unit: "min" };
}

/** Advance a snapshot clock. Finished durations stay put. */
export function tickSla(sla: { ms: number | null; mode: SlaMode }, now: number, fetchedAt: number): number | null {
  if (sla.ms == null) return null;
  const age = Math.max(0, now - fetchedAt);
  if (sla.mode === "up") return sla.ms + age;
  if (sla.mode === "down") return Math.max(0, sla.ms - age);
  return sla.ms;
}

export function formatReply(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 1) return "<1s";
  if (seconds < 60) return `${seconds}s`;
  return formatClock(ms);
}
