import type { GoLiveCheck, OnboardingStep, OnboardingView } from "@sabbaq/core";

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
  "invalid_phone",
  "duplicate_phone",
  "invalid_specialities",
  "plan_limit",
  "file_too_large",
  "invalid_listing",
  "duplicate_ref",
  "invalid_file",
  "url_invalid",
  "url_https",
  "url_blocked",
  "url_fetch_failed",
  "url_http_status",
  "url_too_large",
  "feed_missing",
  "feed_unavailable",
  "invalid_tone",
  "invalid_do_not_say",
  "faq_answer_required",
  "agent_required",
  "fallback_required",
  "manager_phone_required",
  "approver_phone_required",
  "listing_required",
  "knowledge_required",
  "knowledge_failed",
  "knowledge_pending",
  "invalid_area",
  "invalid_faq",
  "whatsapp_required",
  "step_unavailable",
  "golive_blocked",
  "billing_required",
  "trial_required",
  "trial_used",
  "card_required",
  "checkout_unavailable",
  "checkout_failed",
  "invalid_plan",
  "enterprise_plan",
  "already_subscribed",
  "owner_email_required",
  "billing_inactive",
  "portal_unavailable",
  "portal_failed",
  "no_billing_account",
  "file_required",
  "unsupported_file",
  "too_many_pages",
  "too_many_scanned_pages",
  "no_text_found",
  "unreadable_file",
  "encrypted_file",
  "duplicate_file",
  "uploads_unavailable",
  "upload_failed",
  "invalid_title",
  "text_required",
  "text_too_long",
  "faq_source",
  "no_payment_plan",
  "url_portal",
  "email_unverified",
  "signup_unavailable",
  "encryption_required",
  "signup_invalid",
  "number_taken",
  "waba_taken",
  "code_exchange_failed",
  "credentials_rejected",
  "subscribe_failed",
  "pin_mismatch",
  "register_failed",
  "label_required",
  "label_taken",
  "invalid_label",
  "signup_conflict",
  "number_unknown",
  "token_invalid",
  "test_needs_window",
  "test_failed",
  "test_too_soon",
  "forbidden",
  "generic",
] as const;

export const KNOWLEDGE_FILE_MAX_MB = 20;
/** The trial's crawl cap. The API enforces it; this is only the hint text. */
export const KNOWLEDGE_CRAWL_PAGES = 20;
export const KNOWLEDGE_FILE_TYPES = ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Checked again by the API from the bytes. This only saves a slow upload of the wrong file. */
export function knowledgeFileProblem(file: { name: string; size: number }): "unsupported_file" | "file_too_large" | null {
  if (!/\.(pdf|docx)$/i.test(file.name)) return "unsupported_file";
  if (file.size > KNOWLEDGE_FILE_MAX_MB * 1024 * 1024) return "file_too_large";
  return null;
}

/** Sources still being read, so the list keeps refreshing until they settle. */
export function sourcesBusy(sources: { status: string }[]): boolean {
  return sources.some((source) => source.status === "queued" || source.status === "syncing");
}

