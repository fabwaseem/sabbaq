import assert from "node:assert/strict";
import test from "node:test";
import {
  WIZARD_STEPS,
  checklistVisible,
  neighbourSteps,
  onboardingErrorCode,
  stepEditHref,
  stepHref,
  wizardStep,
} from "./src/lib/onboarding.ts";

test("only the seven wizard ids become routes", () => {
  assert.equal(WIZARD_STEPS.length, 7);
  assert.equal(wizardStep("team"), "team");
  assert.equal(wizardStep("Team"), null);
  assert.equal(wizardStep("../settings"), null);
  assert.equal(wizardStep(undefined), null);
  assert.equal(stepHref("golive"), "/onboarding/golive");
});

test("previous and next stop at the ends", () => {
  assert.deepEqual(neighbourSteps("profile"), { previous: null, next: "team" });
  assert.deepEqual(neighbourSteps("listings"), { previous: "team", next: "knowledge" });
  assert.deepEqual(neighbourSteps("golive"), { previous: "billing", next: null });
});

test("steps without a form yet link to the settings section that holds their fields", () => {
  assert.equal(stepEditHref("team"), "/settings#agents");
  assert.equal(stepEditHref("whatsapp"), "/settings#whatsapp");
  assert.equal(stepEditHref("billing"), null);
});

test("API failures become known codes", () => {
  assert.equal(onboardingErrorCode(400, { code: "fallback_required", field: "fallback" }), "fallback_required");
  assert.equal(onboardingErrorCode(400, { code: "something_new" }), "generic");
  assert.equal(onboardingErrorCode(403, { code: "area_required" }), "forbidden");
  assert.equal(onboardingErrorCode(500, null), "generic");
});

test("the inbox checklist hides for agents and once setup is finished", () => {
  assert.equal(checklistVisible({ finished: false }, true), true);
  assert.equal(checklistVisible({ finished: false }, false), false);
  assert.equal(checklistVisible({ finished: true }, true), false);
  assert.equal(checklistVisible(null, true), false);
});
