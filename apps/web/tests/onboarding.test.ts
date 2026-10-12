import assert from "node:assert/strict";
import test from "node:test";
import {
  WIZARD_STEPS,
  checklistVisible,
  inboxEmpty,
  errorDay,
  errorField,
  errorRow,
  FAQ_EXAMPLES,
  fill,
  GO_LIVE_CHECK_IDS,
  goLiveFixHref,
  goLiveMissing,
  isoDay,
  LISTING_TEMPLATE_CSV,
  licenceInput,
  missingPermits,
  nameHint,
  pluralLine,
  permitState,
  slaInput,
  wholeNumber,
  withPhrase,
  neighbourSteps,
  withArea,
  withHoliday,
  apiErrorRecord,
  apiErrorText,
  approverMatchesManager,
  onboardingErrorCode,
  teamSaveIssue,
  stepEditHref,
  stepHref,
  wizardStep,
  onboardingRedirectPath,
  knowledgeFileProblem,
  knowledgeLimitField,
  sourceFailureKey,
  sourcesBusy,
  signupDetail,
  templateProgress,
  whatsappAttention,
  whatsappReady,
  billingAttention,
} from "../src/lib/onboarding.ts";

test("signup failures keep their code, and only Meta-side ones carry Meta's redacted reason", () => {
  for (const code of ["encryption_required", "number_taken", "waba_taken", "pin_mismatch", "code_exchange_failed", "subscribe_failed", "signup_unavailable"]) {
    assert.equal(onboardingErrorCode(code === "encryption_required" || code === "signup_unavailable" ? 503 : 400, { code }), code);
  }
  assert.equal(onboardingErrorCode(403, { code: "email_unverified" }), "email_unverified");
  assert.equal(onboardingErrorCode(403, { code: "number_taken" }), "forbidden");
  assert.equal(onboardingErrorCode(403, { code: "plan_limit", field: "numbers", limit: 1 }), "plan_limit");
  for (const code of ["label_required", "label_taken", "invalid_label", "signup_conflict"]) {
    assert.equal(onboardingErrorCode(code === "signup_conflict" ? 409 : 400, { code }), code);
  }
  assert.equal(onboardingErrorCode(404, { code: "number_unknown" }), "number_unknown");

  assert.equal(
    signupDetail("code_exchange_failed", "Meta did not exchange the signup code: Code expired, EAAsecret123 and Bearer abc.def"),
    "Code expired, [redacted] and Bearer [redacted]",
  );
  assert.equal(signupDetail("subscribe_failed", "Meta would not send webhooks: bad access_token=xyz&x=1"), "bad access_token=[redacted]&x=1");
  assert.equal(signupDetail("code_exchange_failed", "Meta did not exchange the signup code: HTTP 400"), null);
  assert.equal(signupDetail("number_taken", "That WhatsApp number is already connected to another workspace"), null);
  assert.equal(signupDetail("register_failed", undefined), null);
  assert.ok((signupDetail("register_failed", `x: ${"a".repeat(500)}`) ?? "").length <= 240);
});

test("template progress counts approved defaults and the ones never stored", () => {
  const defaults = [
    { name: "a", language: "en" },
    { name: "a", language: "ar" },
    { name: "b", language: "en" },
  ];
  assert.deepEqual(templateProgress([], defaults), { approved: 0, total: 3, missing: 3 });
  assert.deepEqual(
    templateProgress(
      [
        { name: "a", language: "en", status: "approved" },
        { name: "a", language: "ar", status: "PENDING" },
        { name: "custom", language: "en", status: "APPROVED" },
      ],
      defaults,
    ),
    { approved: 1, total: 3, missing: 1 },
  );
});

test("the WhatsApp step is ready only on an ok or expiring token", () => {
  assert.equal(whatsappReady({ connected: true, tokenStatus: "ok" }), true);
  assert.equal(whatsappReady({ connected: true, tokenStatus: "expiring" }), true);
  assert.equal(whatsappReady({ connected: true, tokenStatus: "expired" }), false);
  assert.equal(whatsappReady({ connected: true, tokenStatus: "invalid" }), false);
  assert.equal(whatsappReady({ connected: false, tokenStatus: "missing" }), false);
  assert.equal(whatsappReady(null), false);
});

