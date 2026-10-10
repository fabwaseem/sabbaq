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

const INVOICE_PLANS = ["starter", "growth", "scale", "enterprise"] as const;

/** Invoice-paid plan. Sets billing to active so go-live's paid-plan check passes. */
export function invoicePlan(
  plan: string,
  paidUntil: string,
  now = new Date(),
): { ok: true; data: { plan: Plan; llmMonthlyCapUsd: number | null; billingStatus: "active"; paidUntil: Date } } | { ok: false; error: "plan" | "paid_until" } {
  const key = plan.trim().toLowerCase();
  if (!(INVOICE_PLANS as readonly string[]).includes(key) || !isPlan(key)) return { ok: false, error: "plan" };
  const raw = paidUntil.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { ok: false, error: "paid_until" };
  const end = new Date(`${raw}T23:59:59.999Z`);
  if (Number.isNaN(end.getTime()) || end.getTime() <= now.getTime()) return { ok: false, error: "paid_until" };
  return { ok: true, data: { plan: key, llmMonthlyCapUsd: planLimits(key).llmMonthlyCapUsd, billingStatus: "active", paidUntil: end } };
}

/** Live clears a billing suspension too, so an invoice-paid workspace can actually send. */
export function modePatch(input: { mode: string; billingStatus: string | null; liveSince: Date | null; now: Date }):
  | { ok: true; data: { shadowMode: boolean; shadowForced?: boolean; liveSince?: Date } }
  | { ok: false; error: "mode" | "billing_inactive" } {
  if (input.mode === "shadow") return { ok: true, data: { shadowMode: true } };
  if (input.mode !== "live") return { ok: false, error: "mode" };
  if (input.billingStatus !== "active") return { ok: false, error: "billing_inactive" };
  return {
    ok: true,
    data: { shadowMode: false, shadowForced: false, ...(input.liveSince ? {} : { liveSince: input.now }) },
  };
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

const ONBOARDING_STEPS = ["profile", "team", "listings", "knowledge", "whatsapp", "billing", "golive"] as const;

export function resetOnboarding(completed: string[], step: string) {
  if (!(ONBOARDING_STEPS as readonly string[]).includes(step)) return { ok: false as const, error: "step" };
  return { ok: true as const, data: { currentStep: step, completed: completed.filter((item) => item !== step) } };
}

export function tokenReminderClear() {
  return { tokenReminderStage: null };
}
