import type { OnboardingStep, OnboardingView } from "@sabbaq/core";

export const WIZARD_STEPS: readonly OnboardingStep[] = ["profile", "team", "listings", "knowledge", "whatsapp", "billing", "golive"];

export const WIZARD_SKIPPABLE: ReadonlySet<OnboardingStep> = new Set(["listings", "knowledge"]);

export const ONBOARDING_ERROR_CODES = [
  "unknown_step",
  "step_required",
  "handoff_confirm_required",
  "area_required",
  "licence_required",
  "invalid_licence",
  "invalid_date",
  "too_many_dates",
  "invalid_hours",
  "invalid_languages",
  "invalid_name",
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

/** The API's `field` (for example `businessHours.mon`) reduced to the form section that shows the message. */
export function errorField(field: unknown): string | null {
  if (typeof field !== "string" || !field) return null;
  return field.split(".")[0] ?? null;
}

export function errorDay(field: unknown): string | null {
  if (typeof field !== "string") return null;
  const [head, day] = field.split(".");
  return head === "businessHours" && day ? day : null;
}

/** Mirrors the API: whitespace removed, 4 to 20 digits. Empty clears. */
export function licenceInput(value: string): { digits: string; valid: boolean } {
  const digits = value.replace(/\s+/g, "");
  return { digits, valid: digits === "" || /^\d{4,20}$/.test(digits) };
}

export interface AreaInput {
  name: string;
  nameAr?: string;
  aliases?: string[];
}

/** Adds an area unless one with the same name (any case) exists. */
export function withArea(areas: readonly AreaInput[], name: string, nameAr?: string): AreaInput[] {
  const clean = name.trim().replace(/\s+/g, " ").slice(0, 80);
  if (!clean) return [...areas];
  if (areas.some((area) => area.name.trim().toLowerCase() === clean.toLowerCase())) return [...areas];
  const arabic = nameAr?.trim().slice(0, 80);
  return [...areas, arabic ? { name: clean, nameAr: arabic, aliases: [] } : { name: clean, aliases: [] }];
}

export function withHoliday(dates: readonly string[], value: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return [...dates];
  return [...new Set([...dates, value])].sort();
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