test("the WhatsApp banner picks a broken number over an expiring one and names it only when there are several", () => {
  assert.equal(whatsappAttention(null), null);
  assert.equal(whatsappAttention([{ tokenStatus: "ok", daysLeft: 50 }]), null);
  assert.deepEqual(whatsappAttention([{ tokenStatus: "expiring", daysLeft: 6, label: "Sales" }]), { state: "expiring", number: null, daysLeft: 6 });
  assert.deepEqual(
    whatsappAttention([
      { tokenStatus: "expiring", daysLeft: 9, label: "Sales" },
      { tokenStatus: "expiring", daysLeft: 4, label: "Leasing" },
    ]),
    { state: "expiring", number: "Leasing", daysLeft: 4 },
  );
  assert.deepEqual(
    whatsappAttention([
      { tokenStatus: "expiring", daysLeft: 2, label: "Sales" },
      { tokenStatus: "invalid", daysLeft: null, label: null, displayNumber: "+971 50 111" },
    ]),
    { state: "broken", number: "+971 50 111", daysLeft: null },
  );
  assert.equal(whatsappAttention([{ tokenStatus: "expired", daysLeft: -2 }])?.state, "broken");
});

test("the billing banner gives the grace deadline, then says replies are drafts", () => {
  assert.equal(billingAttention(null), null);
  assert.equal(billingAttention({ status: "active" }), null);
  assert.equal(billingAttention({ status: "trialing", shadowForced: false }), null);
  const grace = billingAttention({ status: "past_due", shadowForced: false, pastDueSince: "2026-11-01T00:00:00.000Z" });
  assert.equal(grace?.kind, "grace");
  assert.equal(grace?.kind === "grace" ? grace.until.toISOString() : "", "2026-11-04T00:00:00.000Z");
  assert.deepEqual(billingAttention({ status: "past_due", shadowForced: true, pastDueSince: "2026-11-01T00:00:00.000Z" }), { kind: "forced" });
  assert.deepEqual(billingAttention({ status: "paused" }), { kind: "forced" });
});

test("knowledge files are checked by name and size before the upload starts", () => {
  assert.equal(knowledgeFileProblem({ name: "Brochure.PDF", size: 1024 }), null);
  assert.equal(knowledgeFileProblem({ name: "fees.docx", size: 20 * 1024 * 1024 }), null);
  assert.equal(knowledgeFileProblem({ name: "fees.doc", size: 10 }), "unsupported_file");
  assert.equal(knowledgeFileProblem({ name: "photo.png", size: 10 }), "unsupported_file");
  assert.equal(knowledgeFileProblem({ name: "big.pdf", size: 20 * 1024 * 1024 + 1 }), "file_too_large");
});

test("upload and note error codes keep their meaning instead of becoming generic", () => {
  for (const code of ["unsupported_file", "too_many_pages", "no_text_found", "duplicate_file", "uploads_unavailable", "text_too_long"]) {
    assert.equal(onboardingErrorCode(400, { code }), code);
  }
  assert.equal(onboardingErrorCode(402, { code: "plan_limit", field: "filePages" }), "plan_limit");
  assert.equal(knowledgeLimitField("filePages"), "filePages");
  assert.equal(knowledgeLimitField("sources"), "sources");
  assert.equal(knowledgeLimitField("agents"), null);
  assert.equal(knowledgeLimitField(null), null);
});

test("source failures map stored codes and sentences, unknown ones fall back", () => {
  const known = ["no_text_found", "plan_limit", "object_missing"] as const;
  assert.equal(sourceFailureKey("No text found", known), "no_text_found");
  assert.equal(sourceFailureKey("plan_limit", known), "plan_limit");
  assert.equal(sourceFailureKey("OpenAI 500: upstream", known), "generic");
  assert.equal(sourceFailureKey(null, known), "generic");
  assert.equal(sourcesBusy([{ status: "ready" }, { status: "error" }]), false);
  assert.equal(sourcesBusy([{ status: "ready" }, { status: "syncing" }]), true);
  assert.equal(sourcesBusy([{ status: "queued" }]), true);
});

