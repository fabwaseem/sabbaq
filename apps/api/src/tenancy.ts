import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import {
  DEMO_AREAS,
  DEMO_BUSINESS_HOURS,
  DEMO_SLOT_RULES,
  SEED_MANAGER,
  areaLabels,
  effectiveShadow,
  inboundEmailAddress,
  isTone,
  normalizeReportRecipients,
  parseClosedDates,
  parseDoNotSay,
  productMode,
  viewingSlotsFor,
  type BusinessHours,
  type Tone,
  type ClosedDates,
  type SlotRules,
  type FaqEntry,
  type QuestionStep,
  type ReportRecipient,
  type ViewingSlot,
  type WorkspaceArea,
} from "@sabbaq/core";

export const DEMO_WORKSPACE_ID = "demo";

export interface ResolvedWorkspace {
  id: string;
  slug: string;
  legacy: boolean;
  name: string;
  brokerageName: string;
  slaMinutes: number;
  /** Effective shadow: the owner's choice or forced by billing. Every send decision reads this. */
  shadowMode: boolean;
  /** The owner's own shadow choice, kept so lifting a billing force does not change it. */
  shadowChoice: boolean;
  shadowForced: boolean;
  plan: string | null;
  billingStatus: string | null;
  paidUntil: Date | null;
  trialEndsAt: Date | null;
  /** Self-serve founding spot, or a founding price. Trial length and the agent cap read this. */
  founding: boolean;
  managerName: string;
  managerPhone: string;
  approverName: string | null;
  approverPhone: string | null;
  rrCursor: number;
  beforeMedianMinutes: number | null;
  beforeUnansweredPct: number | null;
  beforeSlowPct: number | null;
  beforeLeadsPerMonth: number | null;
  beforeCostPerLeadAed: number | null;
  languages: string[];
  timezone: string;
  areas: WorkspaceArea[];
  areaLabels: Record<string, string>;
  slots: ViewingSlot[];
  fixedDemoSlots: boolean;
  simulatorEnabled: boolean;
  webhookOverride: boolean;
  llmMonthlyCapUsd: number | null;
  liveSince: Date | null;
  leadExportUrl: string | null;
  leadExportSecretSet: boolean;
  crmWebhookUrl: string | null;
  crmWebhookSecretSet: boolean;
  leadExportStatus: string | null;
  leadExportError: string | null;
  leadExportAt: Date | null;
  complaintKeywords: string[] | null;
  vipBudgetAed: number | null;
  questionSteps: QuestionStep[] | null;
  faqs: FaqEntry[] | null;
  greetingEn: string | null;
  greetingAr: string | null;
  optOutEn: string | null;
  optOutAr: string | null;
  disclosureEn: string | null;
  disclosureAr: string | null;
  agentHint: boolean;
  reportRecipients: ReportRecipient[];
  businessHours: BusinessHours;
  closedDates: ClosedDates | null;
  slotRules: SlotRules;
  licenceNumber: string | null;
  licenceDeferred: boolean;
  logoKey: string | null;
  tone: Tone | null;
  doNotSay: string[];
  /** Product mode. Off until the brokerage turns portal email on. */
  portalEmailEnabled: boolean;
  /** Day 1, 3 and 7 follow-ups. Missing means on. */
  followUpsEnabled: boolean;
  /** No email recipients: mail the owner from the first full week after go-live. Missing means on. */
  reportOwnerFallback: boolean;
  /** Present once a token exists. Reading settings does not create one. */
  inboundEmailAddress: string | null;
}

