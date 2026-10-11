export const ONBOARDING_STEPS = ["profile", "team", "listings", "knowledge", "whatsapp", "billing", "golive"] as const;

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/** Only these may be skipped, and only by the owner. Everything else blocks go-live until done. */
export const SKIPPABLE_STEPS: ReadonlySet<OnboardingStep> = new Set(["listings", "knowledge"]);

export type OnboardingStepStatus = "done" | "skipped" | "open";

export interface OnboardingChecklistItem {
  step: OnboardingStep;
  status: OnboardingStepStatus;
  required: boolean;
}

export interface OnboardingView {
  currentStep: OnboardingStep;
  completed: OnboardingStep[];
  skipped: OnboardingStep[];
  /** True for a workspace that existed before the wizard: show a review checklist, never force the wizard. */
  review: boolean;
  checklist: OnboardingChecklistItem[];
  /** First required step that is neither done nor skipped, or null when every step is closed. */
  nextStep: OnboardingStep | null;
  /** ISO time the owner started shadow mode from the go-live step. */
  completedAt: string | null;
  /** Shadow mode was started, or every required step is closed. */
  finished: boolean;
}

export function isOnboardingStep(value: unknown): value is OnboardingStep {
  return typeof value === "string" && (ONBOARDING_STEPS as readonly string[]).includes(value);
}

/** Drops unknown ids and duplicates, keeps wizard order. */
export function onboardingSteps(values: unknown): OnboardingStep[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set(values.filter(isOnboardingStep));
  return ONBOARDING_STEPS.filter((step) => seen.has(step));
}

export function stepAfter(step: OnboardingStep): OnboardingStep {
  const index = ONBOARDING_STEPS.indexOf(step);
  return ONBOARDING_STEPS[Math.min(index + 1, ONBOARDING_STEPS.length - 1)];
}

export function onboardingView(input: {
  currentStep: unknown;
  completed: unknown;
  skipped: unknown;
  review?: boolean;
  completedAt?: Date | string | null;
}): OnboardingView {
  const completed = onboardingSteps(input.completed);
  const done = new Set(completed);
  const skipped = onboardingSteps(input.skipped).filter((step) => SKIPPABLE_STEPS.has(step) && !done.has(step));
  const skippedSet = new Set(skipped);
  const checklist = ONBOARDING_STEPS.map((step) => ({
    step,
    status: done.has(step) ? ("done" as const) : skippedSet.has(step) ? ("skipped" as const) : ("open" as const),
    required: !SKIPPABLE_STEPS.has(step),
  }));
  const open = checklist.find((item) => item.status === "open");
  const at = input.completedAt ? new Date(input.completedAt) : null;
  const completedAt = at && !Number.isNaN(at.getTime()) ? at.toISOString() : null;
  return {
    currentStep: isOnboardingStep(input.currentStep) ? input.currentStep : "profile",
    completed,
    skipped,
    review: input.review === true,
    checklist,
    nextStep: open?.step ?? null,
    completedAt,
    finished: completedAt !== null || !open,
  };
}