test("the desk sends an owner with a required step still open into the standalone wizard", () => {
  const steps = ["profile", "team", "listings", "knowledge", "whatsapp", "billing", "golive"] as const;
  const view = (input: { current: (typeof steps)[number]; done?: string[]; skipped?: string[]; review?: boolean; finished?: boolean }) => ({
    review: input.review === true,
    finished: input.finished === true,
    currentStep: input.current,
    checklist: steps.map((step) => ({
      step,
      status: (input.done ?? []).includes(step) ? ("done" as const) : (input.skipped ?? []).includes(step) ? ("skipped" as const) : ("open" as const),
      required: step !== "listings" && step !== "knowledge",
    })),
  });
  const owner = { superadmin: false, role: "owner" as const, impersonating: false };
  assert.equal(onboardingRedirectPath({ ...owner, superadmin: true, view: view({ current: "profile" }) }), null);
  assert.equal(onboardingRedirectPath({ ...owner, impersonating: true, view: view({ current: "profile" }) }), null);
  assert.equal(onboardingRedirectPath({ superadmin: false, role: "agent", view: view({ current: "profile" }) }), null);
  assert.equal(onboardingRedirectPath({ superadmin: false, role: "manager", view: view({ current: "profile" }) }), null);
  assert.equal(onboardingRedirectPath({ ...owner, view: view({ current: "profile", review: true }) }), null);
  assert.equal(onboardingRedirectPath({ ...owner, view: view({ current: "golive", finished: true }) }), null);
  assert.equal(onboardingRedirectPath({ ...owner, view: null }), null);
  assert.equal(onboardingRedirectPath({ ...owner, view: view({ current: "profile" }) }), "/onboarding/profile");
  assert.equal(onboardingRedirectPath({ ...owner, view: view({ current: "team" }) }), "/onboarding/team");
  assert.equal(onboardingRedirectPath({ ...owner, view: view({ current: "listings" }) }), "/onboarding/listings");
  assert.equal(
    onboardingRedirectPath({
      ...owner,
      view: view({ current: "profile", done: ["profile", "team", "whatsapp", "billing", "golive"] }),
    }),
    null,
  );
  assert.equal(
    onboardingRedirectPath({
      ...owner,
      view: view({ current: "profile", done: ["profile"] }),
    }),
    "/onboarding/team",
  );
});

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
  assert.equal(stepEditHref("whatsapp"), null);
  assert.equal(stepEditHref("billing"), null);
});

test("a nested API body still names the team-step failure", () => {
  const nested = { statusCode: 400, error: "Bad Request", message: { code: "agent_required", field: "agents", message: "Add at least one active agent" } };
  assert.deepEqual(apiErrorRecord(nested), {
    code: "agent_required",
    field: "agents",
    limit: undefined,
    message: "Add at least one active agent",
    missing: undefined,
  });
  assert.equal(onboardingErrorCode(400, nested), "agent_required");
  assert.equal(apiErrorText(["Phone must be a valid E.164 number", "Name is required"].join(" ")), "Phone must be a valid E.164 number Name is required");
  assert.equal(apiErrorRecord({ message: ["Phone must be a valid E.164 number"] }).message, "Phone must be a valid E.164 number");
  assert.equal(apiErrorText("Bad Request"), undefined);
  assert.equal(approverMatchesManager("", ""), true);
  assert.equal(approverMatchesManager("+971501234567", ""), true);
  assert.equal(approverMatchesManager("+971501234567", "+971501234567"), true);
  assert.equal(approverMatchesManager("+971501234567", "+971509999999"), false);
  assert.deepEqual(teamSaveIssue({ activeAgents: 0, fallbackAgents: 0, managerPhone: "", approverPhone: "", approverSame: true }), {
    code: "agent_required",
    field: "agents",
  });
  assert.deepEqual(
    teamSaveIssue({ activeAgents: 1, fallbackAgents: 1, managerPhone: "", approverPhone: "", approverSame: true }),
    { code: "manager_phone_required", field: "managerPhone" },
  );
  assert.equal(
    teamSaveIssue({ activeAgents: 1, fallbackAgents: 1, managerPhone: "+971501234567", approverPhone: "", approverSame: true }),
    null,
  );
});

