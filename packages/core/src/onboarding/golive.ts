import type { OnboardingStep } from "./onboarding";

export type GoLiveMode = "shadow" | "live";

export const GO_LIVE_CHECKS = [
  "email_verified",
  "terms_accepted",
  "area",
  "licence",
  "agent",
  "fallback",
  "manager_phone",
  "approver_phone",
  "whatsapp",
  "billing",
] as const;

export type GoLiveCheck = (typeof GO_LIVE_CHECKS)[number];

export const GO_LIVE_WARNINGS = ["no_listings", "missing_permits", "no_knowledge", "no_logo"] as const;

export type GoLiveWarning = (typeof GO_LIVE_WARNINGS)[number];

/** Where the owner fixes each row. `account` is the sign-up and legal screens, not a wizard step. */
export const GO_LIVE_CHECK_STEP: Record<GoLiveCheck, OnboardingStep | "account"> = {
  email_verified: "account",
  terms_accepted: "account",
  area: "profile",
  licence: "profile",
  agent: "team",
  fallback: "team",
  manager_phone: "team",
  approver_phone: "team",
  whatsapp: "whatsapp",
  billing: "billing",
};

export const GO_LIVE_WARNING_STEP: Record<GoLiveWarning, OnboardingStep> = {
  no_listings: "listings",
  missing_permits: "listings",
  no_knowledge: "knowledge",
  no_logo: "profile",
};

export interface GoLiveFacts {
  emailVerified: boolean;
  termsAccepted: boolean;
  areas: number;
  licenceNumber: boolean;
  licenceDeferred: boolean;
  activeAgents: number;
  fallbackAgents: number;
  managerPhone: boolean;
  approverPhone: boolean;
  whatsappReady: boolean;
  /** A paid subscription. Trial and past-due stay in shadow. */
  billingActive: boolean;
  /** The shadow trial or a subscription has started. Enough for shadow, not for live. */
  billingStarted: boolean;
  listings: number;
  missingPermits: number;
  faqs: number;
  logo: boolean;
}

export interface GoLiveRow {
  check: GoLiveCheck;
  step: OnboardingStep | "account";
  ok: boolean;
}

export interface GoLiveReport {
  shadow: { ready: boolean; rows: GoLiveRow[] };
  live: { ready: boolean; rows: GoLiveRow[] };
  warnings: Array<{ warning: GoLiveWarning; step: OnboardingStep; count?: number }>;
}

/** A started trial and a deferred licence are enough for shadow. Live needs a paid plan and a real licence. */
const SHADOW_CHECKS: ReadonlySet<GoLiveCheck> = new Set(GO_LIVE_CHECKS);

function passes(check: GoLiveCheck, facts: GoLiveFacts, mode: GoLiveMode): boolean {
  switch (check) {
    case "email_verified":
      return facts.emailVerified;
    case "terms_accepted":
      return facts.termsAccepted;
    case "area":
      return facts.areas > 0;
    case "licence":
      return facts.licenceNumber || (mode === "shadow" && facts.licenceDeferred);
    case "agent":
      return facts.activeAgents > 0;
    case "fallback":
      return facts.fallbackAgents > 0;
    case "manager_phone":
      return facts.managerPhone;
    case "approver_phone":
      return facts.approverPhone;
    case "whatsapp":
      return facts.whatsappReady;
    case "billing":
      return facts.billingActive || (mode === "shadow" && facts.billingStarted);
  }
}

function rowsFor(facts: GoLiveFacts, mode: GoLiveMode): { ready: boolean; rows: GoLiveRow[] } {
  const rows = GO_LIVE_CHECKS.filter((check) => mode === "live" || SHADOW_CHECKS.has(check)).map((check) => ({
    check,
    step: GO_LIVE_CHECK_STEP[check],
    ok: passes(check, facts, mode),
  }));
  return { ready: rows.every((row) => row.ok), rows };
}

export function goLiveReport(facts: GoLiveFacts): GoLiveReport {
  const warnings: GoLiveReport["warnings"] = [];
  if (facts.listings === 0) warnings.push({ warning: "no_listings", step: "listings" });
  else if (facts.missingPermits > 0) warnings.push({ warning: "missing_permits", step: "listings", count: facts.missingPermits });
  if (facts.faqs === 0) warnings.push({ warning: "no_knowledge", step: "knowledge" });
  // Logo upload is still "coming soon", so a missing logo is not a checklist row.
  return { shadow: rowsFor(facts, "shadow"), live: rowsFor(facts, "live"), warnings };
}

export function failingChecks(report: GoLiveReport, mode: GoLiveMode): GoLiveCheck[] {
  return report[mode].rows.filter((row) => !row.ok).map((row) => row.check);
}
