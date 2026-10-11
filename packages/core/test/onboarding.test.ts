import { describe, expect, it } from "vitest";
import { isOnboardingStep, onboardingSteps, onboardingView, stepAfter } from "../src/onboarding/onboarding";

describe("onboarding steps", () => {
  it("knows the seven step ids and nothing else", () => {
    expect(isOnboardingStep("profile")).toBe(true);
    expect(isOnboardingStep("golive")).toBe(true);
    expect(isOnboardingStep("Profile")).toBe(false);
    expect(isOnboardingStep("__proto__")).toBe(false);
    expect(isOnboardingStep(3)).toBe(false);
  });

  it("cleans stored arrays into wizard order", () => {
    expect(onboardingSteps(["team", "bogus", "profile", "team"])).toEqual(["profile", "team"]);
    expect(onboardingSteps("profile")).toEqual([]);
  });

  it("moves forward and stops at go-live", () => {
    expect(stepAfter("profile")).toBe("team");
    expect(stepAfter("golive")).toBe("golive");
  });

  it("a new workspace opens on profile with every step open", () => {
    const view = onboardingView({ currentStep: undefined, completed: [], skipped: [] });
    expect(view.currentStep).toBe("profile");
    expect(view.nextStep).toBe("profile");
    expect(view.finished).toBe(false);
    expect(view.checklist.filter((item) => item.required).map((item) => item.step)).toEqual([
      "profile",
      "team",
      "whatsapp",
      "billing",
      "golive",
    ]);
  });

  it("ignores a stored skip on a required step and a skip of a step already done", () => {
    const view = onboardingView({ currentStep: "team", completed: ["listings"], skipped: ["team", "listings", "knowledge"] });
    expect(view.skipped).toEqual(["knowledge"]);
    expect(view.checklist.find((item) => item.step === "team")?.status).toBe("open");
    expect(view.checklist.find((item) => item.step === "listings")?.status).toBe("done");
  });

  it("finishes when every step is done or skipped", () => {
    const view = onboardingView({
      currentStep: "golive",
      completed: ["profile", "team", "whatsapp", "billing", "golive"],
      skipped: ["listings", "knowledge"],
      review: true,
    });
    expect(view.finished).toBe(true);
    expect(view.nextStep).toBeNull();
    expect(view.review).toBe(true);
  });
});