test("API failures become known codes", () => {
  assert.equal(onboardingErrorCode(400, { code: "fallback_required", field: "fallback" }), "fallback_required");
  assert.equal(onboardingErrorCode(400, { code: "something_new" }), "generic");
  assert.equal(onboardingErrorCode(403, { code: "area_required" }), "forbidden");
  assert.equal(onboardingErrorCode(403, { code: "billing_required" }), "billing_required");
  assert.equal(onboardingErrorCode(403, null), "forbidden");
  assert.equal(onboardingErrorCode(400, { code: "golive_blocked", missing: ["approver_phone"] }), "golive_blocked");
  assert.equal(onboardingErrorCode(500, null), "generic");
});

test("go-live failures keep only known check ids, and each failing row links to where it is fixed", () => {
  assert.deepEqual(goLiveMissing({ code: "golive_blocked", missing: ["approver_phone", "nope", 4, "billing"] }), ["approver_phone", "billing"]);
  assert.deepEqual(goLiveMissing({ code: "golive_blocked" }), []);
  assert.deepEqual(goLiveMissing(null), []);
  assert.equal(GO_LIVE_CHECK_IDS.length, 10);
  assert.equal(goLiveFixHref({ check: "approver_phone", step: "team" }), "/onboarding/team");
  assert.equal(goLiveFixHref({ check: "billing", step: "billing" }), "/onboarding/billing");
  assert.equal(goLiveFixHref({ check: "email_verified", step: "account" }), "/signup/check-email");
  assert.equal(goLiveFixHref({ check: "terms_accepted", step: "account" }), null);
});

test("profile helpers mirror the API rules", () => {
  assert.deepEqual(licenceInput(" 12 34 "), { digits: "1234", valid: true });
  assert.deepEqual(licenceInput(""), { digits: "", valid: true });
  assert.equal(licenceInput("123").valid, false);
  assert.equal(errorField("businessHours.mon"), "businessHours");
  assert.equal(errorDay("businessHours.mon"), "mon");
  assert.equal(errorDay("licenceNumber"), null);
  assert.equal(errorField(null), null);
});

test("areas and holidays do not duplicate", () => {
  const one = withArea([], "  Dubai   Marina ", "دبي مارينا");
  assert.deepEqual(one, [{ name: "Dubai Marina", nameAr: "دبي مارينا", aliases: [] }]);
  assert.equal(withArea(one, "dubai marina").length, 1);
  assert.equal(withArea(one, "   ").length, 1);
  assert.deepEqual(withHoliday(["2026-12-03"], "2026-12-02"), ["2026-12-02", "2026-12-03"]);
  assert.deepEqual(withHoliday(["2026-12-02"], "2026-12-02"), ["2026-12-02"]);
  assert.deepEqual(withHoliday([], "tomorrow"), []);
});

test("team helpers", () => {
  assert.equal(fill("The trial allows {limit} agents. {missing}", { limit: 5 }), "The trial allows 5 agents. {missing}");
  assert.equal(slaInput("10"), 10);
  assert.equal(slaInput("0,5"), 0.5);
  assert.equal(slaInput("0"), null);
  assert.equal(slaInput("1441"), null);
  assert.equal(slaInput("soon"), null);
  assert.equal(slaInput(""), null);
  assert.equal(nameHint("noor.haddad@palm.ae"), "");
  assert.equal(nameHint("noor.haddad@palm.ae", "  Noor Haddad  "), "Noor Haddad");
  assert.equal(nameHint(undefined), "");
  assert.equal(pluralLine(1, "{count} listing has no valid permit.", "{count} listings have no valid permit."), "1 listing has no valid permit.");
  assert.equal(pluralLine(2, "{count} listing has no valid permit.", "{count} listings have no valid permit."), "2 listings have no valid permit.");
  assert.equal(onboardingErrorCode(402, { code: "plan_limit", limit: 5 }), "plan_limit");
});

