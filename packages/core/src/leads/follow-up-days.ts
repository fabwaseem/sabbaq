import { dubaiQuietHours } from "../listings/slots";
import { serviceWindowIsOpen } from "./service-window";

export const FOLLOW_UP_DAYS = [1, 3, 7] as const;
export type FollowUpDay = (typeof FOLLOW_UP_DAYS)[number];

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Day 1 is 23 hours after the first inbound so an on-time send is still inside
 * the 24-hour service window (which closes 5 minutes early).
 */
export const FOLLOW_UP_OFFSET_MS: Record<FollowUpDay, number> = {
  1: 23 * HOUR_MS,
  3: 3 * DAY_MS,
  7: 7 * DAY_MS,
};

/** Day 1/3/7 follow-ups shipped here. Older open leads are not backfilled. */
export const FOLLOW_UP_DEPLOYED_AT = new Date("2026-10-10T22:15:58.000Z");

/** A day-7 send is due at 7 days, so the scan keeps one extra day of slack. */
export const FOLLOW_UP_MAX_AGE_MS = 8 * DAY_MS;

/** The later of the deploy instant and `now` minus 8 days. */
export function followUpCreatedCutoff(now = new Date(), deployedAt = FOLLOW_UP_DEPLOYED_AT): Date {
  const age = new Date(now.getTime() - FOLLOW_UP_MAX_AGE_MS);
  return age.getTime() > deployedAt.getTime() ? age : new Date(deployedAt.getTime());
}

export type FollowUpStopReason = "opt_out" | "handoff" | "closed" | "reply";

export interface FollowUpLead {
  followUpsStopped?: boolean | null;
  optedOut?: boolean | null;
  humanHeld?: boolean | null;
  handedOffAt?: Date | string | null;
  status?: string | null;
  firstInboundAt?: Date | string | null;
  firstReplyAt?: Date | string | null;
  lastInboundAt?: Date | string | null;
  followUp1At?: Date | string | null;
  followUp3At?: Date | string | null;
  followUp7At?: Date | string | null;
}

export type FollowUpPlan =
  | { action: "skip" }
  | { action: "stop"; reason: FollowUpStopReason }
  | { action: "wait"; day: FollowUpDay }
  | { action: "send"; day: FollowUpDay; delivery: "freeform" | "template"; claimDays: FollowUpDay[] };

function at(value: Date | string | null | undefined): number | null {
  if (value == null || value === "") return null;
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

function sentAt(lead: FollowUpLead, day: FollowUpDay): number | null {
  if (day === 1) return at(lead.followUp1At);
  if (day === 3) return at(lead.followUp3At);
  return at(lead.followUp7At);
}

/**
 * One follow-up per decision. A late scan sends only the latest day that is due
 * and claims the earlier days so the lead does not get three messages at once.
 * Day 1 is free-form while the service window is open. Every other send uses the
 * approved template. Quiet hours wait; they do not claim.
 */
export function planFollowUp(lead: FollowUpLead, now = new Date()): FollowUpPlan {
  if (lead.followUpsStopped) return { action: "skip" };
  if (lead.optedOut) return { action: "stop", reason: "opt_out" };
  const status = (lead.status ?? "").trim().toLowerCase();
  if (lead.humanHeld || at(lead.handedOffAt) != null || status === "handed_off") {
    return { action: "stop", reason: "handoff" };
  }
  if (status === "lost" || status === "closed") return { action: "stop", reason: "closed" };
  const opened = at(lead.firstInboundAt);
  if (opened == null) return { action: "skip" };
  const replied = at(lead.firstReplyAt);
  const inbound = at(lead.lastInboundAt);
  if (replied != null && inbound != null && inbound > replied) return { action: "stop", reason: "reply" };

  const nowMs = now.getTime();
  const due = FOLLOW_UP_DAYS.filter((day) => sentAt(lead, day) == null && nowMs >= opened + FOLLOW_UP_OFFSET_MS[day]);
  if (due.length === 0) {
    const next = FOLLOW_UP_DAYS.find((day) => sentAt(lead, day) == null);
    return next ? { action: "wait", day: next } : { action: "skip" };
  }
  const day = due[due.length - 1]!;
  if (dubaiQuietHours(now)) return { action: "wait", day };
  const lastTouch = new Date(inbound ?? opened);
  const freeform = day === 1 && serviceWindowIsOpen(lastTouch, nowMs);
  return {
    action: "send",
    day,
    delivery: freeform ? "freeform" : "template",
    claimDays: due,
  };
}

function clean(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Day-1 copy while the 24-hour window is still open. Later days use the approved template. */
export function followUpFreeform(
  language: "en" | "ar",
  details: { leadName?: string | null; agentName?: string | null; listing?: string | null },
): string {
  const lead = clean(details.leadName);
  const agent = clean(details.agentName);
  const listing = clean(details.listing);
  if (language === "ar") {
    const hello = lead ? `مرحباً ${lead}` : "مرحباً";
    const who = agent ? `يستطيع ${agent}` : "نستطيع";
    const what = listing ? ` متابعة ${listing}` : " المتابعة";
    return `${hello}، نود الاطمئنان عليكم. ${who}${what} متى ما ناسبكم. ردّوا هنا إذا أردتم الاستمرار.`;
  }
  const hello = lead ? `Hello ${lead}` : "Hello";
  const who = agent ? `${agent} can` : "We can";
  const what = listing ? ` continue with ${listing}` : " continue";
  return `${hello}, just checking in. ${who}${what} whenever you are ready. Reply here if you would like to continue.`;
}