type WorkspaceRow = {
  id: string;
  slug: string;
  name: string;
  brandName: string;
  languages: string[];
  timezone: string;
  businessHours: unknown;
  slotRules: unknown;
  slaMinutes: number;
  shadowMode: boolean;
  shadowForced?: boolean | null;
  plan?: string | null;
  billingStatus?: string | null;
  paidUntil?: Date | null;
  trialEndsAt?: Date | null;
  founding?: boolean | null;
  managerName: string;
  managerPhone: string;
  approverName?: string | null;
  approverPhone?: string | null;
  rrCursor: number;
  beforeMedianMinutes?: number | null;
  beforeUnansweredPct?: number | null;
  beforeSlowPct?: number | null;
  beforeLeadsPerMonth?: number | null;
  beforeCostPerLeadAed?: number | null;
  areas: unknown;
  fixedDemoSlots: boolean;
  simulatorEnabled: boolean;
  webhookOverride: boolean;
  llmMonthlyCapUsd?: number | null;
  liveSince?: Date | null;
  leadExportUrl?: string | null;
  leadExportSecretEnc?: string | null;
  crmWebhookUrl?: string | null;
  crmWebhookSecretEnc?: string | null;
  leadExportStatus?: string | null;
  leadExportError?: string | null;
  leadExportAt?: Date | null;
  complaintKeywords?: unknown;
  vipBudgetAed?: number | null;
  questionSteps?: unknown;
  faqs?: unknown;
  greetingEn?: string | null;
  greetingAr?: string | null;
  optOutEn?: string | null;
  optOutAr?: string | null;
  disclosureEn?: string | null;
  disclosureAr?: string | null;
  agentHint?: boolean;
  reportRecipients?: unknown;
  licenceNumber?: string | null;
  licenceDeferred?: boolean;
  closedDates?: unknown;
  logoKey?: string | null;
  tone?: string | null;
  doNotSay?: unknown;
  portalEmailEnabled?: boolean;
  followUpsEnabled?: boolean;
  reportOwnerFallback?: boolean;
  inboundEmailToken?: string | null;
};

type SettingsRow = {
  brokerageName: string;
  slaMinutes: number;
  shadowMode: boolean;
  managerName: string;
  managerPhone: string;
  rrCursor: number;
  beforeMedianMinutes: number;
  beforeUnansweredPct: number;
  beforeSlowPct: number;
  beforeLeadsPerMonth: number;
  beforeCostPerLeadAed: number;
};

export function hasWorkspaceModel(prisma: { workspace?: { findUnique?: unknown } }): boolean {
  return typeof prisma.workspace?.findUnique === "function";
}

export function fromSettings(row: SettingsRow): ResolvedWorkspace {
  return {
    id: DEMO_WORKSPACE_ID,
    slug: "demo",
    legacy: true,
    name: row.brokerageName,
    brokerageName: row.brokerageName,
    slaMinutes: row.slaMinutes,
    shadowMode: row.shadowMode,
    shadowChoice: row.shadowMode,
    shadowForced: false,
    plan: null,
    billingStatus: null,
    paidUntil: null,
    trialEndsAt: null,
    founding: false,
    managerName: row.managerName,
    managerPhone: row.managerPhone,
    approverName: null,
    approverPhone: null,
    rrCursor: row.rrCursor,
    beforeMedianMinutes: row.beforeMedianMinutes,
    beforeUnansweredPct: row.beforeUnansweredPct,
    beforeSlowPct: row.beforeSlowPct,
    beforeLeadsPerMonth: row.beforeLeadsPerMonth,
    beforeCostPerLeadAed: row.beforeCostPerLeadAed,
    languages: ["en", "ar"],
    timezone: "Asia/Dubai",
    areas: DEMO_AREAS,
    areaLabels: areaLabels(DEMO_AREAS),
    slots: viewingSlotsFor({
      timeZone: "Asia/Dubai",
      hours: DEMO_BUSINESS_HOURS,
      rules: DEMO_SLOT_RULES,
    }),
    fixedDemoSlots: true,
    simulatorEnabled: true,
    webhookOverride: false,
    llmMonthlyCapUsd: null,
    liveSince: null,
    leadExportUrl: null,
    leadExportSecretSet: false,
    crmWebhookUrl: null,
    crmWebhookSecretSet: false,
    leadExportStatus: null,
    leadExportError: null,
    leadExportAt: null,
    complaintKeywords: null,
    vipBudgetAed: null,
    questionSteps: null,
    faqs: null,
    greetingEn: null,
    greetingAr: null,
    optOutEn: null,
    optOutAr: null,
    disclosureEn: null,
    disclosureAr: null,
    agentHint: false,
    reportRecipients: [],
    businessHours: DEMO_BUSINESS_HOURS,
    closedDates: null,
    slotRules: DEMO_SLOT_RULES,
    licenceNumber: null,
    licenceDeferred: false,
    logoKey: null,
    tone: null,
    doNotSay: [],
    portalEmailEnabled: false,
    followUpsEnabled: true,
    reportOwnerFallback: true,
    inboundEmailAddress: null,
  };
}