test("listing helpers", () => {
  const today = "2026-10-09";
  assert.equal(permitState({ permitNumber: "71000001", permitExpiresOn: "2027-01-01T00:00:00.000Z" }, today), "ok");
  assert.equal(permitState({ permitNumber: "71000001", permitExpiresOn: null }, today), "ok");
  assert.equal(permitState({ permitNumber: "71000001", permitExpiresOn: "2026-10-08T00:00:00.000Z" }, today), "expired");
  assert.equal(permitState({ permitNumber: "71000001", permitExpiresOn: "2026-10-09" }, today), "ok");
  assert.equal(permitState({ permitNumber: " ", permitExpiresOn: null }, today), "missing");
  assert.equal(permitState({}, today), "missing");
  assert.equal(missingPermits([{ permitNumber: "1" }, {}, { permitNumber: "2", permitExpiresOn: "2020-01-01" }], today), 2);
  assert.equal(isoDay("2027-01-01T00:00:00.000Z"), "2027-01-01");
  assert.equal(isoDay(null), "");
  assert.equal(isoDay("soon"), "");
  assert.equal(wholeNumber("1,150,000"), 1150000);
  assert.equal(wholeNumber(" 0 "), 0);
  assert.equal(wholeNumber("1.5"), null);
  assert.equal(wholeNumber("-1"), null);
  assert.equal(wholeNumber(""), null);
  assert.ok(LISTING_TEMPLATE_CSV.split("\n")[0]?.endsWith(",permitNumber,permitExpiresOn"));
  assert.equal(onboardingErrorCode(409, { code: "duplicate_ref" }), "duplicate_ref");
  assert.equal(onboardingErrorCode(400, { code: "url_blocked" }), "url_blocked");
});

test("persona helpers", () => {
  assert.deepEqual(withPhrase([], "  guaranteed   returns "), ["guaranteed returns"]);
  assert.deepEqual(withPhrase(["Cheap"], "cheap"), ["Cheap"]);
  assert.deepEqual(withPhrase([], "   "), []);
  assert.deepEqual(withPhrase([], "x".repeat(81)), []);
  const full = Array.from({ length: 20 }, (_, i) => `p${i}`);
  assert.equal(withPhrase(full, "one more").length, 20);
  assert.equal(errorRow("faqs.2"), 2);
  assert.equal(errorRow("faqs"), null);
  assert.equal(errorRow(null), null);
  assert.equal(FAQ_EXAMPLES.length, 3);
  assert.ok(FAQ_EXAMPLES.every((example) => example.answerEn && example.answerAr));
  assert.equal(onboardingErrorCode(400, { code: "faq_answer_required" }), "faq_answer_required");
});

test("the inbox checklist hides for agents and once setup is finished", () => {
  assert.equal(checklistVisible({ finished: false }, true), true);
  assert.equal(checklistVisible({ finished: false }, false), false);
  assert.equal(checklistVisible({ finished: true }, true), false);
  assert.equal(checklistVisible(null, true), false);
});

test("a fresh inbox points an owner still in setup at the next step", () => {
  const open = { finished: false, nextStep: "team" as const, currentStep: "profile" as const };
  assert.deepEqual(inboxEmpty({ total: 0, shown: 0, view: open }), { kind: "fresh", setup: "team" });
  assert.deepEqual(inboxEmpty({ total: 0, shown: 0, view: { ...open, nextStep: null } }), { kind: "fresh", setup: "profile" });
  assert.deepEqual(inboxEmpty({ total: 0, shown: 0, view: { ...open, finished: true } }), { kind: "fresh", setup: null });
  assert.deepEqual(inboxEmpty({ total: 0, shown: 0, view: null }), { kind: "fresh", setup: null });
  assert.deepEqual(inboxEmpty({ total: 4, shown: 0, view: open }), { kind: "filtered" });
  assert.equal(inboxEmpty({ total: 4, shown: 2, view: open }), null);
});
