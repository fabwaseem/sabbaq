import type { OnboardingStep, OnboardingView } from "@sabbaq/core";

export const WIZARD_STEPS: readonly OnboardingStep[] = ["profile", "team", "listings", "knowledge", "whatsapp", "billing", "golive"];

export const WIZARD_SKIPPABLE: ReadonlySet<OnboardingStep> = new Set(["listings", "knowledge"]);

export const ONBOARDING_ERROR_CODES = [
  "unknown_step",
  "step_required",
  "handoff_confirm_required",
  "area_required",
  "agent_required",
  "fallback_required",
  "manager_phone_required",
  "approver_phone_required",
  "listing_required",
  "knowledge_required",
  "whatsapp_required",
  "step_unavailable",
  "forbidden",
  "generic",
] as const;

export type OnboardingErrorCode = (typeof ONBOARDING_ERROR_CODES)[number];

export function wizardStep(value: unknown): OnboardingStep | null {
  return typeof value === "string" && (WIZARD_STEPS as readonly string[]).includes(value) ? (value as OnboardingStep) : null;
}

export function stepHref(step: OnboardingStep): string {
  return `/onboarding/${step}`;
}

/** Where each step's fields can be edited until the step gets its own form. */
export function stepEditHref(step: OnboardingStep): string | null {
  if (step === "profile") return "/settings";
  if (step === "team") return "/settings#agents";
  if (step === "listings") return "/settings#listings";
  if (step === "knowledge") return "/settings#faqs";
  if (step === "whatsapp") return "/settings#whatsapp";
  return null;
}

export function onboardingErrorCode(status: number, payload: unknown): OnboardingErrorCode {
  if (status === 403) return "forbidden";
  const code = payload && typeof payload === "object" ? (payload as { code?: unknown }).code : undefined;
  if (typeof code === "string" && (ONBOARDING_ERROR_CODES as readonly string[]).includes(code)) return code as OnboardingErrorCode;
  return "generic";
}

/**
 * The inbox card shows until every required step is done or skipped.
 * Agents cannot act on setup, so they never see it.
 */
export function checklistVisible(view: Pick<OnboardingView, "finished"> | null | undefined, canEdit: boolean): boolean {
  if (!view || !canEdit) return false;
  return !view.finished;
}

export function stepIndex(step: OnboardingStep): number {
  return WIZARD_STEPS.indexOf(step);
}

export function neighbourSteps(step: OnboardingStep): { previous: OnboardingStep | null; next: OnboardingStep | null } {
  const index = stepIndex(step);
  return {
    previous: index > 0 ? WIZARD_STEPS[index - 1] : null,
    next: index >= 0 && index < WIZARD_STEPS.length - 1 ? WIZARD_STEPS[index + 1] : null,
  };
}