export function fromWorkspace(row: WorkspaceRow): ResolvedWorkspace {
  const areas = parseAreas(row.areas);
  const hours = parseHours(row.businessHours);
  const rules = parseRules(row.slotRules, row.fixedDemoSlots);
  const closedDates = parseClosedDates(row.closedDates);
  if (productMode()) rules.fixedDemoSlots = false;
  return {
    id: row.id,
    slug: row.slug,
    legacy: false,
    name: row.name,
    brokerageName: row.brandName,
    slaMinutes: row.slaMinutes,
    shadowMode: effectiveShadow(row),
    shadowChoice: row.shadowMode,
    shadowForced: row.shadowForced === true,
    plan: row.plan ?? null,
    billingStatus: row.billingStatus ?? null,
    paidUntil: row.paidUntil ?? null,
    trialEndsAt: row.trialEndsAt ?? null,
    founding: row.founding === true,
    managerName: row.managerName,
    managerPhone: row.managerPhone,
    approverName: row.approverName ?? null,
    approverPhone: row.approverPhone ?? null,
    rrCursor: row.rrCursor,
    beforeMedianMinutes: finiteOrNull(row.beforeMedianMinutes),
    beforeUnansweredPct: finiteOrNull(row.beforeUnansweredPct),
    beforeSlowPct: finiteOrNull(row.beforeSlowPct),
    beforeLeadsPerMonth: finiteOrNull(row.beforeLeadsPerMonth),
    beforeCostPerLeadAed: finiteOrNull(row.beforeCostPerLeadAed),
    languages: row.languages?.length ? row.languages : ["en", "ar"],
    timezone: row.timezone || "Asia/Dubai",
    areas,
    areaLabels: areaLabels(areas),
    slots: viewingSlotsFor({
      timeZone: row.timezone || "Asia/Dubai",
      hours,
      rules,
      closedDates,
    }),
    fixedDemoSlots: Boolean(rules.fixedDemoSlots),
    simulatorEnabled: productMode() ? false : row.simulatorEnabled,
    webhookOverride: row.webhookOverride,
    llmMonthlyCapUsd: row.llmMonthlyCapUsd ?? null,
    liveSince: row.liveSince ?? null,
    leadExportUrl: row.leadExportUrl ?? null,
    leadExportSecretSet: Boolean(row.leadExportSecretEnc),
    crmWebhookUrl: row.crmWebhookUrl ?? null,
    crmWebhookSecretSet: Boolean(row.crmWebhookSecretEnc),
    leadExportStatus: row.leadExportStatus ?? null,
    leadExportError: row.leadExportError ?? null,
    leadExportAt: row.leadExportAt ?? null,
    complaintKeywords: parseKeywords(row.complaintKeywords),
    vipBudgetAed: typeof row.vipBudgetAed === "number" ? row.vipBudgetAed : null,
    questionSteps: parseQuestionSteps(row.questionSteps),
    faqs: parseFaqs(row.faqs),
    greetingEn: row.greetingEn ?? null,
    greetingAr: row.greetingAr ?? null,
    optOutEn: row.optOutEn ?? null,
    optOutAr: row.optOutAr ?? null,
    disclosureEn: row.disclosureEn ?? null,
    disclosureAr: row.disclosureAr ?? null,
    agentHint: row.agentHint === true,
    reportRecipients: normalizeReportRecipients(row.reportRecipients),
    businessHours: hours,
    closedDates,
    slotRules: rules,
    licenceNumber: row.licenceNumber?.trim() || null,
    licenceDeferred: row.licenceDeferred === true,
    logoKey: row.logoKey ?? null,
    tone: isTone(row.tone) ? row.tone : null,
    doNotSay: parseDoNotSay(row.doNotSay) ?? [],
    portalEmailEnabled: row.portalEmailEnabled === true,
    followUpsEnabled: row.followUpsEnabled !== false,
    reportOwnerFallback: row.reportOwnerFallback !== false,
    inboundEmailAddress: row.inboundEmailToken ? inboundEmailAddress(row.slug, row.inboundEmailToken) : null,
  };
}

