import { describe, expect, it } from "vitest";
import { failingChecks, goLiveReport, onboardingView, type GoLiveFacts } from "../src";

const ready: GoLiveFacts = {
  emailVerified: true,
  termsAccepted: true,
  areas: 1,
  licenceNumber: true,
  licenceDeferred: false,
  activeAgents: 1,
  fallbackAgents: 1,
  managerPhone: true,
  approverPhone: true,
  whatsappReady: true,
  billingActive: true,
  billingStarted: true,
  listings: 3,
  missingPermits: 0,
  faqs: 1,
  logo: true,
};

describe("go-live checklist", () => {
  it("passes shadow and live when everything is set", () => {
    const report = goLiveReport(ready);
    expect(report.shadow.ready).toBe(true);
    expect(report.live.ready).toBe(true);
    expect(report.warnings).toEqual([]);
  });

  it("keeps a trial workspace in shadow", () => {
    const report = goLiveReport({ ...ready, billingActive: false });
    expect(report.shadow.ready).toBe(true);
    expect(failingChecks(report, "live")).toEqual(["billing"]);
    expect(report.shadow.rows.find((row) => row.check === "billing")).toEqual({ check: "billing", step: "billing", ok: true });
  });

  it("needs the trial started before shadow", () => {
    const report = goLiveReport({ ...ready, billingActive: false, billingStarted: false });
    expect(failingChecks(report, "shadow")).toEqual(["billing"]);
    expect(failingChecks(report, "live")).toEqual(["billing"]);
  });

  it("lets a deferred licence start shadow but not live", () => {
    const report = goLiveReport({ ...ready, licenceNumber: false, licenceDeferred: true });
    expect(report.shadow.ready).toBe(true);
    expect(failingChecks(report, "live")).toEqual(["licence"]);
    expect(failingChecks(goLiveReport({ ...ready, licenceNumber: false }), "shadow")).toEqual(["licence"]);
  });

  it("blocks both modes on a missing approver phone, with the step to fix it", () => {
    const report = goLiveReport({ ...ready, approverPhone: false });
    expect(failingChecks(report, "shadow")).toEqual(["approver_phone"]);
    expect(report.live.rows.find((row) => row.check === "approver_phone")).toEqual({ check: "approver_phone", step: "team", ok: false });
  });

  it("warns about listings, permits, knowledge, and logo without blocking", () => {
    const report = goLiveReport({ ...ready, listings: 0, faqs: 0, logo: false });
    expect(report.shadow.ready).toBe(true);
    expect(report.warnings.map((row) => row.warning)).toEqual(["no_listings", "no_knowledge", "no_logo"]);
    expect(goLiveReport({ ...ready, missingPermits: 2 }).warnings).toEqual([{ warning: "missing_permits", step: "listings", count: 2 }]);
  });

  it("finishes the onboarding view once shadow mode is started, even with billing open", () => {
    const view = onboardingView({ currentStep: "golive", completed: ["profile", "team", "whatsapp", "golive"], skipped: ["listings", "knowledge"], completedAt: "2026-10-09T10:00:00.000Z" });
    expect(view.nextStep).toBe("billing");
    expect(view.finished).toBe(true);
    expect(view.completedAt).toBe("2026-10-09T10:00:00.000Z");
    expect(onboardingView({ currentStep: "golive", completed: [], skipped: [], completedAt: "nope" }).completedAt).toBeNull();
  });
});
