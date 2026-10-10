import { isPlan, planLimits, type Plan } from "@sabbaq/core";

export function suspendPatch(): { shadowForced: true } {
  return { shadowForced: true };
}

export function resumePatch(): { shadowForced: false } {
  return { shadowForced: false };
}

export function extendTrial(input: { billingStatus: string | null; trialEndsAt: Date | null; days: number; now: Date }) {
  if (input.billingStatus !== "trialing") return { ok: false as const, error: "not_trialing" };
  if (!Number.isInteger(input.days) || input.days < 1 || input.days > 30) return { ok: false as const, error: "days" };
  const base = input.trialEndsAt && input.trialEndsAt.getTime() > input.now.getTime() ? input.trialEndsAt : input.now;
  return { ok: true as const, trialEndsAt: new Date(base.getTime() + input.days * 24 * 60 * 60 * 1000) };
}

export function planUpdate(plan: string): { ok: true; data: { plan: Plan; llmMonthlyCapUsd: number | null } } | { ok: false; error: "plan" } {
  if (!isPlan(plan)) return { ok: false, error: "plan" };
  return { ok: true, data: { plan, llmMonthlyCapUsd: planLimits(plan).llmMonthlyCapUsd } };
}

export function adminCreditRow(input: { workspaceId: string; amountUsd: number; reason: string; actorEmail: string }) {
  const reason = input.reason.trim();
  if (!Number.isFinite(input.amountUsd) || input.amountUsd === 0) return { ok: false as const, error: "amount" };
  if (!reason || reason.length > 200) return { ok: false as const, error: "reason" };
  return {
    ok: true as const,
    data: { workspaceId: input.workspaceId, amountUsd: input.amountUsd, reason, actorEmail: input.actorEmail },
  };
}