export function demoWorkspaceCreate(settings: SettingsRow) {
  return {
    id: DEMO_WORKSPACE_ID,
    slug: "demo",
    name: settings.brokerageName,
    brandName: settings.brokerageName,
    languages: ["en", "ar"],
    timezone: "Asia/Dubai",
    businessHours: DEMO_BUSINESS_HOURS,
    slotRules: DEMO_SLOT_RULES,
    slaMinutes: settings.slaMinutes,
    shadowMode: settings.shadowMode,
    managerName: settings.managerName || SEED_MANAGER.name,
    managerPhone: settings.managerPhone || SEED_MANAGER.phone,
    rrCursor: settings.rrCursor,
    beforeMedianMinutes: settings.beforeMedianMinutes,
    beforeUnansweredPct: settings.beforeUnansweredPct,
    beforeSlowPct: settings.beforeSlowPct,
    beforeLeadsPerMonth: settings.beforeLeadsPerMonth,
    beforeCostPerLeadAed: settings.beforeCostPerLeadAed,
    areas: DEMO_AREAS,
    fixedDemoSlots: true,
    simulatorEnabled: true,
    webhookOverride: false,
  };
}

export function assertSimulator(workspace: ResolvedWorkspace) {
  if (productMode()) throw new ForbiddenException("Simulator is disabled for this workspace");
  if (workspace.slug === "demo" || workspace.simulatorEnabled) return;
  throw new ForbiddenException("Simulator is disabled for this workspace");
}

export function assertDemoReset(workspace: ResolvedWorkspace) {
  if (productMode()) throw new ForbiddenException("Reset is only available for the demo workspace");
  if (workspace.slug === "demo" || workspace.id === DEMO_WORKSPACE_ID) return;
  throw new ForbiddenException("Reset is only available for the demo workspace");
}

/** Figures the demo shopper report used before workspaces could leave them blank. */
export const DEMO_BEFORE_LEAK = {
  beforeMedianMinutes: 78,
  beforeUnansweredPct: 19,
  beforeSlowPct: 30,
  beforeLeadsPerMonth: 600,
  beforeCostPerLeadAed: 60,
} as const;

/** Demo mode keeps those figures. Product mode stores null until the brokerage enters them. */
export function newWorkspaceLeakInputs() {
  if (productMode()) {
    return {
      beforeMedianMinutes: null,
      beforeUnansweredPct: null,
      beforeSlowPct: null,
      beforeLeadsPerMonth: null,
      beforeCostPerLeadAed: null,
    };
  }
  return { ...DEMO_BEFORE_LEAK };
}

