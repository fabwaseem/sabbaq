import type { LeadStatus } from "../shared/types";

/** New workspaces and turns that do not pass a number. Existing rows keep their stored value. */
export const DEFAULT_SLA_MINUTES = 5;

export function slaDue(input: {
  status: LeadStatus;
  handedOffAt: Date | null;
  agentAckAt: Date | null;
  slaAlertedAt: Date | null;
  slaMinutes: number;
  now: Date;
}): boolean {
  if (!input.handedOffAt || input.agentAckAt || input.slaAlertedAt) return false;
  if (input.status === "lost" || input.status === "new") return false;
  const elapsedMs = input.now.getTime() - input.handedOffAt.getTime();
  return elapsedMs >= input.slaMinutes * 60_000;
}

export function slaRemainingMs(input: {
  handedOffAt: Date | null;
  agentAckAt: Date | null;
  slaAlertedAt: Date | null;
  slaMinutes: number;
  now: Date;
}): number | null {
  if (!input.handedOffAt || input.agentAckAt || input.slaAlertedAt) return null;
  const due = input.handedOffAt.getTime() + input.slaMinutes * 60_000;
  return due - input.now.getTime();
}
