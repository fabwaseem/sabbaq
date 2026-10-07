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

export type DurationLocale = "en" | "ar";

export interface DurationLabel {
  value: string;
  unit: string;
  text: string;
}

/**
 * One reply-time format for the hero, leak report, row chips, and badges.
 * Under 100ms is "<0.1 s". Under 10s keeps one decimal ("1.0 s" / "1.0 ث").
 * 10–59s is whole seconds. Under an hour is m:ss. Longer is "N min".
 */
export function formatReplyTime(ms: number, locale: DurationLocale = "en"): DurationLabel {
  const abs = Math.abs(ms);
  const second = locale === "ar" ? "ث" : "s";
  const minute = locale === "ar" ? "دقيقة" : "min";
  if (abs < 100) return { value: "<0.1", unit: second, text: `<0.1 ${second}` };
  if (abs < 10_000) {
    const value = (Math.round(abs / 100) / 10).toFixed(1);
    return { value, unit: second, text: `${value} ${second}` };
  }
  if (abs < 60_000) {
    const value = String(Math.round(abs / 1000));
    return { value, unit: second, text: `${value} ${second}` };
  }
  const totalSeconds = Math.round(abs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    const value = `${minutes}:${seconds.toString().padStart(2, "0")}`;
    return { value, unit: "", text: value };
  }
  const whole = String(Math.round(abs / 60_000));
  return { value: whole, unit: minute, text: `${whole} ${minute}` };
}

/** m:ss above a minute. Shorter reply times use formatReplyTime. Breached values keep a leading +. */
export function formatClock(ms: number | null | undefined, breached = false, locale: DurationLocale = "en"): string {
  if (ms == null || Number.isNaN(ms)) return "—";
  const text = formatReplyTime(Math.abs(ms), locale).text;
  return breached || ms < 0 ? `+${text}` : text;
}

export function formatSpeed(ms: number, locale: DurationLocale = "en"): string {
  return formatReplyTime(ms, locale).text;
}

export function formatDurationShort(ms: number, locale: DurationLocale = "en"): DurationLabel {
  return formatReplyTime(ms, locale);
}

/** Advance a snapshot clock. Finished durations stay put. */
export function tickSla(sla: { ms: number | null; mode: SlaMode }, now: number, fetchedAt: number): number | null {
  if (sla.ms == null) return null;
  const age = Math.max(0, now - fetchedAt);
  if (sla.mode === "up") return sla.ms + age;
  if (sla.mode === "down") return Math.max(0, sla.ms - age);
  return sla.ms;
}

export function formatReply(ms: number, locale: DurationLocale = "en"): string {
  return formatReplyTime(Math.abs(ms), locale).text;
}