export function withoutDemoLeakNumbers<T extends Record<string, unknown>>(data: T) {
  return {
    ...data,
    beforeMedianMinutes: null,
    beforeUnansweredPct: null,
    beforeSlowPct: null,
    beforeLeadsPerMonth: null,
    beforeCostPerLeadAed: null,
    fixedDemoSlots: false,
    simulatorEnabled: false,
  };
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function assertWorkspaceMatch(workspace: ResolvedWorkspace, rowWorkspaceId: string | null | undefined) {
  if (workspace.legacy) return;
  if (rowWorkspaceId && rowWorkspaceId !== workspace.id) throw new NotFoundException("Lead not found");
}

export interface FieldError {
  field: string;
  code: string;
  message: string;
}

export function fieldErrors(errors: FieldError[]): BadRequestException {
  const first = errors[0] ?? { field: null, code: "invalid", message: "Check the form" };
  return new BadRequestException({ code: first.code, field: first.field, message: first.message, errors });
}

/** Write-path areas. A bad item is a 400, not a dropped row. Reading stored JSON stays on `parseAreas`. */
export function checkedAreas(value: unknown): { areas: WorkspaceArea[]; errors: FieldError[] } {
  if (!Array.isArray(value)) {
    return { areas: [], errors: [{ field: "areas", code: "invalid_area", message: "Areas must be a list" }] };
  }
  const areas: WorkspaceArea[] = [];
  const errors: FieldError[] = [];
  value.forEach((item, index) => {
    const field = `areas.${index}`;
    const before = errors.length;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      errors.push({ field, code: "invalid_area", message: "Each area must be an object" });
      return;
    }
    const row = item as { name?: unknown; nameAr?: unknown; aliases?: unknown };
    if (typeof row.name !== "string" || !row.name.trim()) {
      errors.push({ field: `${field}.name`, code: "invalid_area", message: "Area name is required" });
    }
    if (row.nameAr !== undefined && row.nameAr !== null && typeof row.nameAr !== "string") {
      errors.push({ field: `${field}.nameAr`, code: "invalid_area", message: "Arabic name must be text" });
    }
    const aliases: string[] = [];
    if (row.aliases !== undefined && row.aliases !== null) {
      if (!Array.isArray(row.aliases)) {
        errors.push({ field: `${field}.aliases`, code: "invalid_area", message: "Aliases must be a list" });
      } else {
        row.aliases.forEach((alias, aliasIndex) => {
          if (typeof alias !== "string") {
            errors.push({ field: `${field}.aliases.${aliasIndex}`, code: "invalid_area", message: "Each alias must be text" });
          } else if (alias.trim()) {
            aliases.push(alias.trim());
          }
        });
      }
    }
    if (errors.length === before && typeof row.name === "string") {
      areas.push({
        name: row.name.trim(),
        nameAr: typeof row.nameAr === "string" && row.nameAr.trim() ? row.nameAr.trim() : undefined,
        aliases,
      });
    }
  });
  return { areas, errors };
}

/** Write-path FAQs. Blank answers stay valid here so the profile check can ask for one. */
export function checkedFaqs(value: unknown): { faqs: FaqEntry[]; errors: FieldError[] } {
  if (!Array.isArray(value)) {
    return { faqs: [], errors: [{ field: "faqs", code: "invalid_faq", message: "Questions must be a list" }] };
  }
  const faqs: FaqEntry[] = [];
  const errors: FieldError[] = [];
  value.forEach((item, index) => {
    const field = `faqs.${index}`;
    const before = errors.length;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      errors.push({ field, code: "invalid_faq", message: "Each question must be an object" });
      return;
    }
    const row = item as { label?: unknown; answerEn?: unknown; answerAr?: unknown; keywords?: unknown };
    if (typeof row.label !== "string" || !row.label.trim()) {
      errors.push({ field: `${field}.label`, code: "invalid_faq", message: "Question label is required" });
    }
    if (typeof row.answerEn !== "string") {
      errors.push({ field: `${field}.answerEn`, code: "invalid_faq", message: "English answer must be text" });
    }
    if (typeof row.answerAr !== "string") {
      errors.push({ field: `${field}.answerAr`, code: "invalid_faq", message: "Arabic answer must be text" });
    }
    const keywords: string[] = [];
    if (row.keywords !== undefined && row.keywords !== null) {
      if (!Array.isArray(row.keywords)) {
        errors.push({ field: `${field}.keywords`, code: "invalid_faq", message: "Match words must be a list" });
      } else {
        row.keywords.forEach((word, wordIndex) => {
          if (typeof word !== "string") {
            errors.push({ field: `${field}.keywords.${wordIndex}`, code: "invalid_faq", message: "Each match word must be text" });
          } else if (word.trim()) {
            keywords.push(word.trim());
          }
        });
      }
    }
    if (errors.length === before && typeof row.label === "string" && typeof row.answerEn === "string" && typeof row.answerAr === "string") {
      faqs.push({ label: row.label.trim(), answerEn: row.answerEn.trim(), answerAr: row.answerAr.trim(), keywords });
    }
  });
  return { faqs, errors };
}