/** Ingest errors are stored as codes or short sentences ("No text found"). Unknown ones fall back to `generic`. */
export function sourceFailureKey<K extends string>(error: string | null | undefined, known: readonly K[]): K | "generic" {
  const key = (error ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  return (known as readonly string[]).includes(key) ? (key as K) : "generic";
}

/** A knowledge `plan_limit` names the cap that was hit; agents keep their own message. */
export function knowledgeLimitField(field: string | null | undefined): "sources" | "chunks" | "filePages" | null {
  return field === "sources" || field === "chunks" || field === "filePages" ? field : null;
}

export type OnboardingErrorCode = (typeof ONBOARDING_ERROR_CODES)[number];

/** Signup failures where Meta's own words help the owner fix it in Meta's screens. */
const SIGNUP_DETAIL_CODES: ReadonlySet<OnboardingErrorCode> = new Set([
  "code_exchange_failed",
  "credentials_rejected",
  "subscribe_failed",
  "register_failed",
  "test_failed",
]);

/**
 * Meta's reason from a signup error, or null. The API already redacts tokens;
 * this redacts again because the text is shown on screen.
 */
export function signupDetail(code: OnboardingErrorCode, message: unknown): string | null {
  if (!SIGNUP_DETAIL_CODES.has(code) || typeof message !== "string") return null;
  const split = message.indexOf(": ");
  const reason = (split >= 0 ? message.slice(split + 2) : message)
    .replace(/\bEAA[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/\b(access_token|client_secret|code)=[^&\s]+/gi, "$1=[redacted]")
    .replace(/\s+/g, " ")
    .trim();
  if (!reason || /^HTTP \d+$/.test(reason)) return null;
  return reason.length > 240 ? `${reason.slice(0, 239)}…` : reason;
}

/** How many of the default templates Meta has approved, and how many were never stored. */
export function templateProgress(
  rows: readonly { name: string; language: string; status: string }[],
  defaults: readonly { name: string; language: string }[],
): { approved: number; total: number; missing: number } {
  const byKey = new Map(rows.map((row) => [`${row.name}/${row.language}`, row.status.toUpperCase()]));
  let approved = 0;
  let missing = 0;
  for (const template of defaults) {
    const status = byKey.get(`${template.name}/${template.language}`);
    if (status === undefined) missing += 1;
    else if (status === "APPROVED") approved += 1;
  }
  return { approved, total: defaults.length, missing };
}

/** The wizard's WhatsApp step completes on a working token, the same rule as the API. */
export function whatsappReady(status: { connected?: boolean; tokenStatus?: string } | null | undefined): boolean {
  return Boolean(status?.connected) && (status?.tokenStatus === "ok" || status?.tokenStatus === "expiring");
}

export interface WhatsappAttention {
  state: "expiring" | "broken";
  /** The number to name in the banner: its label, else its display number. Null with one number. */
  number: string | null;
  daysLeft: number | null;
}

const PAST_DUE_GRACE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * The app-wide billing banner. During the 3-day past_due grace replies still go out, so the
 * banner gives the deadline; once billing has forced shadow it says replies are drafts.
 */
export function billingAttention(
  state: { status: string | null; shadowForced?: boolean; pastDueSince?: string | null } | null | undefined,
): { kind: "grace"; until: Date } | { kind: "forced" } | null {
  if (!state) return null;
  if (state.status === "paused" || (state.status === "past_due" && state.shadowForced)) return { kind: "forced" };
  if (state.status !== "past_due") return null;
  const since = state.pastDueSince ? new Date(state.pastDueSince).getTime() : Number.NaN;
  if (Number.isNaN(since)) return { kind: "forced" };
  return { kind: "grace", until: new Date(since + PAST_DUE_GRACE_MS) };
}

/**
 * The number the app-wide banner should be about, or null when all are healthy.
 * A broken token (expired or rejected) outranks one that is only expiring; ties go to the soonest.
 */
export function whatsappAttention(
  numbers:
    | readonly { tokenStatus?: string; daysLeft?: number | null; label?: string | null; displayNumber?: string | null }[]
    | null
    | undefined,
): WhatsappAttention | null {
  const rows = numbers ?? [];
  let pick: WhatsappAttention | null = null;
  for (const row of rows) {
    const state = row.tokenStatus === "invalid" || row.tokenStatus === "expired" ? "broken" : row.tokenStatus === "expiring" ? "expiring" : null;
    if (!state) continue;
    const daysLeft = typeof row.daysLeft === "number" ? row.daysLeft : null;
    const candidate: WhatsappAttention = {
      state,
      number: rows.length > 1 ? row.label?.trim() || row.displayNumber?.trim() || null : null,
      daysLeft,
    };
    if (!pick || (pick.state === "expiring" && state === "broken")) pick = candidate;
    else if (pick.state === state && (daysLeft ?? Infinity) < (pick.daysLeft ?? Infinity)) pick = candidate;
  }
  return pick;
}

export function wizardStep(value: unknown): OnboardingStep | null {
  return typeof value === "string" && (WIZARD_STEPS as readonly string[]).includes(value) ? (value as OnboardingStep) : null;
}

export function stepHref(step: OnboardingStep): string {
  return `/onboarding/${step}`;
}

/**
 * Where the desk sends an owner who still has a required step open.
 * Superadmins, impersonation sessions, and invited admins or agents stay on the desk.
 * A `review` workspace (created before the wizard, or by the admin app) keeps the checklist
 * and is not forced through the flow. Optional steps do not block the desk.
 */
export function onboardingRedirectPath(input: {
  superadmin: boolean;
  role?: string;
  impersonating?: boolean;
  view: Pick<OnboardingView, "review" | "finished" | "checklist" | "currentStep"> | null;
}): string | null {
  if (input.superadmin || input.impersonating) return null;
  if (input.role !== "owner") return null;
  const view = input.view;
  if (!view || view.review || view.finished) return null;
  const requiredOpen = view.checklist.find((item) => item.required && item.status === "open");
  if (!requiredOpen) return null;
  const current = view.checklist.find((item) => item.step === view.currentStep);
  return stepHref(current?.status === "open" ? current.step : requiredOpen.step);
}

/** Where each step's fields can be edited until the step gets its own form. */
export function stepEditHref(step: OnboardingStep): string | null {
  if (step === "profile") return "/settings";
  if (step === "team") return "/settings#agents";
  if (step === "listings") return "/settings#listings";
  if (step === "knowledge") return "/settings#faqs";
  return null;
}

export interface ApiErrorRecord {
  code?: unknown;
  field?: unknown;
  limit?: unknown;
  message?: unknown;
  missing?: unknown;
}

/**
 * Nest sometimes nests `{ code, field, message }` under `message`, and class-validator
 * sends `message` as a string list. Flatten both so the wizard can name the failure.
 */
export function apiErrorRecord(payload: unknown): ApiErrorRecord {
  if (!payload || typeof payload !== "object") return {};
  const record = payload as ApiErrorRecord;
  const nested = record.message;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    const inner = nested as ApiErrorRecord;
    return {
      code: inner.code ?? record.code,
      field: inner.field ?? record.field,
      limit: inner.limit ?? record.limit,
      message: typeof inner.message === "string" ? inner.message : record.message,
      missing: inner.missing ?? record.missing,
    };
  }
  if (Array.isArray(nested)) {
    const text = nested.filter((item): item is string => typeof item === "string" && item.trim().length > 0).join(" ");
    return { code: record.code, field: record.field, limit: record.limit, missing: record.missing, message: text || undefined };
  }
  return record;
}

/** A usable sentence from an API body. Status labels such as "Bad Request" are not one. */
export function apiErrorText(message: unknown): string | undefined {
  if (typeof message !== "string") return undefined;
  const text = message.replace(/\s+/g, " ").trim();
  if (!text || /^(bad request|http exception|internal server error|error)$/i.test(text)) return undefined;
  return text.length > 240 ? `${text.slice(0, 239)}…` : text;
}

/** Checked when the approver phone is blank, including a brand-new workspace where both numbers are empty. */
export function approverMatchesManager(managerPhone: string, approverPhone: string): boolean {
  const approver = approverPhone.trim();
  return !approver || approver === managerPhone.trim();
}

export type TeamSaveIssue = {
  code: "agent_required" | "fallback_required" | "manager_phone_required" | "approver_phone_required";
  field: "agents" | "fallback" | "managerPhone" | "approverPhone";
};

/** Same order as the API team step, so the form can say what failed before the 400 comes back. */
export function teamSaveIssue(input: {
  activeAgents: number;
  fallbackAgents: number;
  managerPhone: string;
  approverPhone: string;
  approverSame: boolean;
}): TeamSaveIssue | null {
  if (input.activeAgents <= 0) return { code: "agent_required", field: "agents" };
  if (input.fallbackAgents <= 0) return { code: "fallback_required", field: "fallback" };
  if (!input.managerPhone.trim()) return { code: "manager_phone_required", field: "managerPhone" };
  const approver = input.approverSame ? input.managerPhone : input.approverPhone;
  if (!approver.trim()) return { code: "approver_phone_required", field: "approverPhone" };
  return null;
}

export function onboardingErrorCode(status: number, payload: unknown): OnboardingErrorCode {
  const code = apiErrorRecord(payload).code;
  // These 403s are about the workspace or the account, not the caller's role.
  if (status === 403) return code === "billing_required" || code === "email_unverified" || code === "plan_limit" ? code : "forbidden";
  if (typeof code === "string" && (ONBOARDING_ERROR_CODES as readonly string[]).includes(code)) return code as OnboardingErrorCode;
  return "generic";
}

/** The check ids in a `golive_blocked` or `billing_required` body. Unknown ids are dropped. */
export function goLiveMissing(payload: unknown): GoLiveCheck[] {
  const missing = apiErrorRecord(payload).missing;
  if (!Array.isArray(missing)) return [];
  return missing.filter((item): item is GoLiveCheck => typeof item === "string" && (GO_LIVE_CHECK_IDS as readonly string[]).includes(item));
}

const GO_LIVE_CHECK_SET: Record<GoLiveCheck, true> = {
  email_verified: true,
  terms_accepted: true,
  area: true,
  licence: true,
  agent: true,
  fallback: true,
  manager_phone: true,
  approver_phone: true,
  whatsapp: true,
  billing: true,
};

export const GO_LIVE_CHECK_IDS = Object.keys(GO_LIVE_CHECK_SET) as GoLiveCheck[];

/** Where the owner fixes a failing go-live row. Terms are accepted at sign-up, so that row has no link. */
export function goLiveFixHref(row: { check: GoLiveCheck; step: OnboardingStep | "account" }): string | null {
  if (row.step !== "account") return stepHref(row.step);
  return row.check === "email_verified" ? "/signup/check-email" : null;
}

/**
 * The inbox card shows until every required step is done or skipped.
 * Agents cannot act on setup, so they never see it.
 */
export function checklistVisible(view: Pick<OnboardingView, "finished"> | null | undefined, canEdit: boolean): boolean {
  if (!view || !canEdit) return false;
  return !view.finished;
}

export type InboxEmpty = { kind: "filtered" } | { kind: "fresh"; setup: OnboardingStep | null };

/**
 * A fresh workspace has no conversations yet: point an owner still in setup at the next step,
 * otherwise say where leads will come from. Leads hidden by a tab or search are a different message.
 */
export function inboxEmpty(input: {
  total: number;
  shown: number;
  view: Pick<OnboardingView, "finished" | "nextStep" | "currentStep"> | null | undefined;
}): InboxEmpty | null {
  if (input.shown > 0) return null;
  if (input.total > 0) return { kind: "filtered" };
  const view = input.view;
  return { kind: "fresh", setup: view && !view.finished ? (view.nextStep ?? view.currentStep) : null };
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

export const AGENT_TEMPLATE_CSV =
  "name,phone,languages,areas,gender,active,brn,specialities\nNoor Haddad,+971501234567,en|ar,Dubai Marina|JVC,female,true,,off-plan|luxury\n";

export interface CsvRowError {
  row: number;
  field: string;
  message: string;
  code?: string;
  value?: string;
}

/** A CSV row problem in the reader's language. Older API builds send only the English message. */
export function csvErrorText(templates: Record<string, string>, error: CsvRowError): string {
  const template = error.code ? templates[error.code] : undefined;
  return template ? fill(template, { value: error.value ?? "" }) : error.message;
}

export const SPECIALITY_TAGS = ["off-plan", "ready", "rent", "luxury"] as const;

export const LISTING_TEMPLATE_CSV = [
  "ref,title,community,building,purpose,bedrooms,bathrooms,sizeSqft,priceAed,furnishing,description,active,permitNumber,permitExpiresOn",
  "JVC-S-2-01,2BR apartment,JVC,Example Tower,sale,2,2,1180,1150000,Furnished,Mid-floor 2-bedroom with pool view.,true,7112345678,2027-12-31",
  "",
].join("\n");

export const LISTING_CSV_MAX_BYTES = 5_000_000;

export type PermitState = "ok" | "missing" | "expired";

/** `today` is YYYY-MM-DD. A stored expiry is UTC midnight, so the first ten characters are the date. */
export function permitState(listing: { permitNumber?: string | null; permitExpiresOn?: string | null }, today: string): PermitState {
  if (!listing.permitNumber?.trim()) return "missing";
  const expiry = isoDay(listing.permitExpiresOn);
  if (expiry && expiry < today) return "expired";
  return "ok";
}

export function missingPermits(listings: ReadonlyArray<{ permitNumber?: string | null; permitExpiresOn?: string | null }>, today: string): number {
  return listings.filter((listing) => permitState(listing, today) !== "ok").length;
}

export function isoDay(value: string | null | undefined): string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : "";
}

/** A whole number from a form field, or null. Commas and spaces in "1,150,000" are allowed. */
export function wholeNumber(value: string): number | null {
  const clean = value.replace(/[\s,]/g, "");
  if (!/^\d+$/.test(clean)) return null;
  const number = Number(clean);
  return Number.isSafeInteger(number) ? number : null;
}

/** Shown on an empty FAQ list. Nothing is saved until the owner saves the step. */
export const FAQ_EXAMPLES = [
  {
    label: "Service charge",
    answerEn: "Service charges depend on the building. Your agent will share the exact figure for any unit you like.",
    answerAr: "رسوم الخدمة تختلف حسب المبنى. سيرسل لك الوكيل الرقم الدقيق لأي وحدة تعجبك.",
    keywords: ["service charge", "رسوم الخدمة"],
  },
  {
    label: "Viewings",
    answerEn: "Viewings run every day during office hours. Pick a time and your agent will confirm it.",
    answerAr: "المعاينات متاحة يوميًا خلال ساعات العمل. اختر وقتًا وسيؤكده لك الوكيل.",
    keywords: ["viewing", "visit", "معاينة", "زيارة"],
  },
  {
    label: "Are you a bot",
    answerEn: "I'm the brokerage's assistant. A licensed agent takes over whenever you'd like.",
    answerAr: "أنا مساعد الوساطة. يتولى وكيل مرخّص المحادثة متى رغبت.",
    keywords: ["bot", "robot", "human", "روبوت", "بوت"],
  },
] as const;

export const MAX_DO_NOT_SAY = 20;
export const MAX_DO_NOT_SAY_LENGTH = 80;

/** Adds one trimmed phrase unless it is empty, too long, already there, or the list is full. */
export function withPhrase(list: readonly string[], value: string): string[] {
  const phrase = value.replace(/\s+/g, " ").trim();
  if (!phrase || phrase.length > MAX_DO_NOT_SAY_LENGTH || list.length >= MAX_DO_NOT_SAY) return [...list];
  if (list.some((item) => item.toLowerCase() === phrase.toLowerCase())) return [...list];
  return [...list, phrase];
}

/** Index of the FAQ row named in a `faqs.N` error field. */
export function errorRow(field: unknown): number | null {
  if (typeof field !== "string") return null;
  const match = /^faqs\.(\d+)$/.exec(field);
  return match ? Number(match[1]) : null;
}

/** `{name}` placeholders in a copy string. */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
}

/** Singular copy when the count is one, otherwise the plural template. */
export function pluralLine(count: number, one: string, many: string): string {
  return fill(count === 1 ? one : many, { count });
}

/** SLA minutes as typed. Null when outside 0.1 to 1440. */
export function slaInput(value: string): number | null {
  const minutes = Number(value.trim().replace(",", "."));
  if (!value.trim() || !Number.isFinite(minutes) || minutes < 0.1 || minutes > 1440) return null;
  return minutes;
}

/** Placeholder for the first agent. A saved profile name, never the email local part. */
export function nameHint(_email: string | undefined, profileName?: string | null): string {
  return (profileName ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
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