export function parseAreas(value: unknown): WorkspaceArea[] {
  if (!Array.isArray(value)) return DEMO_AREAS;
  const areas: WorkspaceArea[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as { name?: unknown; nameAr?: unknown; aliases?: unknown };
    if (typeof row.name !== "string" || !row.name.trim()) continue;
    const aliases = Array.isArray(row.aliases) ? row.aliases.filter((alias): alias is string => typeof alias === "string") : [];
    areas.push({
      name: row.name.trim(),
      nameAr: typeof row.nameAr === "string" && row.nameAr.trim() ? row.nameAr.trim() : undefined,
      aliases,
    });
  }
  return areas;
}

function parseQuestionSteps(value: unknown): QuestionStep[] | null {
  if (!Array.isArray(value)) return null;
  const steps: QuestionStep[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as { id?: unknown; enabled?: unknown };
    if (typeof row.id !== "string") continue;
    steps.push({ id: row.id as QuestionStep["id"], enabled: row.enabled !== false });
  }
  return steps.length ? steps : null;
}

export function parseFaqs(value: unknown): FaqEntry[] | null {
  if (!Array.isArray(value)) return null;
  const faqs: FaqEntry[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as { label?: unknown; answerEn?: unknown; answerAr?: unknown; keywords?: unknown };
    if (typeof row.label !== "string" || !row.label.trim()) continue;
    if (typeof row.answerEn !== "string" || typeof row.answerAr !== "string") continue;
    const keywords = Array.isArray(row.keywords)
      ? row.keywords.filter((word): word is string => typeof word === "string").map((word) => word.trim()).filter(Boolean)
      : [];
    faqs.push({
      label: row.label.trim(),
      answerEn: row.answerEn.trim(),
      answerAr: row.answerAr.trim(),
      keywords,
    });
  }
  return faqs;
}

function parseKeywords(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean);
}

function parseHours(value: unknown): BusinessHours {
  if (!value || typeof value !== "object" || Array.isArray(value)) return DEMO_BUSINESS_HOURS;
  return value as BusinessHours;
}

function parseRules(value: unknown, fixedDemoSlots: boolean): SlotRules {
  const raw = value && typeof value === "object" ? (value as Partial<SlotRules>) : {};
  return {
    slotMinutes: numberOr(raw.slotMinutes, DEMO_SLOT_RULES.slotMinutes),
    minNoticeMinutes: numberOr(raw.minNoticeMinutes, DEMO_SLOT_RULES.minNoticeMinutes),
    maxDaysAhead: numberOr(raw.maxDaysAhead, DEMO_SLOT_RULES.maxDaysAhead),
    maxOffered: Math.min(3, numberOr(raw.maxOffered, 3)),
    fixedDemoSlots: raw.fixedDemoSlots ?? fixedDemoSlots,
  };
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
