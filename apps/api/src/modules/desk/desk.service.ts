import { randomBytes, randomUUID } from "crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { killOn, type FlagStore } from "../admin/flags";
import { disclosureForWorkspace, keywordList, readSettingMap, workspaceInsertDefaults } from "../admin/platform-defaults";
import { loginEventRow } from "../admin/admin-users-query";
import { Prisma, type User } from "../../generated/prisma/client";
import { AuditLog } from "../common/audit";
import {
  SEED_AGENTS,
  SEED_LISTINGS,
  SEED_MANAGER,
  applyPatch,
  buildSummary,
  LISTING_TEMPLATE_CSV,
  defaultMetricsChannel,
  hasDealValue,
  inclusiveRangeDays,
  attachDisclosure,
  consentCsv,
  disclosureIdentifiesAssistant,
  isMarketingConsent,
  leadExportWhere,
  LEAD_EXPORT_CAP,
  leadLeakCsv,
  leadsCsv,
  leadsPerMonth,
  outcomeReport,
  recoveredMonthlyAed,
  selectOutcomeLeads,
  planAgentImport,
  planListingImport,
  failingChecks,
  classifyListingFeed,
  validateListingInput,
  type ListingCsvRow,
  emptyState,
  handleAgentAction,
  handleTurn,
  latestCustomerPreview,
  leakageAed,
  managerAlert,
  slaDue,
  DEFAULT_SLA_MINUTES,
  tokenHealth,
  usdToAed,
  whatsAppServiceUsd,
  whatsAppCategoryUsd,
  monthBounds,
  monthlyLedger,
  productMode,
  dayKey,
  isAfterHours,
  isoWeekOf,
  isoWeekWindow,
  fullWeekAfterGoLive,
  previousIsoWeek,
  WEEKLY_REPORT_ACTOR,
  weeklyClientReport,
  weeklyReportMail,
  leadExportEvent,
  DEFAULT_COMPLAINT_KEYWORDS,
  escalationUpdate,
  matchFaq,
  normalizeQuestionSteps,
  normalizeReportRecipients,
  MAX_CLOSED_DATES,
  checkBusinessHours,
  isCalendarDate,
  normalizeLicence,
  parseClosedDates,
  parseLanguages,
  parseSpecialities,
  isTone,
  parseDoNotSay,
  MAX_DO_NOT_SAY,
  MAX_DO_NOT_SAY_LENGTH,
  type Tone,
  type FaqEntry,
  type QuestionStep,
  type LeadExportPayload,
  type LeadExportRecord,
  shouldApplyStatus,
  applyAgentEcho,
  echoTimestamp,
  fabricatedLinkIssues,
  serviceWindowIsOpen,
  templateForOutbound,
  EMBEDDING_MODEL,
  asksQuestion,
  checkWithAgentReply,
  classifyGuardrail,
  detectLanguage,
  doNotSayHits,
  embeddingCostUsd,
  faqAnswer,
  faqLabelOfChunk,
  groundingIssues,
  isHardOffTopic,
  knowledgeCitations,
  permitValid,
  relevantHits,
  resolveReplyLanguage,
  runLeadTool,
  closedWindowTemplates,
  disclosureLine,
  fillTemplate,
  formatBudgetRange,
  calendarDate,
  avoidDubaiQuietHours,
  dubaiQuietHours,
  followUpCreatedCutoff,
  followUpFreeform,
  planFollowUp,
  formatConfirmedViewingTime,
  type FollowUpDay,
  viewingReminderAt,
  reassignAgent,
  roleForClosedWindow,
  takeoverMessage,
  templateBody,
  templateParams,
  inboundEmailAddress,
  portalDisplayName,
  portalIntroPlan,
  portalIntroSendAt,
  PORTAL_INTRO_TEMPLATE,
  type PortalLeadFields,
  type TemplateDetails,
  type TemplateRole,
  type AgentGender,
  type DeskState,
  type EchoEvent,
  type HistoryEvent,
  type StatusEvent,
  type Language,
  type Listing,
  type Outbound,
  type Qualification,
  type RouteAgent,
  type MetricsChannel,
  type MetricsPhase,
  type OutcomeLead,
  type WeeklyLead,
  crmEvents,
  crmPayload,
  type CrmEvent,
  type CrmLeadData,
  type CrmLeadSnap,
  agentReplyReport,
  parseAgentReportSource,
  type StateSyncEvent,
} from "@sabbaq/core";
import { compare, hash } from "bcryptjs";
/** Real bcrypt hash so a missing account still spends a compare. Not a login. */
const DUMMY_PASSWORD_HASH = "$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi";
import { allowedAmounts, clipGeminiTimeout, type LlmUsage } from "../llm/gemini";
import { loadConfig } from "../common/config";
import {
  DEMO_WORKSPACE_ID,
  assertDemoReset,
  assertSimulator,
  assertWorkspaceMatch,
  demoWorkspaceCreate,
  fromSettings,
  fromWorkspace,
  hasWorkspaceModel,
  newWorkspaceLeakInputs,
  checkedAreas,
  checkedFaqs,
  fieldErrors,
  withoutDemoLeakNumbers,
  type ResolvedWorkspace,
} from "../workspace/tenancy";
import { CryptoService } from "../crypto/crypto.service";
import { postCrmWebhook } from "../whatsapp/crm-webhook";
import { leadExportBody, postLeadExport } from "./lead-export";
import { checkedAddress, SafeUrlError } from "../common/safe-url";
import { fetchListingCsv, ListingFetchError } from "../listings/listing-csv-url";
import { listingData } from "../listings/listing-data";
import { LISTING_IMPORT_TX } from "../listings/listing-tx";
import { KnowledgeIngest } from "../knowledge/knowledge-ingest";
import { KnowledgeSearch, runKnowledgeTool } from "../knowledge/knowledge-search";
import { LlmService } from "../llm/llm";
import { LifecycleMail, type LifecycleKind } from "../mail/lifecycle-mail";
import { appOrigin, deliverAuthMail, mailConfigured, mailLocale, tokenExpiryMail, tokenRevokedMail } from "../mail/mailer";
import { BillingService } from "../billing/billing";
import type { PaddleEvent } from "../billing/paddle-webhook";
import { OnboardingService, primaryConnection } from "../onboarding/onboarding";
import { normalizePhone, toWhatsappNumber } from "../common/phone";
import { PrismaService } from "../common/prisma.service";
import { isWaMessageUnique } from "../whatsapp/webhook-inbox";
import { WhatsAppService, WhatsappPermanentError, WhatsappUnauthorizedError, redactTokens } from "../whatsapp/whatsapp";
import { normalizeSlug } from "../admin/admin-console";
import { isUniqueViolation } from "../common/prisma-errors";
import { MEMBERSHIP_SELECT, defaultMembership, type MembershipRow } from "../workspace/membership";
import { withSystemScope, withWorkspace } from "../workspace/workspace-scope";
import { OnboardingStates } from "../onboarding/onboarding-state";
import { agentCap, planLimit } from "../billing/plan-limits";

export { normalizePhone };

type Channel = "simulator" | "whatsapp";

const OPTED_OUT_MESSAGE = "This lead opted out. No further messages will be sent until they reply START.";
const USAGE_PASS_INTERVAL_MS = 60 * 60 * 1000;
const WINDOW_CLOSED_MESSAGE = "Window closed, template only";

/** One scheduler tick across API instances. pg_try_advisory_xact_lock(int, int). */
const SCHEDULER_LOCK_KEY_1 = 8142;
const SCHEDULER_LOCK_KEY_2 = 1;
/** Shared with the pg-boss scheduler queue so a tick is not expired while its transaction is open. */
export const SCHEDULER_TICK_TIMEOUT_MS = 60_000;

export interface ForwardingConfirmation {
  id: string;
  receivedAt: Date;
  requester: string | null;
  code: string | null;
  link: string | null;
}

export interface InboundReview {
  id: string;
  subject: string;
  fromAddress: string;
  receivedAt: Date;
  parseStatus: string;
  status: string;
  portal: string | null;
  conversationId: string | null;
}

interface Inbound {
  phone: string;
  text: string;
  selectionId?: string | null;
  buttonPayload?: string | null;
  profileName?: string;
  waMessageId?: string;
  channel: Channel;
  voice?: boolean;
  transcriptHint?: string;
  audioBase64?: string;
  mimeType?: string;
  mediaId?: string;
  workspaceId?: string | null;
  /** The workspace number the message arrived on. */
  phoneNumberId?: string;
}

@Injectable()
export class DeskService implements OnModuleInit {
  private readonly log = new Logger(DeskService.name);
  private readonly testSendAt = new Map<string, number>();
  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly progress: OnboardingStates;
  private readonly billing: BillingService;
  private readonly lifecycle: LifecycleMail;
  /** Usage notices, lifecycle mail, and overage run hourly; the scheduler ticks every 15s. */
  private lastUsagePassAt = 0;
  private feedsRunning = false;
  private viewingReminderScheduler: ((conversationId: string, startsAt: string, at: Date) => Promise<void>) | null = null;
  private crmEnqueue: ((id: string) => Promise<void>) | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly whatsapp: WhatsAppService,
    private readonly llm: LlmService,
    private readonly onboarding: OnboardingService,
    @Optional() private readonly knowledge?: KnowledgeIngest,
    @Optional() private readonly knowledgeSearch?: KnowledgeSearch,
    @Optional() private readonly audit?: AuditLog,
  ) {
    this.progress = new OnboardingStates(prisma);
    this.billing = new BillingService(prisma);
    this.lifecycle = new LifecycleMail(prisma);
  }

  /** Platform defaults for a new workspace and for signup. Missing table reads as unset. */
  async platformSettings(): Promise<Record<string, string>> {
    return readSettingMap(this.prisma);
  }

  /** Fire and forget from a request: the hourly sweep retries what this misses. */
  sendLifecycleMail(workspaceId: string, kind: LifecycleKind): void {
    if (!productMode()) return;
    void this.lifecycle.send(workspaceId, kind).catch((error: unknown) => {
      this.log.warn(`Lifecycle mail ${kind} failed for workspace ${workspaceId}: ${error instanceof Error ? error.message.slice(0, 200) : "error"}`);
    });
  }

  billingState(workspaceId?: string | null) {
    return this.billing.summary(this.requiredWorkspace(workspaceId));
  }

  /** Starts the shadow trial and closes the wizard's billing step. Pass `now` from a test so the length does not follow the wall clock. */
  async startTrial(workspaceId?: string | null, now = new Date()) {
    const id = this.requiredWorkspace(workspaceId);
    const billing = await this.billing.startTrial(id, now);
    const onboarding = await this.progress.complete(id, "billing");
    return { ...billing, onboarding };
  }

  billingCheckout(workspaceId: string | null | undefined, body: { plan?: unknown; interval?: unknown }, callerEmail?: string | null) {
    return this.billing.checkout(this.requiredWorkspace(workspaceId), body ?? {}, callerEmail);
  }

  applyPaddleEvent(event: PaddleEvent) {
    return this.billing.applyPaddleEvent(event);
  }

  billingPortal(workspaceId: string | null | undefined) {
    return this.billing.portal(this.requiredWorkspace(workspaceId));
  }

  /** Admin console only. The caller has already checked the admin key. */
  get guarantee(): Pick<BillingService, "guaranteeReport" | "guaranteeRefunds" | "recordGuaranteeRefund"> {
    return this.billing;
  }

  async runBillingJobs(
    now = new Date(),
  ): Promise<{ trialsExpired: number; usageNotices: number; lifecycleMails: number; overageCharged: number }> {
    const outcome = { trialsExpired: 0, usageNotices: 0, lifecycleMails: 0, overageCharged: 0 };
    if (!productMode()) return outcome;
    try {
      outcome.trialsExpired = await this.billing.expireTrials(now);
      if (outcome.trialsExpired) this.log.log(`Ended ${outcome.trialsExpired} shadow trial(s)`);
    } catch (error) {
      this.log.warn(`Trial expiry pass failed: ${error instanceof Error ? error.message.slice(0, 200) : "error"}`);
    }
    try {
      const forced = await this.billing.enforceDunning(now);
      if (forced) this.log.log(`Forced shadow on ${forced} past-due workspace(s)`);
    } catch (error) {
      this.log.warn(`Dunning pass failed: ${error instanceof Error ? error.message.slice(0, 200) : "error"}`);
    }
    if (now.getTime() - this.lastUsagePassAt < USAGE_PASS_INTERVAL_MS) return outcome;
    this.lastUsagePassAt = now.getTime();
    try {
      outcome.usageNotices = await this.billing.runUsageNotices(now);
    } catch (error) {
      this.log.warn(`Usage notice pass failed: ${error instanceof Error ? error.message.slice(0, 200) : "error"}`);
    }
    try {
      outcome.lifecycleMails = await this.lifecycle.run(now);
    } catch (error) {
      this.log.warn(`Lifecycle mail pass failed: ${error instanceof Error ? error.message.slice(0, 200) : "error"}`);
    }
    try {
      outcome.overageCharged = (await this.billing.runOverageCharges(now)).charged;
    } catch (error) {
      this.log.warn(`Overage pass failed: ${error instanceof Error ? error.message.slice(0, 200) : "error"}`);
    }
    return outcome;
  }

  private knowledgeOrThrow(): KnowledgeIngest {
    if (!this.knowledge) throw new ServiceUnavailableException("Knowledge is not available");
    return this.knowledge;
  }

  knowledgeSources(workspaceId?: string | null) {
    return this.knowledgeOrThrow().list(this.requiredWorkspace(workspaceId));
  }

  createKnowledgeNote(workspaceId: string | null | undefined, input: { title?: unknown; text?: unknown }) {
    return this.knowledgeOrThrow().createNote(this.requiredWorkspace(workspaceId), input);
  }

  updateKnowledgeNote(workspaceId: string | null | undefined, id: string, input: { title?: unknown; text?: unknown }) {
    return this.knowledgeOrThrow().updateNote(this.requiredWorkspace(workspaceId), id, input);
  }

  removeKnowledgeSource(workspaceId: string | null | undefined, id: string) {
    return this.knowledgeOrThrow().remove(this.requiredWorkspace(workspaceId), id);
  }

  uploadKnowledgeFile(workspaceId: string | null | undefined, input: { buffer: unknown; name?: unknown }) {
    return this.knowledgeOrThrow().createFile(this.requiredWorkspace(workspaceId), input);
  }

  confirmKnowledgePlan(workspaceId: string | null | undefined, id: string) {
    return this.knowledgeOrThrow().confirmPaymentPlan(this.requiredWorkspace(workspaceId), id);
  }

  retryKnowledgeSource(workspaceId: string | null | undefined, id: string) {
    return this.knowledgeOrThrow().retry(this.requiredWorkspace(workspaceId), id);
  }

  saveKnowledgeWebsite(workspaceId: string | null | undefined, input: { url?: unknown }) {
    return this.knowledgeOrThrow().saveWebsite(this.requiredWorkspace(workspaceId), input);
  }

  onboardingState(workspaceId?: string | null) {
    return this.progress.view(this.requiredWorkspace(workspaceId));
  }

  setOnboardingStep(workspaceId: string | null | undefined, step: unknown) {
    return this.progress.setCurrent(this.requiredWorkspace(workspaceId), step);
  }

  async viewedOnboardingStep(workspaceId: string | null | undefined, step: unknown) {
    await this.progress.viewed(this.requiredWorkspace(workspaceId), step);
    return { ok: true };
  }

  async completeOnboardingStep(workspaceId: string | null | undefined, step: unknown) {
    const id = this.requiredWorkspace(workspaceId);
    const view = await this.progress.complete(id, step);
    if (step === "golive") this.sendLifecycleMail(id, "golive");
    return view;
  }

  skipOnboardingStep(workspaceId: string | null | undefined, step: unknown, options: { confirm?: boolean } = {}) {
    return this.progress.skip(this.requiredWorkspace(workspaceId), step, options);
  }

  goLiveState(workspaceId?: string | null) {
    return this.progress.goLive(this.requiredWorkspace(workspaceId));
  }

  /** This month's lead conversations against the caps in force. A trial past 100 stays soft. */
  conversationUsage(workspaceId: string) {
    return this.billing.usageForWorkspace(workspaceId);
  }

  /**
   * Product workspaces leave shadow only when the live checklist passes. Billing is checked
   * last so a 403 `billing_required` means every other row is already fixed.
   */
  private async assertCanGoLive(workspaceId: string) {
    const report = await this.progress.goLive(workspaceId);
    const missing = failingChecks(report, "live");
    const others = missing.filter((check) => check !== "billing");
    if (missing.length) await this.progress.trackLiveBlocked(workspaceId, missing);
    if (others.length) {
      throw new BadRequestException({ code: "golive_blocked", field: "shadowMode", message: "Finish the checklist before replying without approval", missing: others });
    }
    if (missing.includes("billing")) {
      throw new ForbiddenException({ code: "billing_required", field: "shadowMode", message: "Choose a plan before replying without approval", missing });
    }
  }

  /** pg-boss registers this once the queue is up. A down queue leaves the scheduler tick to send the reminder. */
  setViewingReminderScheduler(schedule: (conversationId: string, startsAt: string, at: Date) => Promise<void>): void {
    this.viewingReminderScheduler = schedule;
  }

  /** pg-boss registers this once the queue is up. A failed enqueue leaves the row pending for the sweep. */
  setCrmEnqueue(enqueue: (id: string) => Promise<void>): void {
    this.crmEnqueue = enqueue;
  }

  async onModuleInit() {
    if (productMode()) {
      await this.removeEmptyDemoWorkspace();
      await this.ensureSuperadmin();
      return;
    }
    await this.ensureSeed();
  }

  /** Drop the migration's empty Meridian `demo` row. Product mode only, and only when nothing references it. */
  private async removeEmptyDemoWorkspace() {
    if (!productMode() || !hasWorkspaceModel(this.prisma)) return;
    await withSystemScope(async () => await this.removeEmptyDemoWorkspaceUnscoped());
  }

  private async removeEmptyDemoWorkspaceUnscoped() {
    const byId = await this.prisma.workspace.findUnique({ where: { id: DEMO_WORKSPACE_ID } });
    const demo = byId ?? (await this.prisma.workspace.findUnique({ where: { slug: "demo" } }));
    if (!demo) return;
    if (demo.id !== DEMO_WORKSPACE_ID && demo.slug !== "demo") return;
    const id = String(demo.id);
    if (await this.demoHasDependents(id)) return;
    await this.prisma.workspace.delete({ where: { id } });
    this.log.log("Removed empty demo workspace");
  }

  private async demoHasDependents(workspaceId: string): Promise<boolean> {
    const delegates = [
      this.prisma.user,
      this.prisma.agent,
      this.prisma.listing,
      this.prisma.conversation,
      this.prisma.costEvent,
      this.prisma.whatsAppConnection,
      this.prisma.whatsAppTemplate,
      this.prisma.authToken,
    ];
    for (const delegate of delegates) {
      if ((await this.rowsForWorkspace(delegate, workspaceId)) > 0) return true;
    }
    return false;
  }

  private async rowsForWorkspace(delegate: unknown, workspaceId: string): Promise<number> {
    if (!delegate || typeof delegate !== "object") return 0;
    const api = delegate as {
      count?: (args: { where: { workspaceId: string } }) => Promise<number>;
      findMany?: (args: { where: { workspaceId: string } }) => Promise<unknown[]>;
      findUnique?: (args: { where: { workspaceId: string } }) => Promise<unknown>;
    };
    if (typeof api.count === "function") return api.count({ where: { workspaceId } });
    if (typeof api.findMany === "function") return (await api.findMany({ where: { workspaceId } })).length;
    if (typeof api.findUnique === "function") return (await api.findUnique({ where: { workspaceId } })) ? 1 : 0;
    return 0;
  }

  async ensureSeed() {
    if (productMode()) return;
    const settings = await this.prisma.settings.findUnique({ where: { id: 1 } });
    if (!settings) {
      await this.prisma.settings.create({
        data: {
          id: 1,
          brokerageName: "Meridian Properties",
          slaMinutes: DEFAULT_SLA_MINUTES,
          shadowMode: false,
          managerName: SEED_MANAGER.name,
          managerPhone: SEED_MANAGER.phone,
        },
      });
    }
    const current = await this.prisma.settings.findUnique({ where: { id: 1 } });
    if (hasWorkspaceModel(this.prisma) && current) {
      const existing = await this.prisma.workspace.findUnique({ where: { id: DEMO_WORKSPACE_ID } });
      if (!existing) {
        await this.prisma.workspace.create({
          data: demoWorkspaceCreate(current) as unknown as Prisma.WorkspaceUncheckedCreateInput,
        });
      }
      await this.ensureSuperadmin();
    }
    const agents = await this.prisma.agent.count(hasWorkspaceModel(this.prisma) ? { where: { workspaceId: DEMO_WORKSPACE_ID } } : undefined);
    if (agents === 0) {
      await this.prisma.agent.createMany({
        data: SEED_AGENTS.map((agent) => seedAgentRow(agent, DEMO_WORKSPACE_ID)),
      });
    }
    const listings = await this.prisma.listing.count(
      hasWorkspaceModel(this.prisma) ? { where: { workspaceId: DEMO_WORKSPACE_ID } } : undefined,
    );
    if (listings === 0) {
      await this.prisma.listing.createMany({
        data: SEED_LISTINGS.map((listing) => ({ ...listing, workspaceId: DEMO_WORKSPACE_ID })),
      });
      return;
    }
    await this.refreshSeedBuildings();
  }

  /** Rename leftover "Demo …" seed buildings without touching a customised row. */
  private async refreshSeedBuildings() {
    for (const listing of SEED_LISTINGS) {
      const row = hasWorkspaceModel(this.prisma)
        ? await this.prisma.listing.findFirst({ where: { workspaceId: DEMO_WORKSPACE_ID, ref: listing.ref } })
        : await this.prisma.listing.findUnique({ where: { ref: listing.ref } as Prisma.ListingWhereUniqueInput });
      if (!row) {
        await this.prisma.listing.create({
          data: { ...listing, workspaceId: DEMO_WORKSPACE_ID },
        });
        continue;
      }
      const legacy = row.building === "Demo Tower" || row.building.includes("Demo");
      if (!legacy || row.building === listing.building) continue;
      await this.prisma.listing.update({
        where: (hasWorkspaceModel(this.prisma) ? { id: row.id } : { ref: listing.ref }) as Prisma.ListingWhereUniqueInput,
        data: { building: listing.building, description: listing.description },
      });
    }
  }

  async resetDemo(workspaceId?: string | null) {
    if (productMode()) throw new ForbiddenException("Reset is only available for the demo workspace");
    const workspace = await this.getSettings(workspaceId);
    assertDemoReset(workspace);
    const run = async (db: PrismaService) => {
      if (workspace.legacy) {
        await db.costEvent.deleteMany();
        await db.message.deleteMany();
        await db.conversation.deleteMany();
        await db.listing.deleteMany();
        await db.agent.deleteMany();
        await db.agent.createMany({ data: SEED_AGENTS.map((agent) => seedAgentRow(agent, DEMO_WORKSPACE_ID)) });
        await db.listing.createMany({ data: SEED_LISTINGS.map((listing) => ({ ...listing, workspaceId: DEMO_WORKSPACE_ID })) });
        await db.settings.update({ where: { id: 1 }, data: { rrCursor: 0 } });
        return;
      }
      const id = workspace.id;
      await db.message.deleteMany({ where: { conversation: { workspaceId: id } } });
      await db.costEvent.deleteMany({ where: { workspaceId: id } });
      await db.conversation.deleteMany({ where: { workspaceId: id } });
      await db.listing.deleteMany({ where: { workspaceId: id } });
      await db.agent.deleteMany({ where: { workspaceId: id } });
      await db.agent.createMany({ data: SEED_AGENTS.map((agent) => seedAgentRow(agent, id)) });
      await db.listing.createMany({ data: SEED_LISTINGS.map((listing) => ({ ...listing, workspaceId: id })) });
      await db.workspace.update({ where: { id }, data: { rrCursor: 0 } });
      await db.settings.update({ where: { id: 1 }, data: { rrCursor: 0 } });
    };
    if (typeof this.prisma.$transaction === "function") {
      await this.prisma.$transaction((tx) => run(tx as PrismaService));
    } else {
      await run(this.prisma);
    }
    return { ok: true };
  }

  private whatsappHealthAt = 0;
  private whatsappHealthUp = false;

  async health() {
    return {
      ok: true,
      llm: this.llm.provider,
      gemini: this.llm.provider === "gemini" && this.llm.configured,
      whatsapp: await this.whatsappProbe(),
      time: new Date().toISOString(),
    };
  }

  /** The deploy probe must not query Postgres on every request. */
  private async whatsappProbe(): Promise<boolean> {
    if (productMode()) return false;
    const now = Date.now();
    if (now - this.whatsappHealthAt < 5_000) return this.whatsappHealthUp;
    const value = Boolean(await this.onboarding.context("demo"));
    this.whatsappHealthAt = Date.now();
    this.whatsappHealthUp = value;
    return value;
  }

  signupConfig() {
    return this.onboarding.publicConfig();
  }

  connectionStatus(workspaceId?: string | null) {
    return this.onboarding.status(this.requestWorkspace(workspaceId));
  }

  completeSignup(
    input: { code: string; phoneNumberId: string; wabaId: string; businessId?: string; label?: string },
    workspaceId?: string | null,
  ) {
    return this.onboarding.complete(input, this.requestWorkspace(workspaceId));
  }

  connectManual(
    input: { wabaId?: string; phoneNumberId?: string; token?: string; label?: string },
    workspaceId?: string | null,
  ) {
    return this.onboarding.connectManual(input, this.requestWorkspace(workspaceId));
  }

  listTemplates(workspaceId?: string | null) {
    return this.onboarding.listTemplates(this.requestWorkspace(workspaceId));
  }

  syncTemplates(workspaceId?: string | null) {
    return this.onboarding.syncTemplates(this.requestWorkspace(workspaceId));
  }

  submitTemplates(workspaceId?: string | null) {
    return this.onboarding.submitDefaultTemplates(this.requestWorkspace(workspaceId));
  }

  setSystemUserToken(workspaceId: string | null | undefined, token: string, phoneNumberId?: string) {
    return this.onboarding.setSystemUserToken(this.requestWorkspace(workspaceId), token, phoneNumberId);
  }

  disconnectWhatsapp(workspaceId?: string | null, phoneNumberId?: string) {
    return this.onboarding.disconnect(this.requestWorkspace(workspaceId), phoneNumberId);
  }

  /**
   * Sends one message from a connected number to the manager's own mobile.
   * Free-form text when the manager wrote in during the last 24 hours, otherwise the approved
   * follow-up template. The thread is marked isTest so it never counts as a lead.
   */
  async sendWhatsappTest(workspaceId: string | null | undefined, body: { phoneNumberId?: unknown } = {}) {
    const settings = await this.getSettings(this.requestWorkspace(workspaceId));
    const phone = settings.managerPhone?.trim() ? normalizePhone(settings.managerPhone) : "";
    if (!phone) {
      throw new BadRequestException({ code: "manager_phone_required", field: "managerPhone", message: "Add your mobile number in Settings first" });
    }
    const requested = typeof body?.phoneNumberId === "string" ? body.phoneNumberId.trim() : "";
    const { numbers } = await this.onboarding.status(settings.id);
    const number = requested ? numbers.find((row) => row.phoneNumberId === requested) : numbers[0];
    if (!number?.phoneNumberId) {
      if (requested) throw new NotFoundException({ code: "number_unknown", message: "That number is not on this workspace" });
      throw new BadRequestException({ code: "whatsapp_required", message: "Connect WhatsApp first" });
    }
    if (number.tokenStatus === "invalid" || number.tokenStatus === "expired") {
      throw new ConflictException({ code: "token_invalid", message: "Reconnect WhatsApp before sending a test" });
    }
    const ctx = await this.onboarding.context(settings.id, number.phoneNumberId);
    if (!ctx || ctx.phoneNumberId !== number.phoneNumberId) {
      throw new BadRequestException({ code: "whatsapp_required", message: "Connect WhatsApp first" });
    }

    const conversation = await this.testThread(settings, phone, number.phoneNumberId);
    const windowOpen = serviceWindowIsOpen(await this.lastLeadInbound(conversation.id));
    const language = conversation.language === "ar" ? "ar" : "en";
    const brand = settings.brokerageName || settings.name;
    const text =
      language === "ar"
        ? `رسالة تجريبية من ${brand}. واتساب متصل ويعمل.`
        : `Test message from ${brand}. WhatsApp is connected and sending.`;
    let via: "text" | "template" = "text";
    let waMessageId: string;
    const lastTest = this.testSendAt.get(settings.id) ?? 0;
    if (Date.now() - lastTest < TEST_SEND_GAP_MS) {
      throw new HttpException({ code: "test_too_soon", message: "Wait a few seconds before sending another test" }, 429);
    }
    try {
      if (windowOpen) {
        this.testSendAt.set(settings.id, Date.now());
        waMessageId = await this.whatsapp.sendOutbound(ctx, phone, { text });
      } else {
        if (!(await this.onboarding.approvedTemplate(settings.id, "lead_followup_v1", language))) {
          throw new ConflictException({
            code: "test_needs_window",
            message: "Send any WhatsApp message to your business number first, then try again",
          });
        }
        via = "template";
        this.testSendAt.set(settings.id, Date.now());
        const params = language === "ar" ? [settings.managerName || brand, "رسالة تجريبية"] : [settings.managerName || brand, "this test message"];
        waMessageId = await this.whatsapp.sendTemplate(ctx, phone, "lead_followup_v1", language, params);
      }
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      if (error instanceof WhatsappUnauthorizedError) {
        await this.noteTokenInvalid(settings.id, number.phoneNumberId);
        throw new ConflictException({ code: "token_invalid", message: "Reconnect WhatsApp before sending a test" });
      }
      const reason = sendFailureReason(error);
      this.log.warn(`Test send failed for workspace ${settings.id}: ${reason}`);
      throw new ServiceUnavailableException({ code: "test_failed", message: `Meta did not accept the test: ${reason}` });
    }
    await this.prisma.message.create({
      data: {
        conversationId: conversation.id,
        audience: "lead",
        phone,
        direction: "out",
        body: via === "text" ? text : "lead_followup_v1",
        kind: via === "text" ? "text" : "template",
        status: "sent",
        waMessageId,
        meta: { source: "test_send" } as Prisma.InputJsonValue,
      },
    });
    return { sent: true, via, isTest: true, conversationId: conversation.id, phoneNumberId: number.phoneNumberId };
  }

  private async testThread(settings: ResolvedWorkspace, phone: string, phoneNumberId: string) {
    const existing = await this.findByPhone(settings, phone);
    if (existing) {
      if (existing.isTest && existing.phoneNumberId === phoneNumberId) return existing;
      return this.prisma.conversation.update({ where: { id: existing.id }, data: { isTest: true, phoneNumberId } });
    }
    try {
      return await this.prisma.conversation.create({
        data: {
          workspaceId: settings.id,
          leadPhone: phone,
          channel: "whatsapp",
          state: emptyState() as unknown as Prisma.InputJsonValue,
          status: "new",
          isTest: true,
          phoneNumberId,
        },
      });
    } catch (error) {
      const raced = isUniqueViolation(error, "leadPhone") ? await this.findByPhone(settings, phone) : null;
      if (!raced) throw error;
      return this.prisma.conversation.update({ where: { id: raced.id }, data: { isTest: true, phoneNumberId } });
    }
  }

  acceptsWebhookPhone(phoneNumberId: string) {
    return this.onboarding.acceptsPhoneNumber(phoneNumberId);
  }

  async getSettings(workspaceId?: string | null): Promise<ResolvedWorkspace> {
    if (productMode()) return this.productSettings(workspaceId);
    await this.ensureSeed();
    if (!hasWorkspaceModel(this.prisma)) {
      const row = await this.prisma.settings.findUniqueOrThrow({ where: { id: 1 } });
      return fromSettings(row);
    }
    const key = workspaceId?.trim() || DEMO_WORKSPACE_ID;
    const row =
      (await this.prisma.workspace.findUnique({ where: { id: key } })) ??
      (await this.prisma.workspace.findUnique({ where: { slug: key } }));
    if (!row) throw new NotFoundException("Workspace not found");
    return fromWorkspace(row);
  }

  async updateSettings(patch: Record<string, unknown>, workspaceId?: string | null, actorEmail?: string | null) {
    const workspace = await this.getSettings(workspaceId);
    const data: Prisma.SettingsUpdateInput = {};
    if (typeof patch.brokerageName === "string" && patch.brokerageName.trim()) {
      data.brokerageName = patch.brokerageName.trim();
    }
    if (typeof patch.name === "string" && patch.name.trim()) data.brokerageName = data.brokerageName ?? patch.name.trim();
    if (typeof patch.slaMinutes === "number" && patch.slaMinutes >= 0.1 && patch.slaMinutes <= 24 * 60) {
      data.slaMinutes = patch.slaMinutes;
    }
    // A forced shadow is shown as on. Echoing it back must not overwrite the owner's own choice.
    if (typeof patch.shadowMode === "boolean" && !(workspace.shadowForced && patch.shadowMode === workspace.shadowMode)) {
      data.shadowMode = patch.shadowMode;
    }
    if (typeof patch.managerName === "string") data.managerName = patch.managerName.trim();
    if (typeof patch.managerPhone === "string") data.managerPhone = normalizePhone(patch.managerPhone);
    const beforePatch = {
      beforeMedianMinutes: optionalMetric(patch.beforeMedianMinutes),
      beforeUnansweredPct: optionalMetric(patch.beforeUnansweredPct),
      beforeSlowPct: optionalMetric(patch.beforeSlowPct),
      beforeCostPerLeadAed: optionalMetric(patch.beforeCostPerLeadAed),
      beforeLeadsPerMonth:
        patch.beforeLeadsPerMonth === null
          ? null
          : typeof patch.beforeLeadsPerMonth === "number" && Number.isFinite(patch.beforeLeadsPerMonth)
            ? Math.round(patch.beforeLeadsPerMonth)
            : undefined,
    };
    if (typeof beforePatch.beforeMedianMinutes === "number") data.beforeMedianMinutes = beforePatch.beforeMedianMinutes;
    if (typeof beforePatch.beforeUnansweredPct === "number") data.beforeUnansweredPct = beforePatch.beforeUnansweredPct;
    if (typeof beforePatch.beforeSlowPct === "number") data.beforeSlowPct = beforePatch.beforeSlowPct;
    if (typeof beforePatch.beforeCostPerLeadAed === "number") data.beforeCostPerLeadAed = beforePatch.beforeCostPerLeadAed;
    if (typeof beforePatch.beforeLeadsPerMonth === "number") data.beforeLeadsPerMonth = beforePatch.beforeLeadsPerMonth;
    const questionSteps = Array.isArray(patch.questionSteps)
      ? normalizeQuestionSteps(patch.questionSteps as QuestionStep[])
      : undefined;
    const areaCheck = patch.areas !== undefined ? checkedAreas(patch.areas) : null;
    const faqCheck = patch.faqs !== undefined ? checkedFaqs(patch.faqs) : null;
    const payloadErrors = [...(areaCheck?.errors ?? []), ...(faqCheck?.errors ?? [])];
    if (payloadErrors.length) throw fieldErrors(payloadErrors);
    const faqs = faqCheck?.faqs;
    const greetingEn = optionalText(patch.greetingEn);
    const greetingAr = optionalText(patch.greetingAr);
    const optOutEn = optionalText(patch.optOutEn);
    const optOutAr = optionalText(patch.optOutAr);
    const disclosureEn = optionalText(patch.disclosureEn);
    const disclosureAr = optionalText(patch.disclosureAr);
    if (productMode()) assertDisclosureIdentifiesAssistant(disclosureEn, disclosureAr);
    const agentHint = typeof patch.agentHint === "boolean" ? patch.agentHint : undefined;
    const reportRecipients = Array.isArray(patch.reportRecipients) ? normalizeReportRecipients(patch.reportRecipients) : undefined;
    const complaintKeywords = Array.isArray(patch.complaintKeywords)
      ? patch.complaintKeywords.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean)
      : undefined;
    const vipBudgetAed =
      patch.vipBudgetAed === null
        ? null
        : typeof patch.vipBudgetAed === "number" && Number.isFinite(patch.vipBudgetAed)
          ? patch.vipBudgetAed > 0
            ? Math.round(patch.vipBudgetAed)
            : null
          : undefined;
    const exportUrl = await leadExportUrlPatch(patch.leadExportUrl);
    const crmUrl = productMode() ? await crmWebhookUrlPatch(patch.crmWebhookUrl) : undefined;
    const crmSecret =
      productMode() && typeof patch.crmWebhookSecret === "string"
        ? patch.crmWebhookSecret.trim()
          ? new CryptoService().encrypt(patch.crmWebhookSecret.trim().slice(0, 200))
          : null
        : undefined;
    const exportSecret =
      typeof patch.leadExportSecret === "string"
        ? patch.leadExportSecret.trim()
          ? new CryptoService().encrypt(patch.leadExportSecret.trim())
          : null
        : undefined;
    const profile = profilePatch(patch, workspace.closedDates);
    const nextAreas = areaCheck ? areaCheck.areas : workspace.areas;
    const nextShadow = typeof patch.shadowMode === "boolean" ? patch.shadowMode : workspace.shadowMode;
    const leavingShadow = workspace.shadowMode && nextShadow === false;
    const enteringShadow = !workspace.shadowMode && nextShadow === true && data.shadowMode === true;
    const clearingWhileLive = !nextShadow && Array.isArray(patch.areas) && nextAreas.length === 0;
    const markingLive = patch.liveSince != null && String(patch.liveSince).trim() !== "";
    if (nextAreas.length === 0 && (leavingShadow || clearingWhileLive || markingLive)) {
      throw new BadRequestException("Add at least one area before going live");
    }
    if (productMode() && !workspace.legacy && (leavingShadow || markingLive)) await this.assertCanGoLive(workspace.id);
    if (!workspace.legacy) {
      const areas = areaCheck?.areas;
      await this.prisma.workspace.update({
        where: { id: workspace.id },
        data: {
          brandName: typeof data.brokerageName === "string" ? data.brokerageName : undefined,
          name: typeof patch.name === "string" && patch.name.trim() ? patch.name.trim() : undefined,
          slaMinutes: typeof data.slaMinutes === "number" ? data.slaMinutes : undefined,
          shadowMode: typeof data.shadowMode === "boolean" ? data.shadowMode : undefined,
          ...(enteringShadow ? { liveSince: null } : {}),
          managerName: typeof data.managerName === "string" ? data.managerName : undefined,
          managerPhone: typeof data.managerPhone === "string" ? data.managerPhone : undefined,
          approverName: typeof patch.approverName === "string" ? patch.approverName.trim() : undefined,
          approverPhone: typeof patch.approverPhone === "string" ? normalizePhone(patch.approverPhone) : undefined,
          // The plan sets the cost cap in product mode; an owner cannot raise it from Settings.
          llmMonthlyCapUsd: !productMode() && typeof patch.llmMonthlyCapUsd === "number" ? patch.llmMonthlyCapUsd : undefined,
          ...profile,
          areas: areas as Prisma.InputJsonValue | undefined,
          beforeMedianMinutes: beforePatch.beforeMedianMinutes,
          beforeUnansweredPct: beforePatch.beforeUnansweredPct,
          beforeSlowPct: beforePatch.beforeSlowPct,
          beforeCostPerLeadAed: beforePatch.beforeCostPerLeadAed,
          beforeLeadsPerMonth: beforePatch.beforeLeadsPerMonth,
          ...(exportUrl !== undefined ? { leadExportUrl: exportUrl } : {}),
          ...(exportSecret !== undefined ? { leadExportSecretEnc: exportSecret } : {}),
          ...(crmUrl !== undefined ? { crmWebhookUrl: crmUrl } : {}),
          ...(crmSecret !== undefined ? { crmWebhookSecretEnc: crmSecret } : {}),
          ...(complaintKeywords !== undefined ? { complaintKeywords: complaintKeywords as unknown as Prisma.InputJsonValue } : {}),
          ...(vipBudgetAed !== undefined ? { vipBudgetAed } : {}),
          ...(questionSteps !== undefined
            ? { questionSteps: questionSteps === null ? Prisma.JsonNull : (questionSteps as unknown as Prisma.InputJsonValue) }
            : {}),
          ...(faqs !== undefined ? { faqs: faqs as unknown as Prisma.InputJsonValue } : {}),
          ...(greetingEn !== undefined ? { greetingEn } : {}),
          ...(greetingAr !== undefined ? { greetingAr } : {}),
          ...(optOutEn !== undefined ? { optOutEn } : {}),
          ...(optOutAr !== undefined ? { optOutAr } : {}),
          ...(disclosureEn !== undefined ? { disclosureEn } : {}),
          ...(disclosureAr !== undefined ? { disclosureAr } : {}),
          ...(agentHint !== undefined ? { agentHint } : {}),
          ...(reportRecipients !== undefined ? { reportRecipients: reportRecipients as unknown as Prisma.InputJsonValue } : {}),
          ...(productMode() && typeof patch.portalEmailEnabled === "boolean" ? { portalEmailEnabled: patch.portalEmailEnabled } : {}),
          ...(productMode() && typeof patch.followUpsEnabled === "boolean" ? { followUpsEnabled: patch.followUpsEnabled } : {}),
          ...(productMode() && typeof patch.reportOwnerFallback === "boolean" ? { reportOwnerFallback: patch.reportOwnerFallback } : {}),
        },
      });
      if (workspace.slug === "demo" && !productMode()) {
        await this.prisma.settings.update({ where: { id: 1 }, data });
      }
      if (productMode() && leavingShadow) await this.progress.trackLive(workspace.id);
      if (productMode() && enteringShadow && this.audit) {
        await this.audit.record({
          actorEmail: actorEmail?.trim() || "owner",
          action: "workspace.shadow",
          workspaceId: workspace.id,
          targetId: workspace.id,
        });
      }
      if (faqs !== undefined) await this.knowledge?.touchFaqs(workspace.id);
      return this.getSettings(workspace.id);
    }
    await this.prisma.settings.update({ where: { id: 1 }, data });
    return this.getSettings();
  }

  async listAgents(workspaceId?: string | null) {
    const workspace = await this.getSettings(workspaceId);
    if (workspace.legacy) return this.prisma.agent.findMany({ orderBy: { sortOrder: "asc" } });
    return this.prisma.agent.findMany({ where: { workspaceId: workspace.id }, orderBy: { sortOrder: "asc" } });
  }

  /**
   * Roster row for handoff alerts. The login invite is separate; a duplicate number is left as-is.
   */
  async ensureHandoffAgent(workspaceId: string, input: { email: string; phone: string; name?: string }) {
    const phone = requireE164(input.phone);
    const workspace = await this.getSettings(workspaceId);
    const existing = await this.listAgents(workspace.legacy ? undefined : workspace.id);
    if (existing.some((agent) => agent.phone === phone)) return { created: false as const };
    const local = input.email.split("@")[0]?.replace(/[._+-]+/g, " ").trim() || "Agent";
    const name = input.name?.trim() || local;
    try {
      await this.createAgent(
        {
          name,
          phone,
          languages: ["en", "ar"],
          areas: workspace.areas.map((area) => area.name),
        },
        workspaceId,
      );
    } catch (error) {
      if (error instanceof ConflictException) {
        const body = error.getResponse();
        if (body && typeof body === "object" && (body as { code?: string }).code === "duplicate_phone") return { created: false as const };
      }
      throw error;
    }
    return { created: true as const };
  }

  async createAgent(
    input: {
      name: string;
      phone: string;
      languages: Language[];
      areas: string[];
      gender?: string | null;
      isFallback?: boolean;
      maxOpenLeads?: number | null;
      active?: boolean;
      brn?: string | null;
      specialities?: unknown;
    },
    workspaceId?: string | null,
    options: { capChecked?: boolean } = {},
  ) {
    const workspace = await this.getSettings(workspaceId);
    const allowed = new Set(workspace.areas.map((area) => area.name));
    const existing = await this.listAgents(workspace.legacy ? undefined : workspace.id);
    const name = agentName(input.name);
    const phone = requireE164(input.phone);
    const languages = agentLanguages(input.languages);
    const specialities = input.specialities === undefined ? [] : agentSpecialities(input.specialities);
    if (existing.some((agent) => agent.phone === phone)) {
      throw new ConflictException({ code: "duplicate_phone", field: "phone", message: "Another agent already uses that number" });
    }
    const active = input.active !== false;
    const cap = agentCap(workspace.plan, workspace);
    if (!options.capChecked && active && cap !== null && existing.filter((agent) => agent.active).length >= cap) {
      throw planLimit(cap);
    }
    const sortOrder = existing.reduce((max, agent) => Math.max(max, agent.sortOrder), 0) + 1;
    const created = await this.prisma.agent.create({
      data: {
        workspaceId: workspace.id,
        name,
        phone,
        languages,
        areas: (Array.isArray(input.areas) ? input.areas : []).filter((area) => allowed.has(area)),
        sortOrder,
        gender: input.gender === "female" || input.gender === "male" ? input.gender : null,
        brn: input.brn?.trim() || null,
        active,
        isFallback: Boolean(input.isFallback),
        specialities,
        maxOpenLeads: typeof input.maxOpenLeads === "number" ? Math.max(0, Math.round(input.maxOpenLeads)) : null,
      },
    });
    if (created.isFallback) await this.clearOtherFallbacks(existing, created.id);
    return created;
  }

  /** One fallback per workspace: picking a new one clears the old. */
  private async clearOtherFallbacks(agents: Array<{ id: string; isFallback: boolean }>, keepId: string) {
    for (const other of agents) {
      if (other.id !== keepId && other.isFallback) {
        await this.prisma.agent.update({ where: { id: other.id }, data: { isFallback: false } });
      }
    }
  }

  async updateAgent(id: string, patch: Record<string, unknown>, workspaceId?: string | null, options: { capChecked?: boolean } = {}) {
    const workspace = await this.getSettings(workspaceId);
    const agent = await this.prisma.agent.findUnique({ where: { id } });
    if (!agent) throw new NotFoundException("Agent not found");
    assertWorkspaceMatch(workspace, (agent as { workspaceId?: string }).workspaceId);
    const allowed = new Set(workspace.areas.map((area) => area.name));
    const roster = await this.listAgents(workspace.legacy ? undefined : workspace.id);
    const phone = typeof patch.phone === "string" ? requireE164(patch.phone) : undefined;
    if (phone && roster.some((other) => other.id !== id && other.phone === phone)) {
      throw new ConflictException({ code: "duplicate_phone", field: "phone", message: "Another agent already uses that number" });
    }
    const cap = agentCap(workspace.plan, workspace);
    const activating = patch.active === true && agent.active === false;
    if (!options.capChecked && activating && cap !== null && roster.filter((other) => other.active).length >= cap) {
      throw planLimit(cap);
    }
    const updated = await this.prisma.agent.update({
      where: { id },
      data: {
        name: typeof patch.name === "string" ? agentName(patch.name) : undefined,
        phone,
        languages: Array.isArray(patch.languages) ? agentLanguages(patch.languages) : undefined,
        specialities: patch.specialities !== undefined ? agentSpecialities(patch.specialities) : undefined,
        areas: Array.isArray(patch.areas)
          ? patch.areas.filter((area) => typeof area === "string" && allowed.has(area))
          : undefined,
        active: typeof patch.active === "boolean" ? patch.active : undefined,
        gender:
          patch.gender === "female" || patch.gender === "male" ? patch.gender : patch.gender === null ? null : undefined,
        brn: typeof patch.brn === "string" ? patch.brn.trim() || null : patch.brn === null ? null : undefined,
        isFallback: typeof patch.isFallback === "boolean" ? patch.isFallback : undefined,
        maxOpenLeads:
          typeof patch.maxOpenLeads === "number"
            ? Math.max(0, Math.round(patch.maxOpenLeads))
            : patch.maxOpenLeads === null
              ? null
              : undefined,
        workingHours:
          patch.workingHours && typeof patch.workingHours === "object"
            ? (patch.workingHours as Prisma.InputJsonValue)
            : patch.workingHours === null
              ? Prisma.JsonNull
              : undefined,
      },
    });
    if (updated.isFallback && patch.isFallback === true) await this.clearOtherFallbacks(roster, updated.id);
    return updated;
  }

  async importAgents(csv: string, options?: { workspaceId?: string | null; mode?: "dry-run" | "apply"; confirm?: boolean }) {
    const workspace = await this.getSettings(options?.workspaceId);
    const scope = workspace.legacy ? undefined : workspace.id;
    const existing = await this.listAgents(scope);
    const plan = planAgentImport(
      csv,
      workspace.areas,
      existing.map((agent) => agent.phone),
      (phone) => Boolean(toWhatsappNumber(phone)),
    );
    const inFile = new Set(plan.rows.map((row) => row.phone));
    const activeNow = existing.filter((agent) => agent.active).length;
    const activeAfter =
      existing.filter((agent) => agent.active && !inFile.has(agent.phone)).length + plan.rows.filter((row) => row.active).length;
    const cap = agentCap(workspace.plan, workspace);
    const overCap = cap !== null && activeAfter > cap && activeAfter > activeNow;
    const summary = {
      valid: plan.valid,
      errors: plan.errors,
      toCreate: plan.toCreate,
      toUpdate: plan.toUpdate,
      ...(cap !== null ? { limit: cap, activeAfter, overLimit: overCap } : {}),
    };
    if (options?.mode !== "apply") return summary;
    if (options.confirm !== true) throw new BadRequestException("Confirm the dry run before applying the agent file");
    if (!plan.valid) throw new BadRequestException("Fix the agent file before applying it");
    if (overCap) throw planLimit(cap);
    for (const row of plan.rows) {
      const current = existing.find((agent) => agent.phone === row.phone);
      if (current) {
        const { specialities, ...rest } = row;
        const patch: Record<string, unknown> = specialities.length ? { ...rest, specialities } : { ...rest };
        await this.updateAgent(current.id, patch, scope, { capChecked: true });
      } else {
        await this.createAgent(row, scope, { capChecked: true });
      }
    }
    return { ...summary, imported: plan.rows.length };
  }

  async deleteAgent(id: string, workspaceId?: string | null) {
    const workspace = await this.getSettings(workspaceId);
    const agent = await this.prisma.agent.findUnique({ where: { id } });
    if (!agent) throw new NotFoundException("Agent not found");
    assertWorkspaceMatch(workspace, (agent as { workspaceId?: string }).workspaceId);
    await this.prisma.agent.delete({ where: { id } });
    return { ok: true };
  }

  async listListings(workspaceId?: string | null) {
    const workspace = await this.getSettings(workspaceId);
    if (workspace.legacy) return this.prisma.listing.findMany({ where: { active: true }, orderBy: { ref: "asc" } });
    return this.prisma.listing.findMany({ where: { workspaceId: workspace.id, active: true }, orderBy: { ref: "asc" } });
  }

  listingTemplate() {
    return LISTING_TEMPLATE_CSV;
  }

  async importListings(
    csv: string,
    options?: { workspaceId?: string | null; mode?: "dry-run" | "apply"; strategy?: "replace" | "upsert" },
  ) {
    const workspace = await this.getSettings(options?.workspaceId);
    const strategy = options?.strategy === "upsert" ? "upsert" : "replace";
    const existing = await this.prisma.listing.findMany(
      workspace.legacy ? undefined : { where: { workspaceId: workspace.id } },
    );
    const plan = planListingImport(
      csv,
      workspace.areas,
      existing.map((row) => ({ ref: row.ref, active: row.active })),
      strategy,
    );
    const summary = {
      valid: plan.valid,
      errors: plan.errors,
      warnings: plan.warnings,
      missingPermits: plan.missingPermits,
      toCreate: plan.toCreate,
      toUpdate: plan.toUpdate,
      toDeactivate: plan.toDeactivate,
    };
    if (options?.mode !== "apply") return summary;
    if (!plan.valid) {
      throw new BadRequestException({ code: "invalid_file", field: "csv", message: "Fix the listing file before applying it" });
    }
    const apply = async (tx: ListingWriter) => {
      for (const ref of plan.toDeactivate) {
        await tx.listing.updateMany({
          where: workspace.legacy ? { ref } : { workspaceId: workspace.id, ref },
          data: { active: false },
        });
      }
      for (const row of plan.rows) {
        const data = listingData(row, workspace.id);
        const current = workspace.legacy
          ? await tx.listing.findUnique({ where: { ref: row.ref } as Prisma.ListingWhereUniqueInput })
          : await tx.listing.findFirst({ where: { workspaceId: workspace.id, ref: row.ref } });
        if (current) await tx.listing.update({ where: { id: current.id }, data });
        else await tx.listing.create({ data });
      }
    };
    if (typeof this.prisma.$transaction === "function") {
      await this.prisma.$transaction((tx) => apply(tx as unknown as ListingWriter), LISTING_IMPORT_TX);
    } else {
      await apply(this.prisma as unknown as ListingWriter);
    }
    return { ...summary, imported: plan.rows.length };
  }

  async importListingsFromUrl(
    url: string,
    options?: { workspaceId?: string | null; mode?: "dry-run" | "apply"; strategy?: "replace" | "upsert" },
  ) {
    let csv: string;
    try {
      csv = await fetchListingCsv(url);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Listing CSV fetch failed";
      const code = error instanceof ListingFetchError ? error.code : "url_fetch_failed";
      throw new BadRequestException({ code, field: "url", message });
    }
    return this.importListings(csv, options);
  }

  /** `POST /v1/listings`. Same rules as one CSV row. */
  async createListing(input: Record<string, unknown>, workspaceId?: string | null) {
    const workspace = await this.getSettings(workspaceId);
    const row = listingInput(input, workspace.areas);
    await this.assertListingRefFree(workspace, row.ref, null);
    return this.prisma.listing.create({ data: listingData(row, workspace.id) });
  }

  /** `PATCH /v1/listings/:id`. The patch is merged onto the stored row and the whole row is checked again. */
  async updateListing(id: string, patch: Record<string, unknown>, workspaceId?: string | null) {
    const workspace = await this.getSettings(workspaceId);
    const current = await this.prisma.listing.findUnique({ where: { id } });
    if (!current || (!workspace.legacy && current.workspaceId !== workspace.id)) throw new NotFoundException("Listing not found");
    const stored: Record<string, unknown> = {
      ...current,
      permitExpiresOn: current.permitExpiresOn ? toIsoDate(current.permitExpiresOn) : "",
      permitNumber: current.permitNumber ?? "",
    };
    const merged: Record<string, unknown> = { ...stored };
    for (const key of LISTING_INPUT_FIELDS) {
      if (patch[key] !== undefined) merged[key] = patch[key] === null ? "" : patch[key];
    }
    const row = listingInput(merged, workspace.areas);
    if (row.ref.toLowerCase() !== String(current.ref).toLowerCase()) await this.assertListingRefFree(workspace, row.ref, id);
    return this.prisma.listing.update({ where: { id }, data: listingData(row, workspace.id) });
  }

  private async assertListingRefFree(workspace: ResolvedWorkspace, ref: string, exceptId: string | null) {
    const rows = await this.prisma.listing.findMany(workspace.legacy ? undefined : { where: { workspaceId: workspace.id } });
    const key = ref.toLowerCase();
    if (rows.some((row) => row.id !== exceptId && String(row.ref).toLowerCase() === key)) {
      throw new ConflictException({ code: "duplicate_ref", field: "ref", message: `A listing with ref ${ref} already exists` });
    }
  }

  async listingFeed(workspaceId?: string | null) {
    const workspace = await this.getSettings(workspaceId);
    if (workspace.legacy) return feedView(null);
    return feedView(await this.prisma.workspace.findUnique({ where: { id: workspace.id } }));
  }

  /** Saving a URL queues it for the next scheduler pass. An empty URL turns the feed off and keeps the listings. */
  async setListingFeed(url: unknown, workspaceId?: string | null) {
    const workspace = await this.getSettings(workspaceId);
    if (workspace.legacy) throw new BadRequestException({ code: "feed_unavailable", field: "url", message: "Listing feeds need a workspace" });
    const value = typeof url === "string" ? url.trim() : "";
    if (value) assertFeedUrl(value);
    const row = await this.prisma.workspace.update({
      where: { id: workspace.id },
      data: {
        listingFeedUrl: value || null,
        listingFeedStatus: value ? "pending" : null,
        listingFeedError: null,
        listingFeedCheckedAt: null,
      },
    });
    return feedView(row);
  }

  /** `POST /v1/listings/feed/sync`. Runs now instead of waiting for the 6 hour pass. */
  async syncListingFeedNow(workspaceId?: string | null) {
    const workspace = await this.getSettings(workspaceId);
    if (workspace.legacy) throw new BadRequestException({ code: "feed_unavailable", field: "url", message: "Listing feeds need a workspace" });
    const row = await this.prisma.workspace.findUnique({ where: { id: workspace.id } });
    if (!row?.listingFeedUrl) throw new BadRequestException({ code: "feed_missing", field: "url", message: "Save a feed URL first" });
    await this.prisma.workspace.update({ where: { id: workspace.id }, data: { listingFeedCheckedAt: new Date() } });
    return feedView(await this.syncListingFeed(workspace.id, row.listingFeedUrl));
  }

  /**
   * Fetch, classify, and upsert. A failure only records the status. Listings are never
   * deactivated by a feed, so a broken or unknown body cannot wipe them.
   */
  async syncListingFeed(workspaceId: string, url: string) {
    const outcome = await withWorkspace(workspaceId, async () => {
      let body: string;
      try {
        body = await fetchListingCsv(url);
      } catch (error) {
        return { status: "error", error: error instanceof ListingFetchError ? error.code : "url_fetch_failed" };
      }
      const kind = classifyListingFeed(body);
      if (kind !== "csv") return { status: "error", error: kind === "xml" ? "feed_xml" : "feed_unknown" };
      const plan = await this.importListings(body, { workspaceId, mode: "dry-run", strategy: "upsert" });
      if (!plan.valid) return { status: "error", error: "feed_rows" };
      await this.importListings(body, { workspaceId, mode: "apply", strategy: "upsert" });
      return { status: "ok", error: null };
    });
    return withSystemScope(
      async () =>
        await this.prisma.workspace.update({
          where: { id: workspaceId },
          data: { listingFeedStatus: outcome.status, listingFeedError: outcome.error },
        }),
    );
  }

  /**
   * Feeds due for their 6 hour pass. Each one is claimed by moving `listingFeedCheckedAt`
   * with a compare-and-set, so two API instances never fetch the same feed.
   */
  async runListingFeeds(now = new Date()) {
    if (!hasWorkspaceModel(this.prisma) || typeof this.prisma.workspace.updateMany !== "function") return { synced: 0 };
    const due = new Date(now.getTime() - LISTING_FEED_INTERVAL_MS);
    const candidates = await withSystemScope(
      async () =>
        await this.prisma.workspace.findMany({
          where: { listingFeedUrl: { not: null }, OR: [{ listingFeedCheckedAt: null }, { listingFeedCheckedAt: { lt: due } }] },
          select: { id: true, listingFeedUrl: true, listingFeedCheckedAt: true },
          orderBy: { listingFeedCheckedAt: { sort: "asc", nulls: "first" } },
          take: LISTING_FEEDS_PER_PASS,
        }),
    );
    let synced = 0;
    for (const candidate of candidates) {
      if (!candidate.listingFeedUrl) continue;
      const claim = await withSystemScope(
        async () =>
          await this.prisma.workspace.updateMany({
            where: { id: candidate.id, listingFeedCheckedAt: candidate.listingFeedCheckedAt },
            data: { listingFeedCheckedAt: now },
          }),
      );
      if (claim.count !== 1) continue;
      try {
        await this.syncListingFeed(candidate.id, candidate.listingFeedUrl);
        synced += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : "error";
        this.log.warn(`Listing feed for workspace ${candidate.id} failed: ${message.slice(0, 200)}`);
      }
    }
    return { synced };
  }

  async listConversations(workspaceId?: string | null) {
    const settings = await this.getSettings(workspaceId);
    const rows = await this.prisma.conversation.findMany({
      where: settings.legacy ? undefined : { workspaceId: settings.id },
      include: { assignedAgent: true, messages: { orderBy: { createdAt: "desc" }, take: 40 } },
      orderBy: { updatedAt: "desc" },
    });
    const now = new Date();
    return rows.filter((row) => row.systemThread !== true).map((row) => {
      const state = asState(row.state);
      const contactAt = row.sourceReceivedAt ?? row.firstInboundAt;
      const waitMs = contactAt ? now.getTime() - contactAt.getTime() : null;
      const replyMs = contactAt && row.firstReplyAt ? row.firstReplyAt.getTime() - contactAt.getTime() : null;
      return {
        id: row.id,
        leadPhone: row.leadPhone,
        leadName: row.leadName,
        channel: row.channel,
        source: row.source ?? null,
        status: row.status,
        language: row.language,
        agent: row.assignedAgent ? { id: row.assignedAgent.id, name: row.assignedAgent.name, phone: row.assignedAgent.phone } : null,
        routeReason: state.routeReason,
        qualification: state.qualification,
        viewing: state.viewing,
        handoffReason: state.handoffReason,
        escalationReason: state.escalationReason ?? null,
        firstReplyMs: replyMs,
        waitingMs: row.firstReplyAt ? null : waitMs,
        slaRemainingMs:
          row.handedOffAt && !row.agentAckAt && !row.slaAlertedAt
            ? row.handedOffAt.getTime() + settings.slaMinutes * 60_000 - now.getTime()
            : null,
        slaAlertedAt: row.slaAlertedAt,
        agentAckAt: row.agentAckAt,
        lastMessage: (() => {
          const message = latestCustomerPreview(row.messages);
          return message
            ? { body: message.body, direction: message.direction, audience: message.audience, createdAt: message.createdAt }
            : null;
        })(),
        deliveryWarning: deliveryWarning(row.messages),
        optedOut: state.optedOut === true,
        humanHeld: state.humanHeld === true,
        serviceWindowOpen:
          row.channel !== "whatsapp" ||
          serviceWindowIsOpen(listedInboundAt(row.lastInboundAt, row.messages)),
        updatedAt: row.updatedAt,
      };
    });
  }

  /** Confirmed viewings whose stored time falls on today in the workspace timezone, grouped by agent. */
  async todaysViewings(workspaceId?: string | null, now = new Date()) {
    const settings = await this.getSettings(workspaceId);
    const rows = await this.prisma.conversation.findMany({
      where: { workspaceId: settings.id, isTest: false, systemThread: false },
      include: { assignedAgent: true },
    });
    const date = calendarDate(now, settings.timezone) ?? "";
    const groups = new Map<
      string,
      {
        agentId: string | null;
        agentName: string | null;
        viewings: Array<{ conversationId: string; leadName: string | null; leadPhone: string; startsAt: string }>;
      }
    >();
    const items = rows
      .map((row) => {
        const state = asState(row.state);
        const startsAt = state.viewing?.status === "confirmed" ? state.viewing.startsAt : null;
        if (!startsAt) return null;
        if (calendarDate(new Date(startsAt), settings.timezone) !== date) return null;
        return {
          conversationId: row.id,
          leadName: row.leadName,
          leadPhone: row.leadPhone,
          startsAt,
          agentId: row.assignedAgent?.id ?? state.agentId ?? null,
          agentName: row.assignedAgent?.name ?? state.agentName ?? null,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    for (const item of items) {
      const key = item.agentId ?? "";
      const group = groups.get(key) ?? { agentId: item.agentId, agentName: item.agentName, viewings: [] };
      if (!group.agentName && item.agentName) group.agentName = item.agentName;
      group.viewings.push({
        conversationId: item.conversationId,
        leadName: item.leadName,
        leadPhone: item.leadPhone,
        startsAt: item.startsAt,
      });
      groups.set(key, group);
    }
    const ordered = [...groups.values()].sort((a, b) => {
      if (!a.agentId) return 1;
      if (!b.agentId) return -1;
      return (a.agentName ?? "").localeCompare(b.agentName ?? "");
    });
    return { date, timezone: settings.timezone, groups: ordered };
  }

  async getConversation(id: string, workspaceId?: string | null) {
    const workspace = await this.getSettings(workspaceId);
    const row = await this.prisma.conversation.findUnique({
      where: { id },
      include: {
        assignedAgent: true,
        messages: { orderBy: { createdAt: "asc" } },
        costs: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!row) throw new NotFoundException("Lead not found");
    assertWorkspaceMatch(workspace, (row as { workspaceId?: string }).workspaceId);
    const state = asState(row.state);
    const usd = row.costs.reduce((sum, cost) => sum + cost.usd, 0);
    const lastInbound =
      row.lastInboundAt ??
      [...row.messages].reverse().find((message) => message.audience === "lead" && message.direction === "in" && message.kind !== "email")
        ?.createdAt ??
      null;
    return {
      ...row,
      state,
      serviceWindowOpen: row.channel !== "whatsapp" || serviceWindowIsOpen(lastInbound ? new Date(lastInbound) : null),
      humanHeld: state.humanHeld === true,
      summary: [
        buildSummary(state.qualification),
        state.handoffReason ? `Hand-off: ${state.handoffReason}` : "",
        state.escalationReason ? `Escalation: ${state.escalationReason}` : "",
      ]
        .filter(Boolean)
        .join(" "),
      cost: {
        usd,
        aed: usdToAed(usd),
        whatsappMessages: row.costs.filter((cost) => cost.kind === "whatsapp").length,
        inputTokens: row.costs.reduce((sum, cost) => sum + cost.inputTokens, 0),
        outputTokens: row.costs.reduce((sum, cost) => sum + cost.outputTokens, 0),
      },
    };
  }

  async metrics(
    workspaceId?: string | null,
    query: { from?: string; to?: string; phase?: string; channel?: string } = {},
  ) {
    const settings = await this.getSettings(workspaceId);
    const rows = await this.prisma.conversation.findMany({
      where: settings.legacy ? undefined : { workspaceId: settings.id },
      include: { assignedAgent: true },
    });
    const from = parseMetricBound(query.from, false);
    const to = parseMetricBound(query.to, true);
    const outcomeQuery = {
      from,
      to,
      phase: parseMetricPhase(query.phase),
      channel: parseMetricChannel(query.channel, defaultMetricsChannel(settings.slug)),
      liveSince: settings.liveSince,
      timeZone: settings.timezone,
    };
    const outcomeLeads = rows.filter((row) => row.systemThread !== true).map((row) => this.outcomeLead(row));
    const report = outcomeReport(outcomeLeads, outcomeQuery);
    const selected = selectOutcomeLeads(outcomeLeads, outcomeQuery);
    const rangeDays = metricRangeDays(from, to, selected);
    const costs = await this.prisma.costEvent.aggregate({
      where: settings.legacy ? undefined : { workspaceId: settings.id },
      _sum: { usd: true },
    });
    const cost = hasDealValue(settings.beforeCostPerLeadAed) ? settings.beforeCostPerLeadAed : null;
    const beforeLeak =
      settings.beforeLeadsPerMonth != null && settings.beforeUnansweredPct != null
        ? leakageAed(settings.beforeLeadsPerMonth, settings.beforeUnansweredPct, cost)
        : null;
    const afterLeak = leakageAed(report.leads, report.leakagePct, cost);
    const monthlyLeads = leadsPerMonth(report.leads, rangeDays);
    return {
      before: {
        medianMinutes: settings.beforeMedianMinutes,
        unansweredPct: settings.beforeUnansweredPct,
        slowPct: settings.beforeSlowPct,
        leadsPerMonth: settings.beforeLeadsPerMonth,
        costPerLeadAed: cost,
        leakageAed: beforeLeak,
      },
      after: {
        leads: report.leads,
        replied: report.replied,
        leaked: report.leaked,
        leakagePct: report.leakagePct,
        medianFirstReplyMs: report.medianFirstReplyMs,
        medianIsUnanswered: report.medianIsUnanswered,
        noReplyPct: report.noReplyPct,
        slowPct: report.slowPct,
        answeredUnderFiveMinPct: report.answeredUnderFiveMinPct,
        viewingsBooked: report.viewingsBooked,
        byStatus: report.byStatus,
        leakageAed: afterLeak,
        leadsPerMonth: monthlyLeads,
      },
      inputsProvided: cost != null,
      /** AED per month. After volume is the range scaled to 30 days, not the raw lead count. */
      recoveredAed: recoveredMonthlyAed({
        beforeLeadsPerMonth: settings.beforeLeadsPerMonth,
        beforeUnansweredPct: settings.beforeUnansweredPct,
        afterLeads: report.leads,
        afterLeakagePct: report.leakagePct,
        rangeDays,
        costPerLeadAed: cost,
      }),
      recoveredPer: "month" as const,
      spendUsd: costs._sum.usd ?? 0,
      spendAed: usdToAed(costs._sum.usd ?? 0),
      applied: {
        from: query.from ?? null,
        to: query.to ?? null,
        phase: parseMetricPhase(query.phase),
        channel: parseMetricChannel(query.channel, defaultMetricsChannel(settings.slug)),
      },
      outcomes: report,
    };
  }

  metricsCsv(workspaceId?: string | null, query: { from?: string; to?: string; phase?: string; channel?: string } = {}) {
    return this.metrics(workspaceId, query).then((report) => leadLeakCsv(report.outcomes));
  }

  async weeklyReport(workspaceId?: string | null, week?: string) {
    const settings = await this.getSettings(workspaceId);
    const requested = week?.trim() || isoWeekOf(new Date(), settings.timezone);
    const window = isoWeekWindow(requested, settings.timezone);
    if (!window) throw new BadRequestException("week must be YYYY-Www");
    const rows = await this.prisma.conversation.findMany({
      where: settings.legacy ? undefined : { workspaceId: settings.id },
      include: { assignedAgent: true },
    });
    const month = monthBounds(dayKey(new Date(), "Asia/Dubai").slice(0, 7), "Asia/Dubai");
    const conversationsThisMonth = rows.filter((row) => {
      const started = row.sourceReceivedAt ?? row.firstInboundAt;
      if (row.systemThread === true || row.isTest === true || !started) return false;
      return started >= month.start && started < month.end;
    }).length;
    const leads = rows.filter((row) => row.systemThread !== true).map((row) => this.weeklyLead(row, settings));
    return weeklyClientReport(
      leads,
      {
        from: window.from,
        to: window.to,
        phase: "all",
        channel: defaultMetricsChannel(settings.slug),
        liveSince: settings.liveSince,
        timeZone: settings.timezone,
        week: window.week,
      },
      { shadowMode: settings.shadowMode, conversationsThisMonth },
    );
  }

  /**
   * Monday 09:00 Asia/Dubai, product mode only. Sends the week that just ended.
   * Each recipient is claimed before that mail goes out. A failure releases only that address,
   * so a retry does not send the people who already received it.
   * An unset Resend key skips the run without a claim, so a later run can still send.
   */
  async sendDueWeeklyReports(now = new Date()): Promise<{ sent: number; week: string }> {
    const week = previousIsoWeek(now, "Asia/Dubai");
    if (!productMode()) return { sent: 0, week };
    if (!mailConfigured()) {
      this.log.warn("Weekly report was not sent (RESEND_API_KEY or EMAIL_FROM unset)");
      return { sent: 0, week };
    }
    const store = this.prisma.workspace;
    if (!store || typeof store.findMany !== "function") return { sent: 0, week };
    const rows = await withSystemScope(
      async () =>
        await store.findMany({
          select: { id: true, reportRecipients: true, mailLocale: true, liveSince: true, reportOwnerFallback: true },
        }),
    );
    let sent = 0;
    const failures: string[] = [];
    for (const row of rows) {
      if (!row?.id) continue;
      try {
        if (await this.sendWeeklyWorkspace(row, week)) sent += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : "error";
        failures.push(`${row.id}: ${message}`);
        this.log.warn(`Weekly report for ${row.id} ${week} was not sent: ${message}`);
      }
    }
    if (failures.length > 0) throw new Error(failures[0]);
    return { sent, week };
  }

  private async sendWeeklyWorkspace(
    row: {
      id: string;
      reportRecipients: unknown;
      mailLocale: string | null;
      liveSince: Date | null;
      reportOwnerFallback: boolean | null;
    },
    week: string,
  ): Promise<boolean> {
    const listed = uniqueEmails(
      normalizeReportRecipients(row.reportRecipients).map((item) => item.contact),
    );
    const targets = listed.length > 0 ? listed : await this.ownerFallbackRecipients(row, week);
    if (targets.length === 0) return false;
    return await withWorkspace(row.id, async () => {
      const pending: string[] = [];
      for (const to of targets) {
        if (!(await this.weeklyRecipientClaimed(row.id, week, to))) pending.push(to);
      }
      if (pending.length === 0) return false;
      const report = await this.weeklyReport(row.id, week);
      const mail = weeklyReportMail(report, mailLocale(row.mailLocale));
      let delivered = false;
      for (const to of pending) {
        if (!(await this.claimWeeklyRecipient(row.id, week, to))) continue;
        try {
          const result = await deliverAuthMail({ to, subject: mail.subject, text: mail.text });
          if (result.emailed === false) {
            await this.releaseWeeklyRecipient(row.id, week, to);
            throw new Error("email was not accepted");
          }
          delivered = true;
        } catch (error) {
          await this.releaseWeeklyRecipient(row.id, week, to);
          throw error;
        }
      }
      return delivered;
    });
  }

  /** Owner mail when the brokerage has not named an email recipient. Off, or before a full live week, sends nothing. */
  private async ownerFallbackRecipients(
    row: { id: string; liveSince: Date | null; reportOwnerFallback: boolean | null },
    week: string,
  ): Promise<string[]> {
    if (row.reportOwnerFallback === false) return [];
    if (!fullWeekAfterGoLive(row.liveSince, week, "Asia/Dubai")) return [];
    const memberships = this.prisma.membership;
    if (!memberships || typeof memberships.findMany !== "function") return [];
    const owners = (await withSystemScope(
      async () =>
        await memberships.findMany({
          where: { workspaceId: row.id, role: "owner" },
          select: { user: { select: { email: true } } },
        }),
    )) as Array<{ user?: { email?: string | null } | null }>;
    return uniqueEmails(owners.map((item) => item.user?.email ?? ""));
  }

  /** A blank scheduler recipient is the legacy whole-week claim. */
  private async weeklyRecipientClaimed(workspaceId: string, week: string, recipient: string): Promise<boolean> {
    const sends = this.prisma.reportSend;
    if (!sends || typeof sends.findMany !== "function") return false;
    const existing = await sends.findMany({ where: { workspaceId, week, actorEmail: WEEKLY_REPORT_ACTOR } });
    const rows = Array.isArray(existing) ? existing : [];
    if (rows.some((item) => !String(item.recipient ?? "").trim())) return true;
    const key = recipient.trim().toLowerCase();
    return rows.some((item) => String(item.recipient ?? "").trim().toLowerCase() === key);
  }

  /** True when this process won the recipient. A second scheduler send to that address is a no-op. */
  private async claimWeeklyRecipient(workspaceId: string, week: string, recipient: string): Promise<boolean> {
    const sends = this.prisma.reportSend;
    if (!sends || typeof sends.create !== "function") return false;
    if (await this.weeklyRecipientClaimed(workspaceId, week, recipient)) return false;
    const key = recipient.trim().toLowerCase();
    try {
      await sends.create({ data: { workspaceId, week, actorEmail: WEEKLY_REPORT_ACTOR, recipient: key } });
      return true;
    } catch (error) {
      if (error && typeof error === "object" && (error as { code?: string }).code === "P2002") return false;
      throw error;
    }
  }

  private async releaseWeeklyRecipient(workspaceId: string, week: string, recipient: string) {
    await this.prisma.reportSend?.deleteMany?.({
      where: { workspaceId, week, actorEmail: WEEKLY_REPORT_ACTOR, recipient: recipient.trim().toLowerCase() },
    });
  }

  async agentReplyReport(
    workspaceId?: string | null,
    query: { from?: string; to?: string; source?: string } = {},
  ) {
    const source = parseAgentReportSource(query.source);
    if (!source) throw new BadRequestException("source must be all, whatsapp, property_finder, bayut, or dubizzle");
    const settings = await this.getSettings(workspaceId);
    const rows = await this.prisma.conversation.findMany({
      where: settings.legacy ? undefined : { workspaceId: settings.id },
      include: { assignedAgent: true },
    });
    const leads = rows.filter((row) => row.systemThread !== true).map((row) => this.outcomeLead(row));
    return agentReplyReport(leads, {
      from: parseMetricBound(query.from, false),
      to: parseMetricBound(query.to, true),
      source,
    });
  }

  async exportLeads(
    workspaceId?: string | null,
    query: { from?: string; to?: string; status?: string; agent?: string } = {},
  ) {
    const settings = await this.getSettings(workspaceId);
    const status = parseLeadStatus(query.status);
    const agent = parseAgentFilter(query.agent);
    const where = leadExportWhere(
      {
        from: parseMetricBound(query.from, false),
        to: parseMetricBound(query.to, true),
        status,
        unassignedOnly: agent === "unassigned",
        agentId: agent === "unassigned" ? null : agent,
      },
      settings.legacy ? null : settings.id,
    );
    const rows = await withWorkspace(settings.id, async () => {
      return await this.prisma.conversation.findMany({
        where,
        include: { assignedAgent: true },
        orderBy: { createdAt: "asc" },
        take: LEAD_EXPORT_CAP + 1,
      });
    });
    const truncated = rows.length > LEAD_EXPORT_CAP;
    const csv = leadsCsv(rows.slice(0, LEAD_EXPORT_CAP).map((row) => leadExportRecord(row)));
    return { csv, truncated };
  }

  async exportConsent(workspaceId?: string | null) {
    const settings = await this.getSettings(workspaceId);
    const where = settings.legacy ? {} : { workspaceId: settings.id };
    const rows = await withWorkspace(settings.id, async () => {
      if (typeof this.prisma.consentEvent?.findMany !== "function") return [];
      return await this.prisma.consentEvent.findMany({
        where,
        orderBy: { createdAt: "asc" },
        take: LEAD_EXPORT_CAP + 1,
      });
    });
    const truncated = rows.length > LEAD_EXPORT_CAP;
    const csv = consentCsv(
      rows.slice(0, LEAD_EXPORT_CAP).map((row) => ({
        createdAt: row.createdAt,
        phone: row.phone,
        purpose: row.purpose,
        action: row.action,
        source: row.source,
        language: row.language,
        conversationId: row.conversationId,
      })),
    );
    return { csv, truncated };
  }

  async costs(workspaceId?: string | null, month?: string) {
    const settings = await this.getSettings(workspaceId);
    const label = month && /^\d{4}-\d{2}$/.test(month) ? month : dayKey(new Date(), settings.timezone).slice(0, 7);
    let bounds: { start: Date; end: Date; label: string };
    try {
      bounds = monthBounds(label, settings.timezone);
    } catch {
      throw new BadRequestException("month must be YYYY-MM");
    }
    const rows = await this.prisma.costEvent.findMany({
      where: {
        ...(settings.legacy ? {} : { workspaceId: settings.id }),
        createdAt: { gte: bounds.start, lt: bounds.end },
      },
    });
    return {
      month: bounds.label,
      ...monthlyLedger(
        rows.map((row) => ({
          kind: row.kind,
          category: row.category,
          billable: row.billable,
          estimated: row.estimated,
          usd: row.usd,
          model: row.model,
          inputTokens: row.inputTokens,
          outputTokens: row.outputTokens,
          audioSeconds: row.audioSeconds,
          phoneNumberId: row.phoneNumberId,
          conversationId: row.conversationId,
          createdAt: row.createdAt,
        })),
        settings.llmMonthlyCapUsd,
      ),
    };
  }

  /** Status webhooks update delivery and write one WhatsApp cost per message id. */
  async applyStatus(event: StatusEvent, workspaceId?: string | null) {
    try {
      const message = await this.prisma.message.findUnique({ where: { waMessageId: event.waMessageId } });
      if (!message) return;
      const conversation = await this.prisma.conversation.findUnique({ where: { id: message.conversationId } });
      if (!conversation) return;
      const rowWorkspace = (conversation as { workspaceId?: string }).workspaceId;
      if (workspaceId && rowWorkspace && rowWorkspace !== workspaceId) return;
      const becameFailed = event.status === "failed" && shouldApplyStatus(message.status, event.status);
      if (shouldApplyStatus(message.status, event.status)) {
        const previous =
          message.meta && typeof message.meta === "object" && !Array.isArray(message.meta)
            ? (message.meta as Record<string, unknown>)
            : {};
        await this.prisma.message.update({
          where: { id: message.id },
          data: {
            status: event.status,
            meta: {
              ...previous,
              ...(becameFailed && typeof previous.reason !== "string" ? { reason: "delivery_failed" } : {}),
              errorCode: event.errorCode,
              billable: event.billable,
              category: event.category,
              pricingModel: event.pricingModel,
              expiration: event.expiration,
            } as Prisma.InputJsonValue,
          },
        });
      }
      if (becameFailed) await this.noteDeliveryFailure(message, conversation, event, rowWorkspace || workspaceId);
      if (event.billable == null && !event.category) return;
      const existing = await this.prisma.costEvent.findUnique({ where: { waMessageId: event.waMessageId } });
      if (existing) return;
      const phone = event.recipient || message.phone;
      const billable = event.billable !== false;
      let costWorkspace: string;
      try {
        costWorkspace = this.workspaceForWrite(rowWorkspace || workspaceId);
      } catch (error) {
        if (error instanceof UnauthorizedException) {
          this.log.warn("Refusing a WhatsApp cost write with no workspace");
          return;
        }
        throw error;
      }
      await this.logCost(conversation.id, () =>
        this.prisma.costEvent.create({
          data: {
            conversationId: conversation.id,
            workspaceId: costWorkspace,
            kind: "whatsapp",
            category: (event.category ?? "service").toLowerCase(),
            billable: event.billable,
            estimated: false,
            waMessageId: event.waMessageId,
            phoneNumberId: event.phoneNumberId || null,
            usd: billable ? whatsAppCategoryUsd(phone, event.category) : 0,
            detail: event.category ?? "service",
          },
        }),
      );
    } catch (error) {
      this.log.warn("WhatsApp status was not recorded");
      throw error;
    }
  }

  /** A later Meta failure undoes a send that the desk had counted as delivered. */
  private async noteDeliveryFailure(
    message: { id: string; audience?: string; direction?: string; phone: string; meta?: unknown },
    conversation: { id: string; firstReplyAt: Date | null },
    event: StatusEvent,
    workspaceId?: string | null,
  ) {
    if (message.audience && message.audience !== "lead") return;
    if (message.direction && message.direction !== "out") return;
    if (asMeta(message.meta).internal === true) return;
    await this.recordManagerAlert({
      conversationId: conversation.id,
      workspaceId: workspaceId || "",
      leadPhone: message.phone,
      kind: "send_failed",
      reason: event.errorCode ? `meta_${event.errorCode}` : "delivery_failed",
    });
    if (!conversation.firstReplyAt || typeof this.prisma.message.findMany !== "function") return;
    const others = await this.prisma.message.findMany({
      where: {
        conversationId: conversation.id,
        audience: "lead",
        direction: "out",
        status: { in: ["sent", "delivered", "read"] },
      },
    });
    const stillOut = others.some((row) => row.id !== message.id && asMeta(row.meta).internal !== true);
    if (stillOut) return;
    await this.prisma.conversation.update({
      where: { id: conversation.id },
      data: { firstReplyAt: null },
    });
  }

  private outcomeLead(row: {
    status: string;
    channel: string;
    createdAt: Date;
    firstInboundAt: Date | null;
    firstReplyAt: Date | null;
    handedOffAt: Date | null;
    agentAckAt: Date | null;
    slaAlertedAt: Date | null;
    state: unknown;
    isTest?: boolean;
    systemThread?: boolean;
    assignedAgentId?: string | null;
    assignedAgent?: { id: string; name: string } | null;
    source?: string | null;
    sourceReceivedAt?: Date | null;
  }): OutcomeLead {
    const state = asState(row.state);
    const viewing = state.viewing;
    return {
      status: row.status,
      channel: row.channel,
      isTest: row.isTest === true,
      systemThread: row.systemThread === true,
      createdAt: row.createdAt,
      firstInboundAt: row.firstInboundAt,
      firstReplyAt: row.firstReplyAt,
      handedOffAt: row.handedOffAt,
      agentAckAt: row.agentAckAt,
      slaAlerted: Boolean(row.slaAlertedAt),
      viewingRequested: Boolean(viewing) || row.status === "viewing_booked",
      viewingConfirmed: viewing?.status === "confirmed" || row.status === "viewing_booked",
      handoffReason: state.handoffReason,
      agentId: row.assignedAgent?.id ?? row.assignedAgentId ?? state.agentId,
      agentName: row.assignedAgent?.name ?? state.agentName,
      source: row.source ?? null,
      contactStartedAt: row.sourceReceivedAt ?? null,
    };
  }

  async simulatorThread(phone: string, workspaceId?: string | null) {
    if (productMode()) throw new ForbiddenException("Simulator is disabled for this workspace");
    const workspace = await this.getSettings(workspaceId);
    assertSimulator(workspace);
    const normalized = normalizePhone(phone);
    const conversation = await this.prisma.conversation.findUnique({
      where: (workspace.legacy
        ? { leadPhone: normalized }
        : { workspaceId_leadPhone: { workspaceId: workspace.id, leadPhone: normalized } }) as Prisma.ConversationWhereUniqueInput,
      include: { messages: { orderBy: { createdAt: "asc" } }, assignedAgent: true, costs: true },
    });
    const settings = workspace;
    const agents = await this.listAgents(workspace.legacy ? undefined : workspace.id);
    if (!conversation) {
      return { conversation: null, messages: [], settings, agents, managerPhone: settings.managerPhone };
    }
    return {
      conversation: {
        id: conversation.id,
        status: conversation.status,
        language: conversation.language,
        state: asState(conversation.state),
        agent: conversation.assignedAgent,
        firstReplyAt: conversation.firstReplyAt,
        firstInboundAt: conversation.firstInboundAt,
        slaAlertedAt: conversation.slaAlertedAt,
        agentAckAt: conversation.agentAckAt,
        handedOffAt: conversation.handedOffAt,
      },
      messages: conversation.messages,
      settings,
      agents,
      managerPhone: settings.managerPhone,
      costUsd: conversation.costs.reduce((sum, cost) => sum + cost.usd, 0),
    };
  }

  /**
   * A portal email is not a WhatsApp inbound. The lead is stored, consent is the enquiry,
   * and the first WhatsApp message is the approved intro template. Quiet hours wait until 08:00 Dubai.
   */
  async acceptPortalLead(
    input: PortalLeadFields & {
      workspaceId: string;
      receivedAt: Date;
      inboundEmailId: string;
      deferSend: boolean;
    },
  ): Promise<{ conversationId: string | null; status: string; retryAt: Date | null }> {
    if (!productMode()) return { conversationId: null, status: "demo", retryAt: null };
    const phone = normalizePhone(input.phone ?? "");
    if (!toWhatsappNumber(phone)) return { conversationId: null, status: "unparsed", retryAt: null };
    return withWorkspace(input.workspaceId, async () => {
      const settings = await this.getSettings(input.workspaceId);
      return this.withLock(`${settings.id}:${phone}`, async () => this.acceptPortalLeadLocked(settings, phone, input));
    });
  }

  async inboundEmailView(workspaceId?: string | null) {
    if (!productMode()) {
      return {
        address: null as string | null,
        portalEmailEnabled: false,
        review: [] as InboundReview[],
        forwardingConfirmations: [] as ForwardingConfirmation[],
      };
    }
    const settings = await this.getSettings(workspaceId);
    const token = await this.ensureInboundToken(settings.id);
    return {
      address: inboundEmailAddress(settings.slug, token),
      portalEmailEnabled: settings.portalEmailEnabled,
      review: await this.listInboundReview(settings.id),
      forwardingConfirmations: await this.listForwardingConfirmations(settings.id),
    };
  }

  /** Gmail forwarding confirmations from the last 14 days, newest first, so the agent can finish Gmail setup. */
  private async listForwardingConfirmations(workspaceId: string, now = new Date()): Promise<ForwardingConfirmation[]> {
    if (typeof this.prisma.inboundEmail?.findMany !== "function") return [];
    const rows = await this.prisma.inboundEmail.findMany({
      where: {
        workspaceId,
        parseStatus: "forwarding_confirmation",
        receivedAt: { gte: new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000) },
      },
      orderBy: { receivedAt: "desc" },
      take: 5,
      select: { id: true, receivedAt: true, parsed: true },
    });
    return rows.map((row) => {
      const parsed = row.parsed && typeof row.parsed === "object" && !Array.isArray(row.parsed) ? (row.parsed as Record<string, unknown>) : {};
      const text = (key: string) => (typeof parsed[key] === "string" ? (parsed[key] as string) : null);
      return { id: row.id, receivedAt: row.receivedAt, requester: text("requester"), code: text("code"), link: text("link") };
    });
  }

  async rotateInboundEmail(workspaceId?: string | null) {
    if (!productMode()) throw new ForbiddenException("Portal email is unavailable");
    const settings = await this.getSettings(workspaceId);
    const token = randomBytes(6).toString("hex");
    await this.prisma.workspace.update({ where: { id: settings.id }, data: { inboundEmailToken: token } });
    return { address: inboundEmailAddress(settings.slug, token), portalEmailEnabled: settings.portalEmailEnabled };
  }

  private async ensureInboundToken(workspaceId: string): Promise<string> {
    const current = await this.prisma.workspace.findUnique({ where: { id: workspaceId }, select: { inboundEmailToken: true } });
    if (current?.inboundEmailToken) return current.inboundEmailToken;
    const token = randomBytes(6).toString("hex");
    const claimed = await this.prisma.workspace.updateMany({
      where: { id: workspaceId, inboundEmailToken: null },
      data: { inboundEmailToken: token },
    });
    if (claimed.count === 1) return token;
    const again = await this.prisma.workspace.findUnique({ where: { id: workspaceId }, select: { inboundEmailToken: true } });
    if (again?.inboundEmailToken) return again.inboundEmailToken;
    return token;
  }

  private async listInboundReview(workspaceId: string): Promise<InboundReview[]> {
    if (typeof this.prisma.inboundEmail?.findMany !== "function") return [];
    const rows = await this.prisma.inboundEmail.findMany({
      where: { workspaceId, parseStatus: { in: ["unparsed", "low_confidence"] } },
      orderBy: { receivedAt: "desc" },
      take: 50,
      select: {
        id: true,
        subject: true,
        fromAddress: true,
        receivedAt: true,
        parseStatus: true,
        status: true,
        portal: true,
        conversationId: true,
      },
    });
    return rows.map((row) => ({
      id: row.id,
      subject: row.subject,
      fromAddress: row.fromAddress,
      receivedAt: row.receivedAt,
      parseStatus: row.parseStatus,
      status: row.status,
      portal: row.portal,
      conversationId: row.conversationId,
    }));
  }

  private async acceptPortalLeadLocked(
    settings: ResolvedWorkspace,
    phone: string,
    input: PortalLeadFields & { receivedAt: Date; inboundEmailId: string; deferSend: boolean },
  ): Promise<{ conversationId: string | null; status: string; retryAt: Date | null }> {
    let conversation = await this.findByPhone(settings, phone);
    const prior = conversation ? asState(conversation.state) : null;
    const hasIntro = conversation ? await this.portalIntroAlreadySent(conversation.id) : false;
    const plan = portalIntroPlan(
      conversation ? { optedOut: prior?.optedOut === true, hasIntro, hasLeadReply: Boolean(conversation.lastInboundAt) } : null,
    );
    const match = await this.matchListingRef(settings, input.listingRef);
    const label = match ? `${match.bedrooms} bed in ${match.building || match.community}` : portalListingLabel(input);
    let createdPortal = false;
    let portalChanged = false;
    if (!conversation) {
      createdPortal = true;
      conversation = await this.prisma.conversation.create({
        data: {
          workspaceId: settings.id,
          leadPhone: phone,
          leadName: input.name,
          channel: "whatsapp",
          source: input.portal,
          sourceReceivedAt: input.receivedAt,
          listingRef: match?.ref ?? input.listingRef,
          listingLabel: label,
          state: emptyState() as unknown as Prisma.InputJsonValue,
          status: "new",
        },
      });
    } else {
      const data: Prisma.ConversationUpdateInput = {};
      if (!conversation.source) data.source = input.portal;
      if (!conversation.firstInboundAt && !conversation.sourceReceivedAt) data.sourceReceivedAt = input.receivedAt;
      if (!conversation.listingRef && (match?.ref || input.listingRef)) data.listingRef = match?.ref ?? input.listingRef;
      if (!conversation.listingLabel && label) data.listingLabel = label;
      if (!conversation.leadName && input.name) data.leadName = input.name;
      portalChanged = Object.keys(data).length > 0;
      if (portalChanged) {
        conversation = await this.prisma.conversation.update({ where: { id: conversation.id }, data });
      }
    }
    await this.recordCrmEvents({
      settings,
      events: createdPortal ? ["lead.created"] : portalChanged ? ["lead.updated"] : [],
      data: {
        conversationId: conversation.id,
        phone,
        name: conversation.leadName ?? input.name,
        channel: "whatsapp",
        source: input.portal,
        status: conversation.status,
        language: null,
        agent: null,
        handedOff: Boolean(conversation.handedOffAt),
        viewingBooked: conversation.status === "viewing_booked",
        viewingTime: null,
      },
    });
    if (match) await this.rememberOfferedRef(conversation.id, conversation.state, match.ref);
    const noted = await this.portalEmailNoted(conversation.id, input.inboundEmailId);
    if (!noted) {
      const body = [input.message, input.listingRef ? `Ref ${input.listingRef}` : "", input.location ?? "", input.listingUrl ?? ""]
        .filter(Boolean)
        .join("\n")
        .slice(0, 4000);
      await this.prisma.message.create({
        data: {
          conversationId: conversation.id,
          audience: "lead",
          phone,
          direction: "in",
          body: body || "Portal enquiry",
          kind: "email",
          status: "received",
          meta: {
            inboundEmailId: input.inboundEmailId,
            portal: input.portal,
            leadType: input.leadType,
            confidence: input.confidence,
            listingUrl: input.listingUrl,
          } as Prisma.InputJsonValue,
        },
      });
      if (plan !== "skip_opt_out") {
        await this.recordConsent({
          workspaceId: settings.id,
          conversationId: conversation.id,
          phone,
          purpose: "service",
          action: "granted",
          source: "portal_email",
          language: null,
        });
      }
    }
    if (plan === "skip_opt_out") return { conversationId: conversation.id, status: "opted_out", retryAt: null };
    if (plan === "attach_only") return { conversationId: conversation.id, status: "attached", retryAt: null };
    if (input.deferSend) {
      const quiet = portalIntroSendAt(new Date());
      return { conversationId: conversation.id, status: "deferred", retryAt: quiet.at };
    }
    const language = conversation.language === "ar" ? "ar" : "en";
    const details = await this.templateDetails(conversation.id, language);
    const template = templateBody(PORTAL_INTRO_TEMPLATE, language) ?? "";
    const text = fillTemplate(template, templateParams(PORTAL_INTRO_TEMPLATE, details));
    const sent = await this.deliver({
      conversationId: conversation.id,
      audience: "lead",
      phone,
      outbound: { text },
      channel: "whatsapp",
      shadow: settings.shadowMode,
      workspaceId: settings.id,
      templateRole: "portal_intro",
      meta: { portalIntro: true, templateRole: "portal_intro" },
    });
    return { conversationId: conversation.id, status: sent.status, retryAt: null };
  }

  private async matchListingRef(settings: ResolvedWorkspace, ref: string | null): Promise<Listing | null> {
    const wanted = ref?.trim().toLowerCase();
    if (!wanted || typeof this.prisma.listing?.findMany !== "function") return null;
    try {
      const listings = (await this.listListings(settings.id)) as Listing[];
      return listings.find((item) => item.ref.trim().toLowerCase() === wanted) ?? null;
    } catch {
      return null;
    }
  }

  private async rememberOfferedRef(conversationId: string, raw: unknown, ref: string) {
    const state = asState(raw);
    const refs = state.offeredListingRefs ?? [];
    if (refs.includes(ref)) return;
    state.offeredListingRefs = [ref, ...refs];
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { state: state as unknown as Prisma.InputJsonValue },
    });
  }

  private async portalEmailNoted(conversationId: string, inboundEmailId: string): Promise<boolean> {
    if (typeof this.prisma.message.findMany !== "function") return false;
    const rows = await this.prisma.message.findMany({ where: { conversationId, kind: "email" } });
    return rows.some((row) => asMeta(row.meta).inboundEmailId === inboundEmailId);
  }

  private async portalIntroAlreadySent(conversationId: string): Promise<boolean> {
    if (typeof this.prisma.message.findMany !== "function") return false;
    const rows = await this.prisma.message.findMany({ where: { conversationId, audience: "lead", direction: "out" } });
    return rows.some((row) => {
      if (asMeta(row.meta).portalIntro !== true) return false;
      return row.status === "sent" || row.status === "draft" || row.status === "delivered" || row.status === "read";
    });
  }

  async ingest(input: Inbound) {
    if (productMode() && input.channel === "simulator") {
      throw new ForbiddenException("Simulator is disabled for this workspace");
    }
    const phone = normalizePhone(input.phone);
    const lock = `${productMode() ? this.requiredWorkspace(input.workspaceId) : input.workspaceId || DEMO_WORKSPACE_ID}:${phone}`;
    const pending: { job: LeadExportJob | null } = { job: null };
    const conversation = await this.withLock(lock, () => this.ingestLocked({ ...input, phone }, pending));
    if (pending.job) await this.maybeExportLead(pending.job);
    return conversation;
  }

  async approve(conversationId: string, messageId: string, body?: string, workspaceId?: string | null) {
    const workspace = await this.getSettings(workspaceId);
    const conversation = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conversation) throw new NotFoundException("Lead not found");
    assertWorkspaceMatch(workspace, (conversation as { workspaceId?: string }).workspaceId);
    const message = await this.prisma.message.findFirst({
      where: { id: messageId, conversationId, status: "draft" },
    });
    if (!message) throw new NotFoundException("Draft not found");
    if (productMode() && workspace.shadowForced) {
      throw new ConflictException({ code: "billing_inactive", message: "Billing is not active. Replies stay drafts until it is." });
    }
    const prior = asMeta(message.meta);
    const original = message.body;
    const draft = typeof prior.draft === "string" && prior.draft ? prior.draft : original;
    const text = body?.trim() || original;
    if (asState(conversation.state).optedOut) {
      await this.prisma.message.update({
        where: { id: message.id },
        data: { body: text, status: "not_sent", waMessageId: null, meta: replyMeta("approval", { reason: "opted_out" }, draft) },
      });
      throw new BadRequestException(OPTED_OUT_MESSAGE);
    }
    let waMessageId: string | null = null;
    let status = "sent";
    let reason: string | undefined;
    let sendFailed = false;
    let storedBody = text;
    if (conversation.channel === "whatsapp") {
      const ctx = await this.onboarding.context(workspace.id, conversation.phoneNumberId);
      const windowOpen = serviceWindowIsOpen(await this.lastLeadInbound(conversation.id));
      if (!ctx) {
        status = "not_sent";
        reason = "no_whatsapp_connection";
        this.log.warn(`WhatsApp reply not sent for conversation ${conversation.id}: no_whatsapp_connection`);
      } else if (!windowOpen) {
        const detected = roleForClosedWindow("lead", text);
        const role = !productMode() && detected === "follow_up" ? null : detected;
        const language = conversation.language === "ar" ? "ar" : "en";
        const prepared = role
          ? await this.prepareClosedTemplate({
              workspaceId: workspace.id,
              conversationId: conversation.id,
              language,
              role,
              fallbackText: text,
            })
          : null;
        if (!prepared) {
          status = "window_closed";
          reason = role ? "window_closed_no_template" : "window_closed";
          await this.alertWindowClosed({
            conversationId: conversation.id,
            workspaceId: workspace.id,
            leadPhone: message.phone,
          });
          await this.prisma.message.update({
            where: { id: message.id },
            data: { body: text, status, waMessageId: null, meta: replyMeta("approval", { reason }, draft) },
          });
          throw new BadRequestException(WINDOW_CLOSED_MESSAGE);
        }
        storedBody = prepared.text;
        try {
          waMessageId = await this.whatsapp.sendTemplate(ctx, message.phone, prepared.name, language, prepared.params);
          status = "sent";
        } catch (error) {
          status = "not_sent";
          sendFailed = true;
          reason = sendFailureReason(error);
          this.log.error(`Send failed for conversation ${conversation.id}: ${reason}`);
          if (error instanceof WhatsappUnauthorizedError) await this.noteTokenInvalid(workspace.id);
        }
      } else {
        try {
          waMessageId = await this.whatsapp.sendOutbound(ctx, message.phone, {
            text,
            interactive: (message.interactive as unknown as Outbound["interactive"]) ?? undefined,
          });
        } catch (error) {
          status = "not_sent";
          sendFailed = true;
          reason = sendFailureReason(error);
          this.log.error(`Send failed for conversation ${conversation.id}: ${reason}`);
          if (error instanceof WhatsappUnauthorizedError) await this.noteTokenInvalid(workspace.id, ctx.phoneNumberId);
        }
      }
    } else {
      await this.logWhatsApp(conversation.id, message.phone, workspace.id);
    }
    await this.prisma.message.update({
      where: { id: message.id },
      data: {
        body: storedBody,
        status,
        waMessageId,
        meta: replyMeta("approval", reason ? { reason } : undefined, draft),
      },
    });
    if (sendFailed) {
      await this.recordManagerAlert({
        conversationId: conversation.id,
        workspaceId: workspace.id,
        leadPhone: message.phone,
        kind: "send_failed",
        reason,
      });
    }
    if (status === "sent" && !conversation.firstReplyAt) {
      await this.prisma.conversation.update({
        where: { id: conversation.id },
        data: { firstReplyAt: new Date() },
      });
    }
    return this.getConversation(conversationId, workspace.id);
  }

  async agentAction(conversationId: string, action: "ack" | "confirm" | "decline", workspaceId?: string | null) {
    const workspace = await this.getSettings(workspaceId);
    const pending: { job: LeadExportJob | null } = { job: null };
    const result = await this.withLock(`conv:${conversationId}`, async () => {
      const conversation = await this.prisma.conversation.findUnique({
        where: { id: conversationId },
        include: { assignedAgent: true },
      });
      if (!conversation) throw new NotFoundException("Lead not found");
      assertWorkspaceMatch(workspace, (conversation as { workspaceId?: string }).workspaceId);
      const settings = workspace;
      const state = asState(conversation.state);
      const exportBefore = {
        status: conversation.status,
        viewingConfirmed: state.viewing?.status === "confirmed",
      };
      const crmBefore: CrmLeadSnap = {
        status: conversation.status,
        handedOff: Boolean(conversation.handedOffAt) || state.humanHeld === true,
        viewingBooked: exportBefore.viewingConfirmed || conversation.status === "viewing_booked",
        name: conversation.leadName,
        agent: state.agentName ?? conversation.assignedAgent?.name ?? null,
        language: state.language ?? null,
      };
      const result = handleAgentAction({
        state,
        action,
        agentName: conversation.assignedAgent?.name ?? state.agentName ?? "Agent",
        agentGender: agentGender(conversation.assignedAgent?.gender),
        now: new Date(),
      });
      if (result.error) return { error: result.error, conversation: await this.getConversation(conversationId, workspace.id) };
      const confirmedNow =
        action === "confirm" && result.state.viewing?.status === "confirmed" && !conversation.viewingConfirmedAt
          ? new Date()
          : undefined;
      await this.persistState(conversation.id, result.state, {
        agentAckAt: conversation.agentAckAt ?? new Date(),
        ...(confirmedNow ? { viewingConfirmedAt: confirmedNow } : {}),
      });
      const agentPhone = conversation.assignedAgent?.phone ?? "";
      await this.prisma.message.create({
        data: {
          conversationId: conversation.id,
          audience: "agent",
          phone: agentPhone,
          direction: "in",
          body:
            action === "ack"
              ? "Acknowledged"
              : action === "confirm"
                ? "Confirmed the viewing"
                : "Declined the slot",
          kind: "text",
          status: "received",
        },
      });
      for (const outbound of result.lead) {
        await this.deliver({
          conversationId: conversation.id,
          audience: "lead",
          phone: conversation.leadPhone,
          outbound,
          channel: conversation.channel as Channel,
          shadow: settings.shadowMode,
          workspaceId: settings.id,
        });
      }
      await this.recordCrmEvents({
        settings,
        events: crmEvents({
          created: false,
          before: crmBefore,
          after: {
            status: result.state.status,
            handedOff: crmBefore.handedOff || result.state.humanHeld === true || result.state.handoffSent === true,
            viewingBooked: result.state.viewing?.status === "confirmed" || result.state.status === "viewing_booked",
            name: conversation.leadName,
            agent: result.state.agentName ?? crmBefore.agent,
            language: result.state.language ?? crmBefore.language,
          },
        }),
        data: {
          conversationId: conversation.id,
          phone: conversation.leadPhone,
          name: conversation.leadName,
          channel: conversation.channel,
          source: conversation.source ?? null,
          status: result.state.status,
          language: result.state.language ?? null,
          agent: result.state.agentName ?? crmBefore.agent,
          handedOff: crmBefore.handedOff || result.state.humanHeld === true || result.state.handoffSent === true,
          viewingBooked: result.state.viewing?.status === "confirmed" || result.state.status === "viewing_booked",
          viewingTime: result.state.viewing?.labelEn ?? result.state.viewing?.labelAr ?? null,
        },
      });
      pending.job = {
        settings,
        conversationId: conversation.id,
        phone: conversation.leadPhone,
        name: conversation.leadName,
        createdAt: conversation.createdAt,
        before: exportBefore,
        after: result.state,
      };
      return this.getConversation(conversationId, workspace.id);
    });
    await this.scheduleConfirmedReminder(action, result);
    if (pending.job) await this.maybeExportLead(pending.job);
    return result;
  }

  async agentReply(conversationId: string, body: string, workspaceId?: string | null) {
    const workspace = await this.getSettings(workspaceId);
    const conversation = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conversation) throw new NotFoundException("Lead not found");
    assertWorkspaceMatch(workspace, (conversation as { workspaceId?: string }).workspaceId);
    const state = asState(conversation.state);
    if (state.optedOut) throw new BadRequestException(OPTED_OUT_MESSAGE);
    const text = body.trim();
    if (!text) throw new BadRequestException("Message is empty");
    const windowOpen = conversation.channel !== "whatsapp" || serviceWindowIsOpen(await this.lastLeadInbound(conversation.id));
    if (!windowOpen) throw new BadRequestException(WINDOW_CLOSED_MESSAGE);
    state.agentAcknowledged = true;
    await this.persistState(conversation.id, state, { agentAckAt: conversation.agentAckAt ?? new Date() });
    const delivered = await this.deliver({
      conversationId: conversation.id,
      audience: "lead",
      phone: conversation.leadPhone,
      outbound: { text },
      channel: conversation.channel as Channel,
      shadow: false,
      workspaceId: workspace.id,
      source: "human",
    });
    await this.prisma.message.create({
      data: {
        conversationId: conversation.id,
        audience: "agent",
        phone: state.agentId ? (await this.prisma.agent.findUnique({ where: { id: state.agentId } }))?.phone ?? "" : "",
        direction: "out",
        body: delivered.body || text,
        kind: "text",
        status: delivered.sent ? "sent" : "not_sent",
        meta: replyMeta("human"),
      },
    });
    return this.getConversation(conversationId, workspace.id);
  }

  async setHumanHandoff(conversationId: string, action: "take" | "return", workspaceId?: string | null) {
    const workspace = await this.getSettings(workspaceId);
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { assignedAgent: true },
    });
    if (!conversation) throw new NotFoundException("Lead not found");
    assertWorkspaceMatch(workspace, (conversation as { workspaceId?: string }).workspaceId);
    const state = asState(conversation.state);
    const language = state.language === "ar" ? "ar" : "en";
    if (action === "return") {
      state.humanHeld = false;
      await this.persistState(conversation.id, state, {});
      await this.prisma.message.create({
        data: {
          conversationId: conversation.id,
          audience: "agent",
          phone: conversation.assignedAgent?.phone ?? "",
          direction: "in",
          body: language === "ar" ? "أُعيدت المحادثة للمساعد" : "Handed back to the assistant",
          kind: "text",
          status: "received",
          meta: replyMeta("human", { handoff: "return" }),
        },
      });
      return this.getConversation(conversationId, workspace.id);
    }
    if (state.humanHeld) return this.getConversation(conversationId, workspace.id);
    const agentName = conversation.assignedAgent?.name || state.agentName || (language === "ar" ? "الوكيل" : "An agent");
    state.humanHeld = true;
    state.handoffReason = state.handoffReason ?? "human";
    if (state.status === "new" || state.status === "qualifying") state.status = "handed_off";
    if (!state.agentName && conversation.assignedAgent?.name) state.agentName = conversation.assignedAgent.name;
    await this.persistState(conversation.id, state, {
      handedOffAt: conversation.handedOffAt ?? new Date(),
    });
    await this.recordCrmEvents({
      settings: workspace,
      events: ["lead.handoff"],
      data: {
        conversationId: conversation.id,
        phone: conversation.leadPhone,
        name: conversation.leadName,
        channel: conversation.channel,
        source: conversation.source ?? null,
        status: state.status,
        language,
        agent: state.agentName ?? agentName,
        handedOff: true,
        viewingBooked: state.viewing?.status === "confirmed" || state.status === "viewing_booked",
        viewingTime: state.viewing?.labelEn ?? state.viewing?.labelAr ?? null,
      },
    });
    await this.prisma.message.create({
      data: {
        conversationId: conversation.id,
        audience: "agent",
        phone: conversation.assignedAgent?.phone ?? "",
        direction: "in",
        body: language === "ar" ? `تولّى ${agentName} المحادثة` : `${agentName} took over the conversation`,
        kind: "text",
        status: "received",
        meta: replyMeta("human", { handoff: "take" }),
      },
    });
    if (!state.optedOut) {
      const line = takeoverMessage(language, agentName, workspace.slaMinutes);
      const disclosure =
        !state.disclosedAt && productMode()
          ? disclosureLine(language, workspace.brokerageName, {
              disclosureEn: workspace.disclosureEn,
              disclosureAr: workspace.disclosureAr,
              disclosureRequired: true,
            })
          : null;
      const delivery = await this.deliver({
        conversationId: conversation.id,
        audience: "lead",
        phone: conversation.leadPhone,
        outbound: { text: attachDisclosure(line, disclosure), verbatim: true },
        channel: conversation.channel as Channel,
        shadow: workspace.shadowMode,
        workspaceId: workspace.id,
        source: "human",
        disclosure,
      });
      if (disclosure && (delivery.status === "sent" || delivery.status === "draft") && delivery.body.includes(disclosure)) {
        state.disclosedAt = new Date().toISOString();
        await this.persistState(conversation.id, state, {});
      }
    }
    return this.getConversation(conversationId, workspace.id);
  }

  /** A follow-up, nudge, or viewing reminder. The reminder names the listing, Dubai time, and agent; a closed window sends that text as the template. */
  async sendFollowUp(
    conversationId: string,
    role: "follow_up" | "nudge" | "viewing_reminder",
    workspaceId?: string | null,
    options?: { suppressAlert?: boolean },
  ): Promise<{ sent: boolean; status: string; body: string; reason?: string }> {
    const workspace = await this.getSettings(workspaceId);
    const conversation = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conversation) throw new NotFoundException("Lead not found");
    assertWorkspaceMatch(workspace, (conversation as { workspaceId?: string }).workspaceId);
    if (asState(conversation.state).optedOut) throw new BadRequestException(OPTED_OUT_MESSAGE);
    const language = conversation.language === "ar" ? "ar" : "en";
    if (role === "viewing_reminder" && !formatConfirmedViewingTime(asState(conversation.state).viewing, language)) {
      return { sent: false, status: "skipped", body: "" };
    }
    const templateRole: TemplateRole = role === "viewing_reminder" ? "viewing_reminder" : "follow_up";
    const text =
      role === "viewing_reminder"
        ? await this.viewingReminderText(conversation.id, language)
        : language === "ar"
          ? "متابعة"
          : "follow-up";
    return this.deliver({
      conversationId: conversation.id,
      audience: "lead",
      phone: conversation.leadPhone,
      outbound: { text },
      channel: conversation.channel as Channel,
      shadow: false,
      workspaceId: workspace.id,
      templateRole,
      source: "template",
      suppressAlert: options?.suppressAlert,
    });
  }

  /**
   * The queued viewing reminder. One claim per stored start time.
   * A cancelled viewing, an opted-out lead, a quiet hour, or a viewing that already started is skipped.
   * An agent holding the chat still gets this reminder. It is informational and already agreed, and it does not resume qualification.
   */
  async sendScheduledViewingReminder(conversationId: string, startsAt: string, now = new Date()) {
    if (dubaiQuietHours(now)) return { sent: false, status: "skipped", body: "" };
    return withSystemScope(async () => {
      const conversation = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
      if (!conversation) return { sent: false, status: "skipped", body: "" };
      const state = asState(conversation.state);
      const viewing = state.viewing;
      if (!viewing || viewing.status !== "confirmed" || viewing.startsAt !== startsAt) {
        return { sent: false, status: "skipped", body: "" };
      }
      if (viewingReminderWaiting(state, startsAt, now)) return { sent: false, status: "skipped", body: "" };
      const start = new Date(startsAt);
      if (Number.isNaN(start.getTime()) || start.getTime() <= now.getTime()) {
        return { sent: false, status: "skipped", body: "" };
      }
      const workspaceId = String((conversation as { workspaceId?: string | null }).workspaceId ?? "").trim();
      if (productMode() && !workspaceId) return { sent: false, status: "skipped", body: "" };
      const scopeId = workspaceId || DEMO_WORKSPACE_ID;
      return withWorkspace(
        scopeId,
        async () => await this.claimAndSendViewingReminder(conversationId, startsAt, scopeId, now),
      );
    });
  }

  private async claimAndSendViewingReminder(conversationId: string, startsAt: string, workspaceId: string, now: Date) {
    const conversation = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conversation) return { sent: false, status: "skipped", body: "" };
    const state = asState(conversation.state);
    if (viewingReminderWaiting(state, startsAt, now)) return { sent: false, status: "skipped", body: "" };
    const retryDue = viewingReminderRetryDue(state, startsAt, now);
    if (conversation.viewingReminderFor === startsAt && !retryDue) return { sent: false, status: "skipped", body: "" };
    if (!retryDue) {
      const claimed = await this.prisma.conversation.updateMany({
        where: {
          id: conversationId,
          OR: [{ viewingReminderFor: null }, { viewingReminderFor: { not: startsAt } }],
        },
        data: { viewingReminderFor: startsAt },
      });
      if (!claimed || claimed.count === 0) return { sent: false, status: "skipped", body: "" };
    }
    try {
      const result = await this.sendFollowUp(conversationId, "viewing_reminder", workspaceId, { suppressAlert: true });
      if (result.status === "sent" || result.status === "draft") {
        await this.clearViewingReminderOutcome(conversationId, startsAt);
        return result;
      }
      await this.recordViewingReminderFailure(conversationId, startsAt, workspaceId, result.reason || result.status || "not_sent", now);
      return result;
    } catch (error) {
      const reason = error instanceof BadRequestException ? "opted_out" : sendFailureReason(error);
      await this.recordViewingReminderFailure(conversationId, startsAt, workspaceId, reason, now);
      return { sent: false, status: "not_sent", body: "", reason };
    }
  }

  private async scheduleConfirmedReminder(action: "ack" | "confirm" | "decline", result: unknown): Promise<void> {
    if (!productMode()) return;
    if (action !== "confirm" || !result || typeof result !== "object") return;
    if ("error" in result && (result as { error?: string }).error) return;
    const row = result as {
      id?: string;
      viewingConfirmedAt?: Date | string | null;
      state?: { viewing?: { status?: string; startsAt?: string | null } };
    };
    const startsAt = row.state?.viewing?.status === "confirmed" ? row.state.viewing.startsAt : null;
    if (!row.id || !startsAt) return;
    const confirmedAt = reminderConfirmedAt(row.viewingConfirmedAt);
    const at = viewingReminderAt(startsAt, confirmedAt);
    if (!at) return;
    if (!this.viewingReminderScheduler) {
      this.log.warn(`Viewing reminder for ${row.id} stays with the scheduler tick because pg-boss is down`);
      return;
    }
    try {
      await this.viewingReminderScheduler(row.id, startsAt, at);
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`Viewing reminder for ${row.id} was not scheduled: ${message}`);
    }
  }

  /** Drops a retry marker after the reminder is actually sent. The claim column stays. */
  private async clearViewingReminderOutcome(conversationId: string, startsAt: string): Promise<void> {
    const row = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!row) return;
    const state = asState(row.state);
    if (!state.viewingReminder || state.viewingReminder.startsAt !== startsAt) return;
    state.viewingReminder = null;
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { state: state as unknown as Prisma.InputJsonValue },
    });
  }

  /**
   * Keeps the claim. A permanent failure is recorded once and alerts the manager once.
   * A transient failure waits 2 minutes, then 10 minutes, and the third failure is permanent.
   * The next try is not placed in quiet hours or at or after the viewing.
   */
  private async recordViewingReminderFailure(
    conversationId: string,
    startsAt: string,
    workspaceId: string,
    reason: string,
    now: Date,
  ): Promise<void> {
    const row = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!row) return;
    const state = asState(row.state);
    const previous = state.viewingReminder?.startsAt === startsAt ? state.viewingReminder : null;
    const attempts = (previous?.attempts ?? 0) + 1;
    const transient = !viewingReminderFailureIsFinal(reason);
    const delay = REMINDER_BACKOFF_MS[attempts - 1];
    const next = transient && attempts < REMINDER_ATTEMPTS && delay != null
      ? legalReminderRetryAt(new Date(now.getTime() + delay), startsAt)
      : null;
    const failed = !next;
    state.viewingReminder = {
      startsAt,
      status: failed ? "failed" : "retrying",
      reason,
      attempts,
      ...(next ? { nextAttemptAt: next.toISOString() } : {}),
    };
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { state: state as unknown as Prisma.InputJsonValue },
    });
    if (failed) await this.alertViewingReminderOnce({ conversationId, workspaceId, leadPhone: row.leadPhone, startsAt, reason });
  }

  /** One manager note per conversation and stored viewing time. */
  private async alertViewingReminderOnce(input: {
    conversationId: string;
    workspaceId: string;
    leadPhone: string;
    startsAt: string;
    reason: string;
  }): Promise<void> {
    try {
      if (typeof this.prisma.message.findMany === "function") {
        const rows = await this.prisma.message.findMany({
          where: { conversationId: input.conversationId, audience: "manager" },
        });
        if (rows.some((row) => asMeta(row.meta).viewingStartsAt === input.startsAt)) return;
      }
      const settings = await this.getSettings(input.workspaceId);
      const phone = settings.managerPhone.trim();
      if (!phone) return;
      const conversation = await this.prisma.conversation.findUnique({ where: { id: input.conversationId } });
      const alertLanguage = conversation?.language === "ar" ? "ar" : "en";
      const text = managerAlertBody({
        kind: "send_failed",
        leadPhone: input.leadPhone,
        reason: input.reason,
        language: alertLanguage,
      });
      await this.writeRow(input.conversationId, () =>
        this.prisma.message.create({
          data: {
            conversationId: input.conversationId,
            audience: "manager",
            phone,
            direction: "out",
            body: text,
            kind: "text",
            status: "internal",
            meta: replyMeta("engine", {
              reason: "viewing_reminder_failed",
              viewingStartsAt: input.startsAt,
              detail: input.reason,
              internal: true,
            }),
          },
        }),
      );
    } catch {
      this.log.warn(`Viewing reminder alert was not stored for conversation ${input.conversationId}`);
    }
  }

  /**
   * Backup for a missed pg-boss job. Product mode only.
   * Each tick sends a confirmed viewing whose reminder time has passed, that has not been claimed,
   * and whose viewing has not started. A failed reminder stays claimed. A transient failure waits
   * for its backoff. Quiet hours wait until morning.
   */
  private async sendDueViewingReminders(now = new Date()): Promise<void> {
    if (!productMode() || dubaiQuietHours(now)) return;
    const store = this.prisma.conversation;
    if (!store || typeof store.findMany !== "function") return;
    let rows: Array<{
      id: string;
      state?: unknown;
      viewingReminderFor?: string | null;
      viewingConfirmedAt?: Date | string | null;
    }> = [];
    try {
      rows = await withSystemScope(
        async () => await store.findMany({ where: { viewingConfirmedAt: { not: null } } }),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`Viewing reminder scan skipped: ${message}`);
      return;
    }
    for (const row of rows) {
      if (!row?.id || !row.viewingConfirmedAt) continue;
      const state = asState(row.state);
      const startsAt = state.viewing?.startsAt ?? null;
      if (state.viewing?.status !== "confirmed" || !startsAt) continue;
      if (viewingReminderWaiting(state, startsAt, now)) continue;
      if (row.viewingReminderFor === startsAt && !viewingReminderRetryDue(state, startsAt, now)) continue;
      const start = new Date(startsAt);
      if (Number.isNaN(start.getTime()) || start.getTime() <= now.getTime()) continue;
      const at = viewingReminderAt(startsAt, reminderConfirmedAt(row.viewingConfirmedAt));
      if (!at || at.getTime() > now.getTime()) continue;
      await this.sendScheduledViewingReminder(row.id, startsAt, now);
    }
  }

  /**
   * Day 1, 3 and 7 follow-ups. Product mode only, and only while the workspace leaves the toggle on.
   * Quiet hours wait until 08:00 Dubai. A reply, opt-out, handoff, or closed lead is marked and left alone.
   * Leads created before follow-ups shipped, or more than 8 days ago, are left alone.
   */
  private async sendDueFollowUps(now = new Date()): Promise<void> {
    if (!productMode() || dubaiQuietHours(now)) return;
    const store = this.prisma.conversation;
    if (!store || typeof store.findMany !== "function" || typeof store.updateMany !== "function") return;
    let rows: FollowUpRow[] = [];
    try {
      rows = await withSystemScope(
        async () =>
          await store.findMany({
            where: {
              systemThread: false,
              isTest: false,
              followUpsStopped: false,
              followUp7At: null,
              firstInboundAt: { not: null },
              createdAt: { gte: followUpCreatedCutoff(now) },
            },
          }),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`Follow-up scan skipped: ${message}`);
      return;
    }
    const enabled = new Map<string, boolean>();
    const shadow = new Map<string, boolean>();
    for (const row of rows) {
      if (!row?.id) continue;
      try {
        await this.sendDueFollowUp(row, now, enabled, shadow);
      } catch (error) {
        const message = error instanceof Error ? error.message : "error";
        this.log.warn(`Follow-up for ${row.id} skipped: ${message}`);
      }
    }
  }

  private async sendDueFollowUp(
    row: FollowUpRow,
    now: Date,
    enabled: Map<string, boolean>,
    shadow: Map<string, boolean>,
  ): Promise<void> {
    const plan = planFollowUp(followUpLeadOf(row), now);
    if (plan.action === "skip" || plan.action === "wait") return;
    if (plan.action === "stop") {
      await this.prisma.conversation.updateMany({
        where: { id: row.id, followUpsStopped: false },
        data: { followUpsStopped: true },
      });
      return;
    }
    const workspaceId = String(row.workspaceId ?? "").trim();
    if (!workspaceId) return;
    if (!(await this.followUpsAllowed(workspaceId, enabled, shadow))) return;
    const column = followUpColumn(plan.day);
    const stamped = new Date(now.getTime());
    const data: { followUp1At?: Date; followUp3At?: Date; followUp7At?: Date } = {};
    for (const day of plan.claimDays) data[followUpColumn(day)] = stamped;
    const claimed = await withWorkspace(
      workspaceId,
      async () =>
        await this.prisma.conversation.updateMany({
          where: { id: row.id, followUpsStopped: false, [column]: null },
          data,
        }),
    );
    if (!claimed || claimed.count === 0) return;
    const language = row.language === "ar" ? "ar" : "en";
    const text =
      plan.delivery === "freeform"
        ? followUpFreeform(language, await this.followUpNames(row, language))
        : language === "ar"
          ? "متابعة"
          : "follow-up";
    try {
      const result = await withWorkspace(workspaceId, async () =>
        this.deliver({
          conversationId: row.id,
          audience: "lead",
          phone: String(row.leadPhone ?? ""),
          outbound: { text },
          channel: (row.channel as Channel) || "whatsapp",
          shadow: shadow.get(workspaceId) === true,
          workspaceId,
          templateRole: "follow_up",
          source: plan.delivery === "freeform" ? "engine" : "template",
          forceTemplate: plan.delivery === "template",
          suppressAlert: true,
        }),
      );
      if (result.status === "sent" || result.status === "draft") return;
      await this.releaseFollowUpClaim(row.id, workspaceId, column, stamped);
    } catch (error) {
      await this.releaseFollowUpClaim(row.id, workspaceId, column, stamped);
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`Follow-up for ${row.id} was not sent: ${message}`);
    }
  }

  private async followUpsAllowed(workspaceId: string, enabled: Map<string, boolean>, shadow: Map<string, boolean>): Promise<boolean> {
    if (enabled.has(workspaceId)) return enabled.get(workspaceId) === true;
    try {
      const settings = await withWorkspace(workspaceId, async () => await this.getSettings(workspaceId));
      const on = settings.followUpsEnabled !== false;
      enabled.set(workspaceId, on);
      shadow.set(workspaceId, settings.shadowMode === true);
      return on;
    } catch (error) {
      enabled.set(workspaceId, false);
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`Follow-ups skipped for workspace ${workspaceId}: ${message}`);
      return false;
    }
  }

  private async followUpNames(
    row: FollowUpRow,
    language: "en" | "ar",
  ): Promise<{ leadName: string | null; agentName: string | null; listing: string | null }> {
    const missing = language === "ar" ? "لم يُذكر" : "Not shared yet";
    const genericAgent = language === "ar" ? "الوكيل" : "your agent";
    try {
      const details = await this.templateDetails(row.id, language);
      return {
        leadName: followUpName(details.leadName, missing, row.leadPhone),
        agentName: followUpName(details.agentName, genericAgent),
        listing: followUpName(details.listing, missing),
      };
    } catch {
      return { leadName: followUpName(row.leadName, missing, row.leadPhone), agentName: null, listing: null };
    }
  }

  /** Drops only the day that failed, so an earlier claimed day is not sent later and this day can retry. */
  private async releaseFollowUpClaim(
    conversationId: string,
    workspaceId: string,
    column: "followUp1At" | "followUp3At" | "followUp7At",
    stamped: Date,
  ): Promise<void> {
    try {
      await withWorkspace(
        workspaceId,
        async () =>
          await this.prisma.conversation.updateMany({
            where: { id: conversationId, [column]: stamped },
            data: { [column]: null },
          }),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`Follow-up claim for ${conversationId} was not released: ${message}`);
    }
  }

  /** SLA and token health for this tick. A second instance skips the tick when the lock is held. */
  async runSchedulerTick(now = new Date()): Promise<void> {
    if (typeof this.prisma.$transaction !== "function") {
      await this.runSlaCheck();
      await this.runTokenHealth();
      await this.runBillingJobs();
      await this.purgeRevokedSessions();
      await this.sendDueViewingReminders(now);
      await this.sendDueFollowUps(now);
      await this.sweepCrmDeliveries();
      this.kickListingFeeds();
      return;
    }
    let ran = false;
    await this.prisma.$transaction(
      async (tx) => {
        if (!(await this.trySchedulerLock(tx))) return;
        ran = true;
        await this.runSlaCheck();
        await this.runTokenHealth();
        await this.runBillingJobs();
        await this.purgeRevokedSessions();
      },
      { maxWait: 2_000, timeout: SCHEDULER_TICK_TIMEOUT_MS },
    );
    if (ran) {
      await this.sendDueViewingReminders(now);
      await this.sendDueFollowUps(now);
      await this.sweepCrmDeliveries();
    }
    this.kickListingFeeds();
  }

  /** Feed fetches can take tens of seconds, so they run outside the tick transaction and its job timeout. */
  private kickListingFeeds() {
    if (this.feedsRunning) return;
    this.feedsRunning = true;
    void this.runListingFeeds()
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "error";
        this.log.warn(`Listing feed pass failed: ${message.slice(0, 200)}`);
      })
      .finally(() => {
        this.feedsRunning = false;
      });
  }

  /** Drops logout rows once the copied cookie would have expired anyway. */
  async purgeRevokedSessions(now = new Date()): Promise<{ deleted: number }> {
    const store = this.prisma.revokedSession;
    if (!store || typeof store.deleteMany !== "function") return { deleted: 0 };
    const result = await store.deleteMany({ where: { expiresAt: { lt: now } } });
    return { deleted: result.count ?? 0 };
  }

  private async trySchedulerLock(tx: { $queryRawUnsafe?: (query: string) => Promise<unknown> }): Promise<boolean> {
    if (typeof tx.$queryRawUnsafe !== "function") return true;
    const rows = (await tx.$queryRawUnsafe(
      `SELECT pg_try_advisory_xact_lock(${SCHEDULER_LOCK_KEY_1}, ${SCHEDULER_LOCK_KEY_2}) AS locked`,
    )) as Array<{ locked?: boolean }>;
    return Array.isArray(rows) && rows[0]?.locked === true;
  }

  async runTokenHealth() {
    if (typeof this.onboarding.refreshAllTokens !== "function") return { checked: false };
    const alerts = await this.onboarding.refreshAllTokens({ oncePerDay: true });
    for (const alert of alerts) {
      if (alert.health === "invalid" && alert.workspaceId) await this.notifyTokenInvalid(alert.workspaceId);
      if (!alert.managerPhone || !alert.workspaceId) continue;
      this.log.warn(`WhatsApp token ${alert.health} for workspace ${alert.workspaceId}`);
      try {
        const sent = await withWorkspace(alert.workspaceId, async () => {
          const settings = await this.getSettings(alert.workspaceId);
          const id = await this.managerThread(settings, alert.managerPhone);
          return (
            await this.deliver({
              conversationId: id,
              audience: "manager",
              phone: alert.managerPhone,
              outbound: { text: `${alert.brandName} WhatsApp token is ${alert.health}. Reconnect it from Settings.` },
              channel: "whatsapp",
              shadow: false,
              workspaceId: alert.workspaceId,
            })
          ).sent;
        });
        if (!sent) await this.releaseTokenHealthClaim(alert.workspaceId);
      } catch {
        await this.releaseTokenHealthClaim(alert.workspaceId);
        this.log.warn(`Token alert failed for workspace ${alert.workspaceId}`);
      }
    }
    const reminders = await this.runTokenReminders();
    return { checked: true, alerts: alerts.length, reminders };
  }

  /** Emails workspace owners at 14, 7 and 3 days before the WhatsApp token lapses. */
  async runTokenReminders(): Promise<number> {
    if (typeof this.onboarding.claimTokenReminders !== "function") return 0;
    const reminders = await this.onboarding.claimTokenReminders();
    let emailed = 0;
    for (const reminder of reminders) {
      try {
        const recipients = await this.ownerEmails(reminder.workspaceId);
        const brand = await withWorkspace(reminder.workspaceId, async () => (await this.getSettings(reminder.workspaceId)).brokerageName);
        const mail = tokenExpiryMail({
          brand,
          number: reminder.number,
          daysLeft: reminder.daysLeft,
          link: `${appOrigin()}/onboarding/whatsapp`,
        });
        let sent = 0;
        for (const to of recipients) {
          if ((await deliverAuthMail({ to, ...mail }, process.env, (line) => this.log.warn(line))).emailed) sent++;
        }
        if (sent > 0) emailed++;
        else if (mailConfigured() && recipients.length > 0) await this.onboarding.releaseTokenReminder(reminder);
      } catch {
        await this.onboarding.releaseTokenReminder(reminder).catch(() => undefined);
        this.log.warn(`Token reminder failed for workspace ${reminder.workspaceId}`);
      }
    }
    return emailed;
  }

  private async ownerEmails(workspaceId: string): Promise<string[]> {
    const memberships = (this.prisma as unknown as { membership?: { findMany?: Function } }).membership;
    if (typeof memberships?.findMany !== "function") return [];
    const rows = (await withSystemScope(async () =>
      await this.prisma.membership.findMany({
        where: { workspaceId, role: "owner" },
        select: { user: { select: { email: true } } },
      }),
    )) as Array<{ user: { email: string } | null }>;
    return [...new Set(rows.map((row) => row.user?.email?.trim().toLowerCase() ?? "").filter(Boolean))];
  }

  private async releaseTokenHealthClaim(workspaceId: string) {
    if (!workspaceId || typeof this.onboarding.releaseTokenHealthClaim !== "function") return;
    await this.onboarding.releaseTokenHealthClaim(workspaceId);
  }

  async runSlaCheck() {
    if (!hasWorkspaceModel(this.prisma)) return this.runSlaFor(await this.getSettings());
    const workspaces = await withSystemScope(async () => await this.prisma.workspace.findMany({ select: { id: true } }));
    let alerts = 0;
    for (const workspace of workspaces) {
      alerts += await withWorkspace(workspace.id, async () => (await this.runSlaFor(await this.getSettings(workspace.id))).alerts);
    }
    return { alerts };
  }

  private async runSlaFor(settings: ResolvedWorkspace) {
    const now = new Date();
    const rows = await this.prisma.conversation.findMany({
      where: {
        ...(settings.legacy ? {} : { workspaceId: settings.id }),
        handedOffAt: { not: null },
        agentAckAt: null,
        slaAlertedAt: null,
      },
      include: { assignedAgent: true },
    });
    let alerts = 0;
    for (const row of rows) {
      const state = asState(row.state);
      if (
        !slaDue({
          status: state.status,
          handedOffAt: row.handedOffAt,
          agentAckAt: row.agentAckAt,
          slaAlertedAt: row.slaAlertedAt,
          slaMinutes: settings.slaMinutes,
          now,
        })
      ) {
        continue;
      }
      const managerPhone = settings.managerPhone.trim();
      if (!managerPhone) continue;
      const waited = Math.max(1, Math.round((now.getTime() - row.handedOffAt!.getTime()) / 60_000));
      const outbound = managerAlert({
        brokerageName: settings.brokerageName,
        agentName: row.assignedAgent?.name ?? state.agentName ?? "The agent",
        leadPhone: row.leadPhone,
        waitedMinutes: waited,
        summary: buildSummary(state.qualification),
      });
      const claimed = await this.prisma.conversation.updateMany({
        where: {
          id: row.id,
          slaAlertedAt: null,
          ...(settings.legacy ? {} : { workspaceId: settings.id }),
        },
        data: { slaAlertedAt: now },
      });
      if (claimed.count !== 1) continue;
      let sent = false;
      try {
        sent = (
          await this.deliver({
            conversationId: row.id,
            audience: "manager",
            phone: managerPhone,
            outbound,
            channel: row.channel as Channel,
            shadow: false,
            workspaceId: settings.id,
          })
        ).sent;
      } catch {
        this.log.warn(`SLA alert failed for conversation ${row.id}`);
      }
      if (!sent) {
        await this.prisma.conversation.updateMany({
          where: { id: row.id, ...(settings.legacy ? {} : { workspaceId: settings.id }) },
          data: { slaAlertedAt: null },
        });
        continue;
      }
      alerts += 1;
      if (productMode()) await this.reassignMissedSla(row, settings, now);
    }
    return { alerts };
  }

  /** When the assigned agent misses the SLA, the next agent gets the lead's details. */
  private async reassignMissedSla(
    row: {
      id: string;
      leadPhone: string;
      channel: string;
      state: unknown;
      assignedAgentId?: string | null;
    },
    settings: ResolvedWorkspace,
    now: Date,
  ) {
    try {
      if (typeof this.prisma.agent?.findMany !== "function") return;
      const agents = await this.listAgents(settings.legacy ? undefined : settings.id);
      const state = asState(row.state);
      const decision = reassignAgent({
        agents: agents.map((agent) => routeAgent(agent, 0)),
        currentId: state.agentId ?? row.assignedAgentId ?? null,
        area: state.qualification.area,
        language: state.language === "ar" ? "ar" : "en",
        cursor: settings.rrCursor,
        now,
        timeZone: settings.timezone,
      });
      if (!decision.agent) return;
      state.agentId = decision.agent.id;
      state.agentName = decision.agent.name;
      state.routeReason = decision.reason;
      await this.prisma.conversation.update({
        where: { id: row.id },
        data: {
          assignedAgentId: decision.agent.id,
          state: state as unknown as Prisma.InputJsonValue,
        },
      });
      if (decision.nextCursor !== settings.rrCursor) {
        if (settings.legacy) {
          await this.prisma.settings.update({ where: { id: 1 }, data: { rrCursor: decision.nextCursor } });
        } else if (typeof this.prisma.workspace?.update === "function") {
          await this.prisma.workspace.update({ where: { id: settings.id }, data: { rrCursor: decision.nextCursor } });
        }
      }
      await this.deliver({
        conversationId: row.id,
        audience: "agent",
        phone: decision.agent.phone,
        outbound: {
          text: `New lead ${row.leadPhone}. ${buildSummary(state.qualification)}`,
        },
        channel: row.channel as Channel,
        shadow: false,
        workspaceId: settings.id,
        suppressAlert: true,
        templateRole: "assignment",
      });
    } catch {
      this.log.warn(`SLA reassignment failed for conversation ${row.id}`);
    }
  }

  private async ingestLocked(input: Inbound, pending: { job: LeadExportJob | null } = { job: null }) {
    const settings = await this.getSettings(input.workspaceId);
    if (input.channel === "simulator") assertSimulator(settings);
    const stocked = (await this.listListings(settings.legacy ? undefined : settings.id)) as Listing[];
    const listings = productMode() && !settings.legacy ? stocked.filter((listing) => permitValid(listing)) : stocked;
    const agents = (await this.listAgents(settings.legacy ? undefined : settings.id)) as RouteAgent[];
    const allowLlm = await this.llmAllowed(settings);
    let text = input.text?.trim() ?? "";
    let voice = Boolean(input.voice || input.mediaId || input.audioBase64);
    const usages: LlmUsage[] = [];
    let llmDown = false;
    const noteUsage = (usage: LlmUsage | null | undefined) => {
      if (!usage) return;
      usages.push(usage);
      if (usage.lane === "reply" && llmCallFailed(usage.outcome)) llmDown = true;
    };
    const turnStarted = Date.now();
    const clip = (capMs: number) => clipGeminiTimeout(turnStarted, capMs);

    let createdThisTurn = false;
    let conversation = await this.findByPhone(settings, input.phone);
    if (input.waMessageId) {
      const existing = await this.prisma.message.findUnique({ where: { waMessageId: input.waMessageId } });
      if (existing) return this.conversationOrNull(existing.conversationId, settings.id);
    }
    const line = input.channel === "whatsapp" ? input.phoneNumberId?.trim() || null : null;
    if (!conversation) {
      createdThisTurn = true;
      conversation = await this.prisma.conversation.create({
        data: {
          workspaceId: settings.id,
          leadPhone: input.phone,
          leadName: input.profileName,
          channel: input.channel,
          state: emptyState() as unknown as Prisma.InputJsonValue,
          status: "new",
          ...(line ? { phoneNumberId: line } : {}),
        },
      });
    } else if (line && conversation.phoneNumberId !== line) {
      await this.prisma.conversation.update({ where: { id: conversation.id }, data: { phoneNumberId: line } });
      conversation = { ...conversation, phoneNumberId: line };
    }

    if (input.mediaId && input.channel === "whatsapp") {
      const ctx = await this.onboarding.context(settings.id, line);
      if (!ctx) {
        text = input.transcriptHint || text;
      } else {
        const media = await this.whatsapp.download(ctx, input.mediaId);
        if (await this.dropped(conversation.id)) return null;
        const heard = await this.llm.transcribe(media.buffer, media.mimeType, clip(this.llm.replyTimeoutMs));
        if (heard.usage) usages.push(heard.usage);
        if (await this.dropped(conversation.id)) return null;
        text = heard.text || input.transcriptHint || text;
        voice = true;
      }
    } else if (input.audioBase64) {
      const buffer = Buffer.from(input.audioBase64, "base64");
      if (await this.dropped(conversation.id)) return null;
      const heard = await this.llm.transcribe(
        buffer,
        input.mimeType || "audio/webm",
        clip(this.llm.replyTimeoutMs),
      );
      if (heard.usage) usages.push(heard.usage);
      if (await this.dropped(conversation.id)) return null;
      text = heard.text || input.transcriptHint || text;
      voice = true;
    } else if (voice && input.transcriptHint) {
      text = input.transcriptHint;
    }

    if (!text) {
      if (await this.dropped(conversation.id)) return null;
      const stored = await this.writeRow(conversation.id, () =>
        this.prisma.message.create({
          data: {
            conversationId: conversation.id,
            audience: "lead",
            phone: input.phone,
            direction: "in",
            body: "Voice note",
            kind: "voice",
            status: "received",
            waMessageId: input.waMessageId,
            meta: { voice: true, unheard: true } as Prisma.InputJsonValue,
          },
        }),
      );
      if (!stored) return null;
      const opened = !conversation.firstInboundAt;
      await this.touchInbound(conversation.id, conversation.firstInboundAt);
      if (opened) {
        await this.recordConsent({
          workspaceId: settings.id,
          conversationId: conversation.id,
          phone: input.phone,
          purpose: "service",
          action: "granted",
          source: input.channel,
          language: null,
        });
      }
      const ask = settings.brokerageName;
      await this.deliver({
        conversationId: conversation.id,
        audience: "lead",
        phone: input.phone,
        outbound: {
          text: `I couldn't transcribe that voice note. Please type the message, or try the note again. I'm the assistant for ${ask}.`,
        },
        channel: input.channel,
        shadow: settings.shadowMode,
        workspaceId: settings.id,
        replyForWaMessageId: input.waMessageId,
        replySlot: 0,
      });
      return this.conversationOrNull(conversation.id, settings.id);
    }

    if (await this.dropped(conversation.id)) return null;
    const inboundStored = await this.writeRow(conversation.id, () =>
      this.prisma.message.create({
        data: {
          conversationId: conversation.id,
          audience: "lead",
          phone: input.phone,
          direction: "in",
          body: voice ? text : text,
          kind: voice ? "voice" : "text",
          status: "received",
          waMessageId: input.waMessageId,
          meta: voice ? ({ voice: true, transcript: text } as Prisma.InputJsonValue) : undefined,
        },
      }),
    );
    if (!inboundStored) return null;
    const opened = !conversation.firstInboundAt;
    const priorActivity = opened || !conversation.updatedAt ? null : new Date(conversation.updatedAt);
    await this.touchInbound(conversation.id, conversation.firstInboundAt);
    if (opened) {
      await this.recordConsent({
        workspaceId: settings.id,
        conversationId: conversation.id,
        phone: input.phone,
        purpose: "service",
        action: "granted",
        source: input.channel,
        language: null,
      });
    }

    const state = asState(conversation.state);
    const exportBefore = {
      status: conversation.status,
      viewingConfirmed: state.viewing?.status === "confirmed",
    };
    const crmBefore: CrmLeadSnap = {
      status: conversation.status,
      handedOff: Boolean(conversation.handedOffAt) || state.humanHeld === true || state.handoffSent === true,
      viewingBooked: exportBefore.viewingConfirmed || conversation.status === "viewing_booked",
      name: conversation.leadName ?? null,
      agent: state.agentName ?? null,
      language: state.language ?? null,
    };
    const openLeads = await this.openLeadCounts(settings);
    const routeAgents = agents.map((agent) => routeAgent(agent, openLeads.get(agent.id) ?? 0));
    const listingCounts: Record<string, number> = {};
    for (const listing of listings) listingCounts[listing.community] = (listingCounts[listing.community] ?? 0) + 1;
    let faq: FaqEntry | null = null;
    let knowledgeMeta: Record<string, unknown> | null = null;
    let queryTokens = 0;
    if (!input.selectionId) {
      const found = await this.matchedFaq({ settings, text, listings, state, allowLlm, clip, conversationId: conversation.id, noteUsage });
      faq = found.faq;
      knowledgeMeta = found.meta;
      queryTokens = found.queryTokens;
    }
    if (!faq && !input.selectionId && settings.faqs?.length && allowLlm && this.llm.configured) {
      try {
        const classified = await this.llm.classifyFaq(
          text,
          settings.faqs.map((entry) => entry.label),
          clip(this.llm.extractTimeoutMs),
        );
        if (classified.usage) {
          noteUsage(classified.usage);
          if (llmCallFailed(classified.usage.outcome)) {
            this.log.warn(`FAQ classify failed for conversation ${conversation.id}: ${classified.usage.outcome}`);
          }
        }
        faq = settings.faqs.find((entry) => entry.label === classified.label) ?? null;
      } catch {
        this.log.warn(`FAQ classify failed for conversation ${conversation.id}`);
        faq = null;
      }
    }
    const platform = await readSettingMap(this.prisma);
    const optOutKeywords = keywordList(platform["optout.keywords"]);
    const turnArgs = (next: DeskState) => ({
      state: next,
      input: { text, selectionId: input.selectionId, buttonPayload: input.buttonPayload, voice },
      listings,
      agents: routeAgents,
      rrCursor: settings.rrCursor,
      brokerageName: settings.brokerageName,
      leadPhone: input.phone,
      areas: settings.areas,
      slots: settings.slots,
      areaLabels: settings.areaLabels,
      listingCounts,
      now: new Date(),
      timeZone: settings.timezone,
      questionSteps: settings.questionSteps,
      faq,
      greetingEn: settings.greetingEn,
      greetingAr: settings.greetingAr,
      optOutEn: settings.optOutEn,
      optOutAr: settings.optOutAr,
      optOutKeywords,
      agentHint: settings.agentHint,
      disclosureEn: disclosureForWorkspace(settings.disclosureEn, platform["disclosure.en"]),
      disclosureAr: disclosureForWorkspace(settings.disclosureAr, platform["disclosure.ar"]),
      disclosureRequired: productMode(),
      lastActivityAt: priorActivity,
      pauseOnHandoff: productMode(),
      slaMinutes: settings.slaMinutes,
    });
    const extractPromise =
      allowLlm && !input.selectionId && this.llm.configured
        ? this.llm.extract(text, clip(this.llm.extractTimeoutMs))
        : Promise.resolve({ patch: {} as Partial<Qualification>, usage: null as LlmUsage | null });
    const speculative = handleTurn(turnArgs(state));
    const untouched = speculative.result.lead.map((row) => ({ text: row.text, usage: null as LlmUsage | null }));
    const firstPolishPromise = allowLlm
      ? this.polishLead(
          speculative.result.lead,
          speculative.result.state,
          listings,
          routeAgents,
          clip,
          settings,
        )
      : Promise.resolve(untouched);
    const extracted = await extractPromise.catch(() => {
      this.log.warn(`Extraction failed for conversation ${conversation.id}`);
      return { patch: {} as Partial<Qualification>, usage: null as LlmUsage | null };
    });
    const speculativePolish = await firstPolishPromise.catch(() => {
      llmDown = true;
      return untouched;
    });
    if (await this.dropped(conversation.id)) return null;
    if (extracted.usage) {
      noteUsage(extracted.usage);
      if (extracted.usage.lane !== "reply" && llmCallFailed(extracted.usage.outcome)) {
        this.log.warn(`Extraction failed for conversation ${conversation.id}: ${extracted.usage.outcome}`);
      }
    }
    for (const row of speculativePolish) if (row.usage) noteUsage(row.usage);

    let turned = speculative;
    let polished = speculativePolish;
    if (patchChangesReply(speculative.result.state.qualification, extracted.patch)) {
      const redo = handleTurn({
        ...turnArgs({ ...state, qualification: applyPatch(state.qualification, extracted.patch) }),
        modelBudget: modelBudget(extracted.patch),
      });
      if (leadChanged(speculative.result.lead, redo.result.lead)) {
        if (await this.dropped(conversation.id)) return null;
        try {
          polished = allowLlm
            ? await this.polishLead(redo.result.lead, redo.result.state, listings, routeAgents, clip, settings)
            : redo.result.lead.map((row) => ({ text: row.text, usage: null }));
        } catch {
          llmDown = true;
          polished = redo.result.lead.map((row) => ({ text: row.text, usage: null }));
        }
        if (await this.dropped(conversation.id)) return null;
        for (const row of polished) if (row.usage) noteUsage(row.usage);
      }
      turned = redo;
    }

    if (turned.rrCursor !== settings.rrCursor) {
      if (settings.legacy) {
        await this.prisma.settings.update({ where: { id: 1 }, data: { rrCursor: turned.rrCursor } });
      } else {
        await this.prisma.workspace.update({ where: { id: settings.id }, data: { rrCursor: turned.rrCursor } });
        if (settings.slug === "demo" && !productMode()) {
          await this.prisma.settings.update({ where: { id: 1 }, data: { rrCursor: turned.rrCursor } });
        }
      }
    }

    if (state.optedOut && turned.result.state.optedOut !== true) {
      const optedIn = await this.persistState(conversation.id, turned.result.state, {
        leadName: input.profileName ?? conversation.leadName,
      });
      if (!optedIn) return null;
    }

    const compliance = turned.result.events.includes("opt_out") || turned.result.events.includes("opt_in");
    const disclosure = turned.result.disclosure ?? null;
    let disclosureDelivered = false;
    let fallbackOutcome: "sent" | "draft" | "not_sent" = "sent";
    const answeredFromKnowledge = Boolean(knowledgeMeta) && turned.result.events.includes("faq");
    for (let i = 0; i < turned.result.lead.length; i += 1) {
      const outbound = turned.result.lead[i];
      if (await this.dropped(conversation.id)) return null;
      const polishedText = allowLlm ? (polished[i]?.text ?? outbound.text) : outbound.text;
      const text = i === 0 ? attachDisclosure(polishedText, disclosure) : polishedText;
      const listingRefs = listings.filter((listing) => listing.ref && text.includes(listing.ref)).map((listing) => listing.ref);
      const delivery = await this.deliver({
        conversationId: conversation.id,
        audience: "lead",
        phone: input.phone,
        outbound: { ...outbound, text },
        meta: {
          ...(i === 0 && answeredFromKnowledge ? knowledgeMeta : {}),
          ...(listingRefs.length ? { listingRefs } : {}),
        },
        channel: input.channel,
        shadow: compliance ? false : settings.shadowMode,
        compliance,
        workspaceId: settings.id,
        source: leadReplySource({
          llmDown,
          compliance,
          configured: this.llm.configured,
          circuitOpen: this.llm.circuitOpen,
        }),
        replyForWaMessageId: input.waMessageId,
        replySlot: i,
        disclosure: i === 0 ? disclosure : null,
      });
      if (delivery.status === "not_sent" || delivery.status === "failed" || delivery.status === "window_closed") {
        fallbackOutcome = "not_sent";
      } else if (delivery.status === "draft" && fallbackOutcome === "sent") {
        fallbackOutcome = "draft";
      }
      if (
        i === 0 &&
        disclosure &&
        (delivery.status === "sent" || delivery.status === "draft") &&
        (delivery.body ?? "").includes(disclosure)
      ) {
        disclosureDelivered = true;
      }
    }
    if (disclosureDelivered) turned.result.state.disclosedAt = new Date().toISOString();
    if (llmDown && turned.result.lead.length > 0) {
      await this.recordManagerAlert({
        conversationId: conversation.id,
        workspaceId: settings.id,
        leadPhone: input.phone,
        kind: "llm_fallback",
        language: turned.result.state.language === "ar" ? "ar" : "en",
        outcome: fallbackOutcome,
      });
    }

    if (await this.dropped(conversation.id)) return null;
    await this.recordTurnConsent({
      workspaceId: settings.id,
      conversationId: conversation.id,
      phone: input.phone,
      language: turned.result.state.language,
      events: turned.result.events,
    });
    const agent = turned.result.state.agentId
      ? agents.find((item) => item.id === turned.result.state.agentId)
      : undefined;
    for (const outbound of turned.result.agent) {
      if (!agent) continue;
      await this.deliver({
        conversationId: conversation.id,
        audience: "agent",
        phone: agent.phone,
        outbound,
        channel: input.channel,
        shadow: false,
        workspaceId: settings.id,
      });
    }

    for (const usage of usages) {
      await this.logCost(conversation.id, () =>
        this.prisma.costEvent.create({
          data: {
            conversationId: conversation.id,
            workspaceId: settings.id,
            kind: usage.lane === "transcribe" ? "transcribe" : "llm",
            model: usage.model,
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            audioSeconds: usage.audioSeconds,
            usd: usage.usd,
            detail: `${usage.outcome}:${usage.lane}`,
          },
        }),
      );
    }
    if (queryTokens > 0) {
      await this.logCost(conversation.id, () =>
        this.prisma.costEvent.create({
          data: {
            conversationId: conversation.id,
            workspaceId: settings.id,
            kind: "embedding",
            model: EMBEDDING_MODEL,
            inputTokens: queryTokens,
            usd: embeddingCostUsd(queryTokens),
            detail: "knowledge:query",
          },
        }),
      );
    }

    await this.maybeEscalate({
      settings,
      conversationId: conversation.id,
      phone: input.phone,
      channel: input.channel,
      text,
      state: turned.result.state,
    });
    const stampAt = new Date();
    const persisted = await this.persistState(conversation.id, turned.result.state, {
      handedOffAt:
        turned.result.state.handoffSent && !conversation.handedOffAt ? stampAt : conversation.handedOffAt,
      leadName: input.profileName ?? conversation.leadName,
      ...lifecycleStamps(conversation, turned.result.events, stampAt),
    });
    if (!persisted) return null;
    pending.job = {
      settings,
      conversationId: conversation.id,
      phone: input.phone,
      name: input.profileName ?? conversation.leadName,
      createdAt: conversation.createdAt,
      before: exportBefore,
      after: turned.result.state,
    };
    const afterState = turned.result.state;
    await this.recordCrmEvents({
      settings,
      events: crmEvents({
        created: createdThisTurn,
        before: crmBefore,
        after: {
          status: afterState.status,
          handedOff: crmBefore.handedOff || afterState.handoffSent === true || afterState.humanHeld === true,
          viewingBooked: afterState.viewing?.status === "confirmed" || afterState.status === "viewing_booked",
          name: input.profileName ?? conversation.leadName ?? null,
          agent: afterState.agentName ?? null,
          language: afterState.language ?? null,
        },
      }),
      data: {
        conversationId: conversation.id,
        phone: input.phone,
        name: input.profileName ?? conversation.leadName ?? null,
        channel: input.channel,
        source: conversation.source ?? null,
        status: afterState.status,
        language: afterState.language ?? null,
        agent: afterState.agentName ?? null,
        handedOff: crmBefore.handedOff || afterState.handoffSent === true || afterState.humanHeld === true,
        viewingBooked: afterState.viewing?.status === "confirmed" || afterState.status === "viewing_booked",
        viewingTime: afterState.viewing?.labelEn ?? afterState.viewing?.labelAr ?? null,
      },
    });
    return this.conversationOrNull(conversation.id, settings.id);
  }

  /**
   * The reply pipeline without a lead: no Conversation, no Message, nothing sent. The caller
   * carries `state` between turns. LLM and embedding spend is still costed, against no conversation.
   */
  async playgroundTurn(workspaceId: string | null | undefined, body: { text?: unknown; state?: unknown }) {
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) throw new BadRequestException({ code: "text_required", field: "text", message: "Type a message to try" });
    if (text.length > PLAYGROUND_MAX_TEXT) {
      throw new BadRequestException({ code: "text_too_long", field: "text", limit: PLAYGROUND_MAX_TEXT, message: `Keep it under ${PLAYGROUND_MAX_TEXT} characters` });
    }
    const settings = await this.getSettings(this.requiredWorkspace(workspaceId));
    const stocked = (await this.listListings(settings.legacy ? undefined : settings.id)) as Listing[];
    const listings = productMode() && !settings.legacy ? stocked.filter((listing) => permitValid(listing)) : stocked;
    const agents = (await this.listAgents(settings.legacy ? undefined : settings.id)) as RouteAgent[];
    const allowLlm = await this.llmAllowed(settings);
    const state = body.state && typeof body.state === "object" ? asState(body.state as Prisma.JsonValue) : emptyState();
    const usages: LlmUsage[] = [];
    const noteUsage = (usage: LlmUsage | null | undefined) => {
      if (usage) usages.push(usage);
    };
    const turnStarted = Date.now();
    const clip = (capMs: number) => clipGeminiTimeout(turnStarted, capMs);

    const found = await this.matchedFaq({ settings, text, listings, state, allowLlm, clip, conversationId: "playground", noteUsage });
    let faq = found.faq;
    const knowledgeMeta = found.meta;
    const queryTokens = found.queryTokens;
    if (!faq && settings.faqs?.length && allowLlm && this.llm.configured) {
      const classified = await this.llm.classifyFaq(text, settings.faqs.map((entry) => entry.label), clip(this.llm.extractTimeoutMs)).catch(() => null);
      noteUsage(classified?.usage);
      faq = settings.faqs.find((entry) => entry.label === classified?.label) ?? null;
    }
    const extracted =
      allowLlm && this.llm.configured
        ? await this.llm.extract(text, clip(this.llm.extractTimeoutMs)).catch(() => ({ patch: {} as Partial<Qualification>, usage: null as LlmUsage | null }))
        : { patch: {} as Partial<Qualification>, usage: null as LlmUsage | null };
    noteUsage(extracted.usage);
    const listingCounts: Record<string, number> = {};
    for (const listing of listings) listingCounts[listing.community] = (listingCounts[listing.community] ?? 0) + 1;
    const openLeads = await this.openLeadCounts(settings);
    const routeAgents = agents.map((agent) => routeAgent(agent, openLeads.get(agent.id) ?? 0));
    const playgroundPlatform = await readSettingMap(this.prisma);
    const turned = handleTurn({
      state: patchChangesReply(state.qualification, extracted.patch) ? { ...state, qualification: applyPatch(state.qualification, extracted.patch) } : state,
      input: { text },
      listings,
      agents: routeAgents,
      rrCursor: settings.rrCursor,
      brokerageName: settings.brokerageName,
      leadPhone: PLAYGROUND_PHONE,
      areas: settings.areas,
      slots: settings.slots,
      areaLabels: settings.areaLabels,
      listingCounts,
      now: new Date(),
      timeZone: settings.timezone,
      questionSteps: settings.questionSteps,
      faq,
      greetingEn: settings.greetingEn,
      greetingAr: settings.greetingAr,
      optOutEn: settings.optOutEn,
      optOutAr: settings.optOutAr,
      optOutKeywords: keywordList(playgroundPlatform["optout.keywords"]),
      agentHint: settings.agentHint,
      modelBudget: modelBudget(extracted.patch),
    });
    const lead = turned.result.lead;
    const polished = allowLlm
      ? await this.polishLead(lead, turned.result.state, listings, routeAgents, clip, settings).catch(() => lead.map((row) => ({ text: row.text, usage: null })))
      : lead.map((row) => ({ text: row.text, usage: null }));
    for (const row of polished) noteUsage(row.usage);
    const answeredFromKnowledge = Boolean(knowledgeMeta) && turned.result.events.includes("faq");
    const replies = lead.map((outbound, index) => {
      const body = polished[index]?.text ?? outbound.text;
      const listingRefs = listings.filter((listing) => listing.ref && body.includes(listing.ref)).map((listing) => listing.ref);
      return {
        text: body,
        ...(index === 0 && answeredFromKnowledge ? knowledgeMeta : {}),
        ...(listingRefs.length ? { listingRefs } : {}),
      };
    });

    for (const usage of usages) {
      await this.playgroundCost(() =>
        this.prisma.costEvent.create({
          data: {
            conversationId: null,
            workspaceId: settings.id,
            kind: "llm",
            model: usage.model,
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            usd: usage.usd,
            detail: `${usage.outcome}:${usage.lane}:playground`,
          },
        }),
      );
    }
    if (queryTokens > 0) {
      await this.playgroundCost(() =>
        this.prisma.costEvent.create({
          data: {
            conversationId: null,
            workspaceId: settings.id,
            kind: "embedding",
            model: EMBEDDING_MODEL,
            inputTokens: queryTokens,
            usd: embeddingCostUsd(queryTokens),
            detail: "knowledge:query:playground",
          },
        }),
      );
    }
    return {
      replies,
      handoff: turned.result.state.handoffSent === true && state.handoffSent !== true,
      events: turned.result.events,
      state: turned.result.state,
    };
  }

  /**
   * Product mode prefers retrieval. A retrieved FAQ chunk wins over a keyword, including a short
   * shared word such as "fee". Demo mode keeps the loose first-keyword match and does not retrieve.
   */
  private async matchedFaq(args: {
    settings: ResolvedWorkspace;
    text: string;
    listings: Listing[];
    state: DeskState;
    allowLlm: boolean;
    clip: (capMs: number) => number;
    conversationId: string;
    noteUsage: (usage: LlmUsage | null | undefined) => void;
  }): Promise<{ faq: FaqEntry | null; meta: Record<string, unknown> | null; queryTokens: number }> {
    if (productMode()) {
      const found = await this.knowledgeTurn(args);
      if (found?.faq) return found;
      const strict = matchFaq(args.text, args.settings.faqs, { strict: true });
      if (strict) return { faq: strict, meta: null, queryTokens: found?.queryTokens ?? 0 };
      return found ?? { faq: null, meta: null, queryTokens: 0 };
    }
    const loose = matchFaq(args.text, args.settings.faqs);
    if (loose) return { faq: loose, meta: null, queryTokens: 0 };
    const found = await this.knowledgeTurn(args);
    return found ?? { faq: null, meta: null, queryTokens: 0 };
  }

  /**
   * Retrieval for a question. A retrieved FAQ chunk answers with the brokerage's own FAQ text.
   * Other chunks go through the model, and the draft is checked against this turn's listings
   * and chunks before it can be used. Guardrail handoffs and named off-topic subjects never
   * reach retrieval. Demo mode returns null.
   */
  private async knowledgeTurn(args: {
    settings: ResolvedWorkspace;
    text: string;
    listings: Listing[];
    state: DeskState;
    allowLlm: boolean;
    clip: (capMs: number) => number;
    conversationId: string;
    noteUsage: (usage: LlmUsage | null | undefined) => void;
  }): Promise<{ faq: FaqEntry | null; meta: Record<string, unknown> | null; queryTokens: number } | null> {
    const search = this.knowledgeSearch;
    if (!search || !productMode() || args.settings.legacy || !asksQuestion(args.text)) return null;
    const guard = classifyGuardrail(args.text);
    if (guard !== "ok" && !(guard === "off_topic" && !isHardOffTopic(args.text))) return null;
    let found;
    try {
      const tool = await runKnowledgeTool(
        search,
        { workspaceId: args.settings.id, timeoutMs: args.clip(this.llm.extractTimeoutMs || KNOWLEDGE_QUERY_TIMEOUT_MS) },
        { query: args.text },
      );
      if (!tool.ok) return null;
      found = tool.result;
    } catch (error) {
      this.log.warn(`Knowledge search failed for conversation ${args.conversationId}: ${errorText(error)}`);
      return null;
    }
    const queryTokens = found.inputTokens;
    const none = { faq: null, meta: null, queryTokens };
    const hits = relevantHits(found.hits);
    if (hits.length === 0) return none;
    const language = resolveReplyLanguage({ established: args.state.language, detected: detectLanguage(args.text), text: args.text }) === "ar" ? "ar" : "en";

    const top = hits[0]!;
    if (top.kind === "faq") {
      const label = faqLabelOfChunk(top.text);
      const entry = args.settings.faqs?.find((item) => item.label.trim() === label);
      if (entry && faqAnswer(entry, language)) return { faq: entry, meta: { sources: knowledgeCitations([top]) }, queryTokens };
    }
    if (!args.allowLlm || !this.llm.configured) return none;

    const answered = await this.llm
      .answerFromKnowledge(args.text, hits, language, args.clip(this.llm.replyTimeoutMs))
      .catch(() => ({ text: null, usage: null }));
    args.noteUsage(answered.usage);
    if (!answered.text) return none;

    const today = new Date().toISOString().slice(0, 10);
    const listed = runLeadTool("search_listings", {}, {
      qualification: args.state.qualification,
      listings: args.listings,
      agents: [],
      rrCursor: 0,
      language,
      leadPhone: "",
      brokerageName: args.settings.brokerageName,
      today,
    });
    const shown = listed.ok ? (listed.data.listings as Array<{ ref: string; title: string; community: string; building?: string; priceAed: number }>) : [];
    const issues = [
      ...groundingIssues(answered.text, {
        listingAmounts: shown.map((row) => row.priceAed),
        groundedTexts: [...shown.map((row) => [row.ref, row.title, row.community, row.building ?? ""].join(" ")), ...hits.map((hit) => hit.text)],
        names: args.listings.flatMap((listing) => [listing.building, listing.community]).filter((name): name is string => Boolean(name?.trim())),
      }),
      ...doNotSayHits(answered.text, args.settings.doNotSay ?? []).map(() => "do_not_say"),
    ];
    const sources = knowledgeCitations(hits);
    if (issues.length > 0) {
      this.log.warn(`Knowledge draft blocked for conversation ${args.conversationId}: ${issues.map((issue) => issue.split(":")[0]).join(",")}`);
      return {
        faq: { label: "knowledge", answerEn: checkWithAgentReply("en"), answerAr: checkWithAgentReply("ar"), keywords: [] },
        meta: { sources, grounding: "blocked" },
        queryTokens,
      };
    }
    return { faq: { label: top.title, answerEn: answered.text, answerAr: answered.text, keywords: [] }, meta: { sources, grounding: "ok" }, queryTokens };
  }

  private polishLead(
    lead: Outbound[],
    state: DeskState,
    listings: Listing[],
    agents: RouteAgent[],
    clip: (capMs: number) => number,
    settings: Pick<ResolvedWorkspace, "brokerageName" | "tone" | "doNotSay">,
  ) {
    const amounts = allowedAmounts(listings, state.qualification);
    const gender = agentGender(agents.find((agent) => agent.id === state.agentId)?.gender);
    const names = [...new Set([settings.brokerageName, state.agentName, ...agents.map((agent) => agent.name)].filter((name): name is string => Boolean(name?.trim())))];
    const persona = { tone: settings.tone ?? null, doNotSay: settings.doNotSay ?? [] };
    return Promise.all(
      lead.map((outbound) =>
        this.llm.polish(outbound, state.language, amounts, clip(this.llm.replyTimeoutMs), gender, names, persona),
      ),
    );
  }

  private async deliver(input: {
    conversationId: string;
    audience: "lead" | "agent" | "manager";
    phone: string;
    outbound: Outbound;
    /** Citations, grounding, and listing refs for `Message.meta`. */
    meta?: Record<string, unknown>;
    channel: Channel;
    shadow: boolean;
    compliance?: boolean;
    workspaceId: string;
    source?: ReplySource;
    suppressAlert?: boolean;
    /** Inbound Meta id. A reply_started row is committed before send so a lock timeout cannot double-reply. */
    replyForWaMessageId?: string;
    replySlot?: number;
    /** Set only on the disclosure carrier, so a later rewrite can put the line back. */
    disclosure?: string | null;
    templateRole?: TemplateRole | null;
    /** Days 3 and 7, and a day-1 send after the window closed, always use the approved template. */
    forceTemplate?: boolean;
  }): Promise<{ sent: boolean; status: string; body: string; reason?: string }> {
    const draft = input.audience === "lead" && input.shadow && !input.compliance;
    let outbound = input.outbound;
    if (input.audience === "lead" && fabricatedLinkIssues(outbound.text).length > 0) {
      const fixed =
        "I can't send a link I don't have. I'll share the listing details here, and your agent can send anything else.";
      outbound = { text: input.disclosure ? attachDisclosure(fixed, input.disclosure) : fixed };
    }
    let waMessageId: string | null = null;
    let status = draft ? "draft" : "sent";
    let source: ReplySource = input.source ?? "ai";
    let reason: string | undefined;
    let sendFailed = false;
    let reservedId: string | null = null;
    const optedOut =
      input.audience === "lead" && !input.compliance && (await this.leadOptedOut(input.conversationId));
    if (optedOut) {
      status = "not_sent";
      reason = "opted_out";
      this.log.warn(`WhatsApp reply not sent for conversation ${input.conversationId}: opted_out`);
    } else if (!draft && input.channel === "whatsapp" && (await killOn(this.prisma as unknown as FlagStore, "kill.sends"))) {
      status = "not_sent";
      reason = "sends_paused";
      this.log.warn(`WhatsApp reply not sent for conversation ${input.conversationId}: sends_paused`);
    } else if (!draft && input.channel === "whatsapp") {
      // Leads hear back on the number they wrote to; agent and manager alerts use the primary.
      const line = input.audience === "lead" ? await this.conversationLine(input.conversationId) : null;
      const ctx = await this.onboarding.context(input.workspaceId, line);
      const lastInbound =
        input.audience === "lead"
          ? await this.lastLeadInbound(input.conversationId)
          : await this.lastInboundForPhone(input.phone, input.workspaceId);
      const windowOpen = serviceWindowIsOpen(lastInbound) && input.forceTemplate !== true;
      if (!ctx) {
        status = "not_sent";
        reason = "no_whatsapp_connection";
        this.log.warn(`WhatsApp reply not sent for conversation ${input.conversationId}: no_whatsapp_connection`);
      } else if (windowOpen) {
        const guard = await this.guardLeadSend(input, outbound, source);
        if (guard.skip) return { sent: guard.sent, status: guard.status, body: outbound.text };
        reservedId = guard.reservedId;
        try {
          waMessageId = await this.whatsapp.sendOutbound(ctx, input.phone, outbound);
        } catch (error) {
          reason = sendFailureReason(error);
          this.log.error(`Send failed for conversation ${input.conversationId}: ${reason}`);
          status = "not_sent";
          sendFailed = true;
          if (error instanceof WhatsappUnauthorizedError) await this.noteTokenInvalid(input.workspaceId, ctx.phoneNumberId);
        }
      } else {
        const detected = input.templateRole ?? roleForClosedWindow(input.audience, outbound.text);
        const role = !input.templateRole && !productMode() && detected === "follow_up" ? null : detected;
        const language = await this.conversationLanguage(input.conversationId);
        if (role === "viewing_reminder" && !(await this.confirmedViewingTime(input.conversationId, language))) {
          return { sent: false, status: "skipped", body: "" };
        }
        const prepared = role
          ? await this.prepareClosedTemplate({
              workspaceId: input.workspaceId,
              conversationId: input.conversationId,
              language,
              role,
              fallbackText: outbound.text,
            })
          : null;
        if (prepared) {
          source = "template";
          outbound = { text: prepared.text };
          const guard = await this.guardLeadSend(input, outbound, source);
          if (guard.skip) return { sent: guard.sent, status: guard.status, body: outbound.text };
          reservedId = guard.reservedId;
          try {
            waMessageId = await this.whatsapp.sendTemplate(
              ctx,
              input.phone,
              prepared.name,
              language,
              prepared.params,
            );
          } catch (error) {
            reason = sendFailureReason(error);
            this.log.error(`Send failed for conversation ${input.conversationId}: ${reason}`);
            status = "not_sent";
            sendFailed = true;
            if (error instanceof WhatsappUnauthorizedError) await this.noteTokenInvalid(input.workspaceId, ctx.phoneNumberId);
          }
        } else if (role) {
          status = "not_sent";
          reason = "window_closed_no_template";
          this.log.warn(`WhatsApp reply not sent for conversation ${input.conversationId}: window_closed_no_template`);
          if (!input.suppressAlert) {
            await this.alertWindowClosed({
              conversationId: input.conversationId,
              workspaceId: input.workspaceId,
              leadPhone: input.phone,
            });
          }
        } else {
          status = "window_closed";
          reason = "window_closed";
          this.log.warn(`WhatsApp reply not sent for conversation ${input.conversationId}: window_closed`);
          if (!input.suppressAlert && input.audience === "lead") {
            await this.alertWindowClosed({
              conversationId: input.conversationId,
              workspaceId: input.workspaceId,
              leadPhone: input.phone,
            });
          }
        }
      }
    } else if (!draft) {
      await this.logWhatsApp(input.conversationId, input.phone, input.workspaceId);
    }
    const draftText = draft ? outbound.text : undefined;
    const replyMark = input.replyForWaMessageId
      ? { replyFor: input.replyForWaMessageId, replySlot: input.replySlot ?? 0 }
      : {};
    const meta = replyMeta(source, { ...(input.meta ?? {}), ...replyMark, ...(reason ? { reason } : {}) }, draftText);
    const sent = status === "sent";
    const interactive = outbound.interactive ? (outbound.interactive as unknown as Prisma.InputJsonValue) : undefined;
    const kind = outbound.interactive?.kind ?? "text";
    const saved = await this.writeRow(input.conversationId, () =>
      reservedId
        ? this.prisma.message.update({
            where: { id: reservedId },
            data: {
              body: outbound.text,
              interactive,
              kind,
              status,
              ...(waMessageId ? { waMessageId } : {}),
              meta,
            },
          })
        : this.prisma.message.create({
            data: {
              conversationId: input.conversationId,
              audience: input.audience,
              phone: input.phone,
              direction: "out",
              body: outbound.text,
              interactive,
              kind,
              status,
              waMessageId,
              meta,
            },
          }),
    );
    if (!saved) return { sent, status, body: outbound.text };
    if (sendFailed && !input.suppressAlert && input.audience !== "manager") {
      await this.recordManagerAlert({
        conversationId: input.conversationId,
        workspaceId: input.workspaceId,
        leadPhone: input.phone,
        kind: "send_failed",
        reason,
      });
    }
    if (!draft && status === "sent" && input.audience === "lead") {
      const conversation = await this.prisma.conversation.findUnique({ where: { id: input.conversationId } });
      if (conversation && !conversation.firstReplyAt) {
        await this.writeRow(input.conversationId, () =>
          this.prisma.conversation.update({
            where: { id: input.conversationId },
            data: { firstReplyAt: new Date() },
          }),
        );
      }
    }
    return { sent, status, body: outbound.text, ...(reason ? { reason } : {}) };
  }

  /** First approved template for this role, filled with the lead's real details. Does not call Meta. */
  private async prepareClosedTemplate(input: {
    workspaceId: string;
    conversationId: string;
    language: "en" | "ar";
    role: TemplateRole;
    fallbackText: string;
  }): Promise<{ name: string; params: string[]; text: string } | null> {
    let chosen: string | null = null;
    for (const name of closedWindowTemplates(input.role)) {
      try {
        if (await this.onboarding.approvedTemplate(input.workspaceId, name, input.language)) {
          chosen = name;
          break;
        }
      } catch {
        continue;
      }
    }
    if (!chosen) return null;
    const params = templateParams(chosen, await this.templateDetails(input.conversationId, input.language));
    const body = templateBody(chosen, input.language);
    const text = body ? (params.length > 0 ? fillTemplate(body, params) : body) : input.fallbackText;
    return { name: chosen, params, text };
  }

  /** Open-window copy of viewing_reminder_v2, filled with the listing, Dubai time, and agent. */
  private async viewingReminderText(conversationId: string, language: "en" | "ar"): Promise<string> {
    const body = templateBody("viewing_reminder_v2", language);
    const params = templateParams("viewing_reminder_v2", await this.templateDetails(conversationId, language));
    if (!body) return language === "ar" ? "تذكير بالمعاينة" : "viewing reminder";
    return fillTemplate(body, params);
  }

  private async templateDetails(conversationId: string, language: "en" | "ar"): Promise<TemplateDetails> {
    const missing = language === "ar" ? "لم يُذكر" : "Not shared yet";
    const row = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { assignedAgent: true },
    });
    const state = asState(row?.state);
    const savedLabel = row?.listingLabel?.trim();
    let listing = savedLabel || missing;
    const ref = savedLabel ? null : state.offeredListingRefs?.[0];
    if (ref) {
      try {
        const listings = (await this.listListings((row as { workspaceId?: string } | null)?.workspaceId)) as Listing[];
        const match = listings.find((item) => item.ref === ref);
        if (match) listing = `${match.bedrooms} bed in ${match.building || match.community}`;
      } catch {
        listing = missing;
      }
    }
    const budgetRaw = formatBudgetRange(state.qualification.budgetMinAed, state.qualification.budgetMaxAed).replace(
      /\u00a0/g,
      " ",
    );
    return {
      leadName: row?.leadName?.trim() || row?.leadPhone || missing,
      area: state.qualification.area || missing,
      budget: !budgetRaw || budgetRaw === "—" ? missing : budgetRaw,
      listing,
      agentName: row?.assignedAgent?.name || state.agentName || (language === "ar" ? "الوكيل" : "your agent"),
      leadLink: `${appOrigin()}/leads/${conversationId}`,
      when: formatConfirmedViewingTime(state.viewing, language) ?? "",
      portal: portalDisplayName(row?.source),
      language,
    };
  }

  private async confirmedViewingTime(conversationId: string, language: "en" | "ar"): Promise<string | null> {
    const row = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    return formatConfirmedViewingTime(asState(row?.state).viewing, language);
  }

  /**
   * Commit reply_started before the WhatsApp call. A later attempt sees that row and does not send again.
   * not_sent is reused so a failed send can try once more. reply_started means a send may already be in flight.
   */
  private async guardLeadSend(
    input: { conversationId: string; phone: string; audience: string; replyForWaMessageId?: string; replySlot?: number },
    outbound: Outbound,
    source: ReplySource,
  ): Promise<{ skip: true; sent: boolean; status: string } | { skip: false; reservedId: string | null }> {
    if (input.audience !== "lead" || !input.replyForWaMessageId) return { skip: false, reservedId: null };
    const slot = input.replySlot ?? 0;
    const key = `reply:${input.replyForWaMessageId}:${slot}`;
    const prior = await this.findLeadReply(input.conversationId, input.replyForWaMessageId, slot, key);
    if (prior && leadReplyReserved(prior.status)) return skippedReply(prior.status);
    if (prior) return { skip: false, reservedId: prior.id };
    try {
      const created = await this.prisma.message.create({
        data: {
          conversationId: input.conversationId,
          audience: "lead",
          phone: input.phone,
          direction: "out",
          body: outbound.text,
          interactive: outbound.interactive ? (outbound.interactive as unknown as Prisma.InputJsonValue) : undefined,
          kind: outbound.interactive?.kind ?? "text",
          status: "reply_started",
          waMessageId: key,
          meta: replyMeta(source, { replyFor: input.replyForWaMessageId, replySlot: slot }),
        },
      });
      return { skip: false, reservedId: created.id };
    } catch (error) {
      if (!isWaMessageUnique(error)) throw error;
      const raced = await this.findLeadReply(input.conversationId, input.replyForWaMessageId, slot, key);
      if (!raced) return { skip: true, sent: false, status: "reply_started" };
      if (leadReplyReserved(raced.status)) return skippedReply(raced.status);
      return { skip: false, reservedId: raced.id };
    }
  }

  private async findLeadReply(
    conversationId: string,
    inboundId: string,
    slot: number,
    key: string,
  ): Promise<{ id: string; status: string } | null> {
    const byKey = await this.prisma.message.findUnique({ where: { waMessageId: key } });
    if (byKey?.id && byKey.status) return { id: String(byKey.id), status: String(byKey.status) };
    if (typeof this.prisma.message.findMany !== "function") return null;
    const rows = await this.prisma.message.findMany({
      where: { conversationId, audience: "lead", direction: "out" },
    });
    const match = rows.find((row) => {
      const meta = asMeta(row.meta);
      return meta.replyFor === inboundId && meta.replySlot === slot;
    });
    if (!match?.id || !match.status) return null;
    return { id: String(match.id), status: String(match.status) };
  }

  private async conversationLine(conversationId: string): Promise<string | null> {
    const row = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    return row?.phoneNumberId ?? null;
  }

  private async conversationLanguage(conversationId: string): Promise<"en" | "ar"> {
    const row = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    return row?.language === "ar" ? "ar" : "en";
  }

  private async lastInboundForPhone(phone: string, workspaceId?: string): Promise<Date | null> {
    if (typeof this.prisma.message.findFirst !== "function") return null;
    const message = await this.prisma.message.findFirst({
      where: {
        phone,
        direction: "in",
        ...(workspaceId ? { conversation: { workspaceId } } : {}),
      },
      orderBy: { createdAt: "desc" },
    });
    return message?.createdAt ?? null;
  }

  /** Inserts one ledger row. Consent rows are never updated or deleted here. */
  private async recordConsent(input: {
    workspaceId: string;
    conversationId: string;
    phone: string;
    purpose: "service" | "marketing";
    action: "granted" | "withdrawn";
    source: string;
    language: string | null;
  }) {
    if (!productMode()) return;
    if (typeof this.prisma.consentEvent?.create !== "function") return;
    await this.prisma.consentEvent.create({
      data: {
        workspaceId: input.workspaceId,
        conversationId: input.conversationId,
        phone: input.phone,
        purpose: input.purpose,
        action: input.action,
        source: input.source,
        language: input.language,
      },
    });
  }

  private async recordTurnConsent(input: {
    workspaceId: string;
    conversationId: string;
    phone: string;
    language: string;
    events: string[];
  }) {
    if (input.events.includes("opt_out")) {
      await this.recordConsent({
        ...input,
        purpose: "service",
        action: "withdrawn",
        source: input.events.includes("opt_out_button") ? "button" : "keyword",
      });
    }
    if (input.events.includes("opt_in")) {
      await this.recordConsent({
        ...input,
        purpose: "service",
        action: "granted",
        source: input.events.includes("opt_in_button") ? "button" : "keyword",
      });
    }
    if (input.events.includes("marketing_consent")) {
      await this.recordConsent({
        ...input,
        purpose: "marketing",
        action: "granted",
        source: "explicit",
      });
    }
  }

  private async leadOptedOut(conversationId: string): Promise<boolean> {
    const conversation = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    return asState(conversation?.state).optedOut === true;
  }

  private async lastLeadInbound(conversationId: string): Promise<Date | null> {
    const row = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (row?.lastInboundAt) return new Date(row.lastInboundAt);
    if (typeof this.prisma.message.findFirst !== "function") return null;
    const message = await this.prisma.message.findFirst({
      where: { conversationId, audience: "lead", direction: "in", kind: { not: "email" } },
      orderBy: { createdAt: "desc" },
    });
    return message?.createdAt ? new Date(message.createdAt) : null;
  }

  async ingestEcho(event: EchoEvent, workspaceId?: string | null) {
    const settings = await this.getSettings(workspaceId);
    const phone = normalizePhone(event.to);
    if (await this.seen(event.waMessageId)) return;
    const at = echoTimestamp(event.timestamp);
    let createdEcho = false;
    let conversation = await this.findByPhone(settings, phone);
    if (!conversation) {
      createdEcho = true;
      conversation = await this.prisma.conversation.create({
        data: {
          workspaceId: settings.id,
          leadPhone: phone,
          channel: "whatsapp",
          state: emptyState() as unknown as Prisma.InputJsonValue,
          status: "new",
        },
      });
    }
    if (createdEcho) {
      await this.recordCrmEvents({
        settings,
        events: ["lead.created"],
        data: {
          conversationId: conversation.id,
          phone,
          name: conversation.leadName ?? null,
          channel: "whatsapp",
          source: null,
          status: conversation.status,
          language: null,
          agent: null,
          handedOff: false,
          viewingBooked: false,
          viewingTime: null,
        },
      });
    }
    await this.prisma.message.create({
      data: {
        conversationId: conversation.id,
        audience: "lead",
        phone,
        direction: "out",
        body: event.text || "Message from the WhatsApp Business app",
        kind: "text",
        status: "sent",
        waMessageId: event.waMessageId,
        meta: replyMeta("human", { echo: true }),
        createdAt: at,
      },
    });
    const clocks = applyAgentEcho(
      { firstReplyAt: conversation.firstReplyAt, agentAckAt: conversation.agentAckAt },
      at,
    );
    const state = asState(conversation.state);
    if (clocks.countedSlaPickup) state.agentAcknowledged = true;
    await this.persistState(conversation.id, state, {
      agentAckAt: clocks.agentAckAt,
    });
    if (clocks.countedFirstReply) {
      await this.prisma.conversation.update({
        where: { id: conversation.id },
        data: { firstReplyAt: clocks.firstReplyAt },
      });
    }
  }

  async ingestHistory(event: HistoryEvent, workspaceId?: string | null) {
    const settings = await this.getSettings(workspaceId);
    if (event.error) await this.onboarding.noteHistory(event.error, settings.legacy ? undefined : settings.id);
    for (const message of event.messages) {
      if (await this.seen(message.waMessageId)) continue;
      const phone = normalizePhone(message.customerPhone);
      let createdHistory = false;
      let conversation = await this.findByPhone(settings, phone);
      if (!conversation) {
        createdHistory = true;
        conversation = await this.prisma.conversation.create({
          data: {
            workspaceId: settings.id,
            leadPhone: phone,
            channel: "whatsapp",
            state: emptyState() as unknown as Prisma.InputJsonValue,
            status: "new",
          },
        });
      }
      if (createdHistory) {
        await this.recordCrmEvents({
          settings,
          events: ["lead.created"],
          data: {
            conversationId: conversation.id,
            phone,
            name: null,
            channel: "whatsapp",
            source: null,
            status: "new",
            language: null,
            agent: null,
            handedOff: false,
            viewingBooked: false,
            viewingTime: null,
          },
        });
      }
      const fromBusiness = normalizePhone(message.from) !== phone;
      await this.prisma.message.create({
        data: {
          conversationId: conversation.id,
          audience: "lead",
          phone,
          direction: fromBusiness ? "out" : "in",
          body: message.text || "Earlier WhatsApp message",
          kind: "text",
          status: "sent",
          waMessageId: message.waMessageId,
          meta: { history: true } as Prisma.InputJsonValue,
          createdAt: echoTimestamp(message.timestamp),
        },
      });
    }
  }

  async ingestStateSync(event: StateSyncEvent, workspaceId?: string | null) {
    const settings = await this.getSettings(workspaceId);
    await this.onboarding.noteAppState(
      { contacts: event.contacts, at: new Date().toISOString() },
      settings.legacy ? undefined : settings.id,
    );
    for (const contact of event.contacts) {
      if (contact.action === "remove") continue;
      const phone = normalizePhone(contact.phone);
      await this.prisma.conversation.updateMany({
        where: settings.legacy ? { leadPhone: phone, leadName: null } : { workspaceId: settings.id, leadPhone: phone, leadName: null },
        data: { leadName: contact.name },
      });
    }
  }

  private async openLeadCounts(settings: ResolvedWorkspace): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    const open = ["new", "qualifying", "qualified", "handed_off"];
    if (typeof this.prisma.conversation.groupBy === "function") {
      const rows = await this.prisma.conversation.groupBy({
        by: ["assignedAgentId"],
        where: {
          ...(settings.legacy ? {} : { workspaceId: settings.id }),
          status: { in: open },
          systemThread: false,
          assignedAgentId: { not: null },
        },
        _count: { _all: true },
      });
      for (const row of rows) {
        if (!row.assignedAgentId) continue;
        const count = typeof row._count === "number" ? row._count : (row._count?._all ?? 0);
        counts.set(row.assignedAgentId, count);
      }
      return counts;
    }
    if (typeof this.prisma.conversation.findMany !== "function") return counts;
    const rows = await this.prisma.conversation.findMany({
      where: settings.legacy ? undefined : { workspaceId: settings.id },
    });
    for (const row of rows) {
      if (row.systemThread === true || !row.assignedAgentId || !open.includes(row.status)) continue;
      counts.set(row.assignedAgentId, (counts.get(row.assignedAgentId) ?? 0) + 1);
    }
    return counts;
  }

  /** Token and cap notices. A real lead on the manager's number is left alone. */
  private async managerThread(settings: ResolvedWorkspace, phone: string): Promise<string> {
    const leadPhone = `system:${normalizePhone(phone)}`;
    const existing = await this.findByPhone(settings, leadPhone);
    if (existing) return existing.id;
    const created = await this.prisma.conversation.create({
      data: {
        workspaceId: settings.id,
        leadPhone,
        channel: "whatsapp",
        state: emptyState() as unknown as Prisma.InputJsonValue,
        status: "new",
        systemThread: true,
      },
    });
    return created.id;
  }

  private async findByPhone(settings: ResolvedWorkspace, phone: string) {
    if (settings.legacy) {
      return this.prisma.conversation.findUnique({ where: { leadPhone: phone } as Prisma.ConversationWhereUniqueInput });
    }
    return this.prisma.conversation.findUnique({
      where: { workspaceId_leadPhone: { workspaceId: settings.id, leadPhone: phone } },
    });
  }

  private async llmAllowed(settings: ResolvedWorkspace): Promise<boolean> {
    if (settings.legacy || settings.llmMonthlyCapUsd == null) return true;
    const start = new Date();
    start.setUTCDate(1);
    start.setUTCHours(0, 0, 0, 0);
    const spent = await this.prisma.costEvent.aggregate({
      where: { workspaceId: settings.id, kind: { in: ["llm", "transcribe"] }, createdAt: { gte: start } },
      _sum: { usd: true },
    });
    if ((spent._sum.usd ?? 0) < settings.llmMonthlyCapUsd) return true;
    await this.notifyLlmCap(settings);
    return false;
  }

  private async notifyLlmCap(settings: ResolvedWorkspace) {
    const row = await this.prisma.workspace.findUnique({ where: { id: settings.id } });
    const notified = row?.llmCapNotifiedAt;
    if (notified && Date.now() - notified.getTime() < 24 * 60 * 60 * 1000) return;
    const phone = settings.managerPhone.trim();
    if (!phone) return;
    const id = await this.managerThread(settings, phone);
    await this.deliver({
      conversationId: id,
      audience: "manager",
      phone,
      outbound: {
        text: `${settings.brokerageName} has reached its monthly assistant cap. Replies are using the fixed templates until next month.`,
      },
      channel: "whatsapp",
      shadow: false,
      workspaceId: settings.id,
    });
    await this.prisma.workspace.update({ where: { id: settings.id }, data: { llmCapNotifiedAt: new Date() } });
  }

  async workspaceForWebhook(phoneNumberId: string, slug?: string, wabaId?: string): Promise<string | null> {
    return withSystemScope(async () => await this.routeWebhook(phoneNumberId, slug, wabaId));
  }

  private async routeWebhook(phoneNumberId: string, slug?: string, wabaId?: string): Promise<string | null> {
    const phone = phoneNumberId.trim();
    const waba = wabaId?.trim() ?? "";
    if (!phone && !waba) {
      this.log.debug("Dropping webhook with no phone number id");
      return null;
    }
    const connections = this.prisma.whatsAppConnection;
    const byPhone = phone && connections?.findUnique ? await connections.findUnique({ where: { phoneNumberId: phone } }) : null;
    const wabaRows = waba && connections?.findMany ? await connections.findMany({ where: { wabaId: waba } }) : [];
    const wabaWorkspaces = new Set(wabaRows.map((row) => row.workspaceId).filter(Boolean));
    if (wabaWorkspaces.size > 1) {
      this.log.warn(`Dropping webhook because WABA ${waba} is stored on more than one workspace`);
      return null;
    }
    // A WABA-only event (no phone id) is ambiguous once a WABA carries two numbers.
    if (!phone && wabaRows.length > 1) {
      this.log.warn(`Dropping a WABA-only webhook for ${waba}: ${wabaRows.length} numbers share it`);
      return null;
    }
    const byWaba = wabaRows[0] ?? null;
    if (byPhone?.workspaceId && byWaba?.workspaceId && byPhone.workspaceId !== byWaba.workspaceId) {
      this.log.debug("Dropping webhook because the phone id and WABA belong to different workspaces");
      return null;
    }
    if (phone && !byPhone?.workspaceId) {
      const envId = loadConfig().whatsappPhoneNumberId;
      const envDemo = !productMode() && envId && phone === envId && (!slug || slug === "demo");
      if (envDemo && (!byWaba?.workspaceId || byWaba.workspaceId === DEMO_WORKSPACE_ID)) return DEMO_WORKSPACE_ID;
      this.log.debug("Dropping webhook for an unknown phone number id");
      return null;
    }
    const workspaceId = byPhone?.workspaceId || byWaba?.workspaceId || "";
    if (!workspaceId) {
      this.log.debug(waba ? "Dropping webhook for an unknown WABA" : "Dropping webhook for an unknown phone number id");
      return null;
    }
    if (slug) {
      const workspace = hasWorkspaceModel(this.prisma)
        ? await this.prisma.workspace.findUnique({ where: { slug } })
        : null;
      if (!workspace || workspace.id !== workspaceId) {
        this.log.debug("Dropping webhook because the phone id does not belong to that workspace");
        return null;
      }
    }
    return workspaceId;
  }

  async listWorkspaces() {
    if (!hasWorkspaceModel(this.prisma)) return [];
    return withSystemScope(async () => await this.listWorkspacesUnscoped());
  }

  private async listWorkspacesUnscoped() {
    const rows = await this.prisma.workspace.findMany({ orderBy: { createdAt: "asc" }, include: { whatsapp: true } });
    return rows.map((row) => {
      const numbers = Array.isArray(row.whatsapp) ? row.whatsapp : row.whatsapp ? [row.whatsapp] : [];
      const primary = primaryConnection(numbers);
      return {
        id: row.id,
        slug: row.slug,
        name: row.name,
        brandName: row.brandName,
        connected: Boolean(primary),
        numbers: numbers.length,
        tokenStatus: tokenHealth({
          connected: Boolean(primary),
          expiresAt: primary?.tokenExpiresAt ?? null,
          isValid: primary?.tokenInvalid ? false : primary?.tokenIsValid,
          checkedAt: primary?.tokenCheckedAt ?? null,
        }),
        simulatorEnabled: row.simulatorEnabled,
        plan: row.plan ?? null,
        billingStatus: row.billingStatus ?? null,
        paidUntil: row.paidUntil ? row.paidUntil.toISOString() : null,
        shadowForced: row.shadowForced === true,
        founding: row.founding === true,
        deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
      };
    });
  }

  /**
   * `owner` makes the creator's membership and the legal stamps part of the same insert,
   * so a self-serve workspace never exists without its owner.
   */
  async createWorkspace(
    input: { name: string; slug: string; brandName: string; locale?: string },
    owner?: { userId: string; termsVersion: string; dpaVersion: string; acceptedAt: Date },
  ) {
    const name = input.name.trim();
    const brandName = input.brandName.trim() || name;
    const slug = normalizeSlug(input.slug);
    if (!name || !slug) throw new ForbiddenException("A workspace needs a name and a slug");
    if (!hasWorkspaceModel(this.prisma)) throw new ForbiddenException("Workspaces are not available");
    const defaults = workspaceInsertDefaults(await readSettingMap(this.prisma));
    const data = {
      slug,
      name,
      brandName,
      languages: defaults.languages,
      timezone: "Asia/Dubai",
      businessHours: defaults.businessHours,
      slotRules: { slotMinutes: 60, minNoticeMinutes: 60, maxDaysAhead: 14, maxOffered: 3, fixedDemoSlots: false },
      managerName: "",
      managerPhone: "",
      areas: [] as unknown[],
      shadowMode: true,
      fixedDemoSlots: false,
      simulatorEnabled: false,
      ...newWorkspaceLeakInputs(),
      agentHint: true,
      complaintKeywords: DEFAULT_COMPLAINT_KEYWORDS,
      ...(defaults.slaMinutes != null ? { slaMinutes: defaults.slaMinutes } : {}),
      ...(owner
        ? {
            termsAcceptedAt: owner.acceptedAt,
            termsVersion: owner.termsVersion,
            dpaAcceptedAt: owner.acceptedAt,
            dpaVersion: owner.dpaVersion,
            mailLocale: mailLocale(input.locale),
            memberships: { create: { userId: owner.userId, role: "owner" } },
            onboarding: { create: { currentStep: "profile" } },
          }
        : {}),
    };
    const payload = (productMode() ? withoutDemoLeakNumbers(data) : data) as Prisma.WorkspaceUncheckedCreateInput;
    try {
      return await withSystemScope(async () => await this.prisma.workspace.create({ data: payload }));
    } catch (error) {
      if (isUniqueViolation(error, "slug")) throw new ConflictException("That slug is already taken");
      throw error;
    }
  }

  async createOwner(input: { email: string; password: string; workspaceId: string }) {
    if (!this.prisma.user?.create) throw new ForbiddenException("Users are not available");
    const email = input.email.trim().toLowerCase();
    const password = input.password;
    if (!email.includes("@") || password.length < 8) {
      throw new BadRequestException("Email and a password of at least 8 characters are required");
    }
    const workspace = await withSystemScope(async () => await this.getSettings(input.workspaceId));
    const existing = await withSystemScope(async () => await this.prisma.user.findUnique({ where: { email } }));
    if (existing) throw new BadRequestException("That email already has a login");
    const passwordHash = await hash(password, 10);
    const user = await withWorkspace(workspace.id, async () => await this.prisma.user.create({
        data: {
          email,
          passwordHash,
          role: "owner",
          superadmin: false,
          workspaceId: workspace.id,
          emailVerifiedAt: new Date(),
          lastWorkspaceId: workspace.id,
          memberships: { create: { workspaceId: workspace.id, role: "owner" } },
        },
      }),
    );
    return { email: user.email, role: user.role, workspaceId: user.workspaceId, superadmin: false };
  }

  async loginUser(email: string, password: string) {
    if (!this.prisma.user?.findUnique) return null;
    return withSystemScope(async () => await this.loginUserUnscoped(email, password));
  }

  private async loginUserUnscoped(email: string, password: string) {
    const user = (await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      include: { memberships: { select: MEMBERSHIP_SELECT, orderBy: { createdAt: "asc" } } },
    })) as (User & { memberships?: MembershipRow[] }) | null;
    let ok = false;
    try {
      ok = await compare(password, user?.passwordHash || DUMMY_PASSWORD_HASH);
    } catch {
      ok = false;
    }
    if (!user || !ok || user.disabledAt) {
      await this.recordLogin(email, user?.id ?? null, false);
      return null;
    }
    await this.recordLogin(email, user.id, true);
    // Null means a signup that never clicked its link. Legacy rows without the column pass.
    const emailVerified = user.superadmin || user.emailVerifiedAt !== null;
    const member = defaultMembership(user);
    if (user.superadmin) {
      return {
        workspaceId: user.workspaceId ?? "",
        role: user.role,
        email: user.email,
        superadmin: true,
        sessionVersion: user.sessionVersion ?? 0,
        membershipId: null,
        emailVerified,
      };
    }
    return {
      workspaceId: member?.workspaceId ?? user.workspaceId ?? "",
      role: member?.role ?? user.role,
      email: user.email,
      superadmin: false,
      sessionVersion: user.sessionVersion ?? 0,
      membershipId: member?.id ?? null,
      emailVerified,
    };
  }

  private async recordLogin(email: string, userId: string | null, success: boolean) {
    try {
      await this.prisma.loginEvent.create({ data: loginEventRow({ email, userId, success }) });
    } catch {
      // A missed login row must not change the sign-in response.
    }
  }

  private async ensureSuperadmin() {
    const config = loadConfig();
    if (!config.superadminEmail || !config.superadminPassword || !this.prisma.user?.findUnique) return;
    await withSystemScope(async () => await this.ensureSuperadminUnscoped());
  }

  private async ensureSuperadminUnscoped() {
    const config = loadConfig();
    const email = config.superadminEmail.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      if (existing.superadmin && existing.role === "owner") return;
      if (typeof this.prisma.user.update === "function") {
        await this.prisma.user.update({ where: { email }, data: { superadmin: true, role: "owner" } });
      }
      return;
    }
    if (typeof this.prisma.user.create !== "function") return;
    const passwordHash = await hash(config.superadminPassword, 10);
    await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        role: "owner",
        superadmin: true,
        sessionVersion: 0,
        emailVerifiedAt: new Date(),
        workspaceId: productMode() ? null : DEMO_WORKSPACE_ID,
      },
    });
  }

  /** Product requests with no workspace must not fall through to the demo id. */
  private requestWorkspace(workspaceId?: string | null): string {
    if (!productMode()) return workspaceId || DEMO_WORKSPACE_ID;
    return this.requiredWorkspace(workspaceId);
  }

  /** Writes must not land on the demo workspace just because the caller omitted an id. */
  private workspaceForWrite(workspaceId?: string | null): string {
    const key = typeof workspaceId === "string" ? workspaceId.trim() : "";
    if (key) return key;
    if (productMode()) throw new UnauthorizedException("Workspace required");
    return DEMO_WORKSPACE_ID;
  }

  private requiredWorkspace(workspaceId?: string | null): string {
    const key = workspaceId?.trim() ?? "";
    if (!key) throw new UnauthorizedException("Workspace required");
    return key;
  }

  private async productSettings(workspaceId?: string | null): Promise<ResolvedWorkspace> {
    const key = this.requiredWorkspace(workspaceId);
    if (!hasWorkspaceModel(this.prisma)) throw new UnauthorizedException("Workspace required");
    const row =
      (await this.prisma.workspace.findUnique({ where: { id: key } })) ??
      (await this.prisma.workspace.findUnique({ where: { slug: key } }));
    if (!row) throw new NotFoundException("Workspace not found");
    return fromWorkspace(row);
  }

  /** True when this Meta id is already stored on Message.waMessageId. */
  async inboundAlreadyStored(waMessageId: string): Promise<boolean> {
    return this.seen(waMessageId);
  }

  /**
   * The inbound row is already stored and this attempt will not reply again.
   * A crash between that insert and the outbound reply used to end here with no notice.
   */
  async alertUnrepliedInbound(waMessageId: string): Promise<void> {
    if (!waMessageId || typeof this.prisma.message?.findUnique !== "function") return;
    const inbound = await this.prisma.message.findUnique({ where: { waMessageId } });
    if (!inbound || inbound.direction !== "in" || (inbound.audience && inbound.audience !== "lead")) return;
    const conversation = await this.prisma.conversation.findUnique({ where: { id: inbound.conversationId } });
    if (!conversation || conversationLeftToHuman(conversation)) return;
    const inboundAt = inbound.createdAt ? new Date(inbound.createdAt).getTime() : 0;
    const outbound = typeof this.prisma.message.findMany === "function"
      ? await this.prisma.message.findMany({
          where: {
            conversationId: inbound.conversationId,
            direction: "out",
            ...(inbound.createdAt ? { createdAt: { gt: inbound.createdAt } } : {}),
          },
        })
      : [];
    const replied = outbound.some((row) => {
      if (row.direction !== "out" || row.audience !== "lead") return false;
      if (row.status !== "sent" && row.status !== "delivered" && row.status !== "read") return false;
      if (internalMeta(row.meta)) return false;
      const at = row.createdAt ? new Date(row.createdAt).getTime() : 0;
      return at > inboundAt;
    });
    if (replied) return;
    const already = outbound.some(
      (row) => row.audience === "manager" && row.status === "internal" && metaReason(row.meta) === "unreplied_inbound",
    );
    if (already) return;
    const replyInFlight = outbound.some((row) => {
      if (row.direction !== "out") return false;
      if (row.audience && row.audience !== "lead") return false;
      return row.status === "reply_started";
    });
    await this.recordManagerAlert({
      conversationId: conversation.id,
      workspaceId: (conversation as { workspaceId?: string }).workspaceId ?? "",
      leadPhone: conversation.leadPhone,
      kind: "unreplied_inbound",
      replyInFlight,
    });
  }

  private async seen(waMessageId: string): Promise<boolean> {
    if (!waMessageId) return false;
    const existing = await this.prisma.message.findUnique({ where: { waMessageId } });
    return Boolean(existing);
  }

  private async logWhatsApp(conversationId: string, phone: string, workspaceId?: string) {
    await this.logCost(conversationId, () =>
      this.prisma.costEvent.create({
        data: {
          conversationId,
          workspaceId: this.workspaceForWrite(workspaceId),
          kind: "whatsapp",
          category: "service",
          estimated: true,
          usd: whatsAppServiceUsd(phone),
          detail: `service message to ${phone}`,
        },
      }),
    );
  }

  /** Cost rows are advisory. A foreign-key miss or any other write error must not fail the reply. */
  private async playgroundCost(write: () => Promise<unknown>) {
    try {
      await write();
    } catch (error) {
      this.log.warn(`Playground cost was not recorded: ${errorText(error)}`);
    }
  }

  private async logCost(conversationId: string, write: () => Promise<unknown>) {
    try {
      const existing = await this.prisma.conversation.findUnique({
        where: { id: conversationId },
        select: { id: true },
      });
      if (!existing) {
        this.log.warn(`Conversation ${conversationId} was reset; skipping a cost write`);
        return;
      }
      await write();
    } catch (error) {
      if (isMissingRow(error)) {
        this.log.warn(`Conversation ${conversationId} was reset; skipping a cost write`);
        return;
      }
      this.log.warn(`Cost log failed for conversation ${conversationId}`);
    }
  }

  private async noteTokenInvalid(workspaceId: string, phoneNumberId?: string) {
    try {
      await this.onboarding.markTokenInvalid(workspaceId, phoneNumberId);
      await this.notifyTokenInvalid(workspaceId, phoneNumberId);
    } catch {
      this.log.warn(`Could not mark the WhatsApp token invalid for workspace ${workspaceId}`);
    }
  }

  /**
   * One email per invalid token, until a later check stores a valid token.
   * Language follows the workspace signup locale. Owners have no separate locale column.
   */
  async notifyTokenInvalid(workspaceId: string, phoneNumberId?: string) {
    if (!workspaceId || typeof this.onboarding.claimTokenInvalidEmail !== "function") return;
    const claimed = phoneNumberId
      ? await this.onboarding.claimTokenInvalidEmail(workspaceId, phoneNumberId)
      : await this.onboarding.claimTokenInvalidEmail(workspaceId);
    if (!claimed) return;
    try {
      const recipients = await this.ownerEmails(workspaceId);
      const brand = await withWorkspace(workspaceId, async () => (await this.getSettings(workspaceId)).brokerageName);
      const locale = await this.workspaceMailLocale(workspaceId);
      const mail = tokenRevokedMail({ brand, link: `${appOrigin()}/settings#whatsapp`, locale });
      let sent = 0;
      for (const to of recipients) {
        if ((await deliverAuthMail({ to, ...mail }, process.env, (line) => this.log.warn(line))).emailed) sent++;
      }
      if (sent === 0 && mailConfigured() && recipients.length > 0 && typeof this.onboarding.releaseTokenInvalidEmail === "function") {
        await this.onboarding.releaseTokenInvalidEmail(claimed);
      }
    } catch {
      if (typeof this.onboarding.releaseTokenInvalidEmail === "function") {
        await this.onboarding.releaseTokenInvalidEmail(claimed).catch(() => undefined);
      }
      this.log.warn(`Token revoked mail failed for workspace ${workspaceId}`);
    }
  }

  private async workspaceMailLocale(workspaceId: string) {
    const row = this.prisma.workspace?.findUnique
      ? await this.prisma.workspace.findUnique({ where: { id: workspaceId }, select: { mailLocale: true } })
      : null;
    return mailLocale((row as { mailLocale?: unknown } | null)?.mailLocale);
  }

  /** Desk-side alert. A failed WhatsApp line is not asked to deliver this. */
  private async alertWindowClosed(input: { conversationId: string; workspaceId: string; leadPhone: string }) {
    if (!productMode()) return;
    try {
      if (typeof this.prisma.message.findMany === "function") {
        const rows = await this.prisma.message.findMany({
          where: { conversationId: input.conversationId, audience: "manager" },
        });
        if (rows.some((row) => asMeta(row.meta).reason === "window_closed")) return;
      }
    } catch {
      this.log.warn(`Could not check an existing window alert for conversation ${input.conversationId}`);
    }
    await this.recordManagerAlert({ ...input, kind: "window_closed" });
  }

  private async recordManagerAlert(input: {
    conversationId: string;
    workspaceId: string;
    leadPhone: string;
    kind: "send_failed" | "llm_fallback" | "unreplied_inbound" | "window_closed";
    reason?: string;
    language?: "en" | "ar";
    outcome?: "sent" | "draft" | "not_sent";
    replyInFlight?: boolean;
  }) {
    try {
      const settings = await this.getSettings(input.workspaceId);
      const phone = settings.managerPhone.trim();
      if (!phone) return;
      const conversation = await this.prisma.conversation.findUnique({ where: { id: input.conversationId } });
      const language = input.language ?? (conversation?.language === "ar" ? "ar" : "en");
      const text = managerAlertBody({ ...input, language });
      await this.writeRow(input.conversationId, () =>
        this.prisma.message.create({
          data: {
            conversationId: input.conversationId,
            audience: "manager",
            phone,
            direction: "out",
            body: text,
            kind: "text",
            status: "internal",
            meta: replyMeta("engine", { reason: input.kind, internal: true }),
          },
        }),
      );
    } catch {
      this.log.warn(`Manager alert was not stored for conversation ${input.conversationId}`);
    }
  }

  private async maybeEscalate(input: {
    settings: ResolvedWorkspace;
    conversationId: string;
    phone: string;
    channel: Channel;
    text: string;
    state: DeskState;
  }) {
    const demo = input.settings.legacy || input.settings.slug === "demo" || input.settings.id === DEMO_WORKSPACE_ID;
    const update = escalationUpdate({
      text: input.text,
      keywords: demo ? (input.settings.complaintKeywords ?? []) : input.settings.complaintKeywords,
      budgetMinAed: input.state.qualification.budgetMinAed,
      budgetMaxAed: input.state.qualification.budgetMaxAed,
      vipBudgetAed: input.settings.vipBudgetAed,
      already: input.state.escalationReason,
    });
    if (!update.reason) return;
    input.state.escalationReason = update.reason;
    const managerPhone = typeof input.settings.managerPhone === "string" ? input.settings.managerPhone.trim() : "";
    if (!update.notify || !managerPhone) return;
    try {
      await this.deliver({
        conversationId: input.conversationId,
        audience: "manager",
        phone: input.settings.managerPhone,
        outbound: {
          text: `Escalation — ${input.settings.brokerageName}\n${update.notify}\n${input.phone}`,
        },
        channel: input.channel,
        shadow: false,
        workspaceId: input.settings.id,
      });
    } catch {
      this.log.warn(`Escalation notice failed for workspace ${input.settings.id}`);
    }
  }

  async listCrmDeliveries(workspaceId?: string | null) {
    if (!productMode()) throw new NotFoundException();
    const settings = await this.getSettings(workspaceId);
    if (typeof this.prisma.crmDelivery?.findMany !== "function") return [];
    const rows = await this.prisma.crmDelivery.findMany({
      where: { workspaceId: settings.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return rows.map((row) => ({
      id: row.id,
      event: row.event,
      status: row.status,
      attempts: row.attempts,
      lastStatus: row.lastStatus,
      lastError: row.lastError,
      createdAt: row.createdAt,
      deliveredAt: row.deliveredAt,
    }));
  }

  async sendCrmTest(workspaceId?: string | null) {
    if (!productMode()) throw new NotFoundException();
    const settings = await this.getSettings(workspaceId);
    if (!settings.crmWebhookUrl || !settings.crmWebhookSecretSet) {
      throw new BadRequestException("Save a CRM webhook URL and secret first");
    }
    return this.insertCrmDelivery(settings.id, "webhook.test", { ok: true });
  }

  async resendCrmDelivery(workspaceId: string | null | undefined, id: string) {
    if (!productMode()) throw new NotFoundException();
    const settings = await this.getSettings(workspaceId);
    if (typeof this.prisma.crmDelivery?.update !== "function") throw new NotFoundException("Delivery not found");
    const row = await this.prisma.crmDelivery.findUnique({ where: { id } });
    if (!row || row.workspaceId !== settings.id) throw new NotFoundException("Delivery not found");
    await this.prisma.crmDelivery.update({
      where: { id },
      data: { status: "pending", lastError: null, deliveredAt: null },
    });
    await this.enqueueCrm(id);
    return { ok: true as const, id };
  }

  /** One pg-boss attempt. Throws on a retryable failure so the queue backs off. */
  async deliverCrmWebhook(id: string, meta: { attempt: number; final: boolean }): Promise<void> {
    if (typeof this.prisma.crmDelivery?.findUnique !== "function") return;
    const row = await withSystemScope(async () => await this.prisma.crmDelivery.findUnique({ where: { id } }));
    if (!row || row.status === "delivered") return;
    const workspace = await withSystemScope(
      async () =>
        await this.prisma.workspace.findUnique({
          where: { id: row.workspaceId },
          select: { crmWebhookUrl: true, crmWebhookSecretEnc: true },
        }),
    );
    const url = workspace?.crmWebhookUrl ?? "";
    let secret = "";
    if (workspace?.crmWebhookSecretEnc) {
      try {
        secret = new CryptoService().decrypt(workspace.crmWebhookSecretEnc);
      } catch {
        secret = "";
      }
    }
    if (!url || !secret) {
      await this.finishCrm(id, { status: "failed", attempts: meta.attempt, lastStatus: null, lastError: "unconfigured", deliveredAt: null });
      return;
    }
    const result = await postCrmWebhook({ url, secret, body: row.body });
    if (result.ok) {
      await this.finishCrm(id, {
        status: "delivered",
        attempts: meta.attempt,
        lastStatus: result.status,
        lastError: null,
        deliveredAt: new Date(),
      });
      return;
    }
    const stop = result.error === "blocked" || meta.final;
    await this.finishCrm(id, {
      status: stop ? "failed" : "pending",
      attempts: meta.attempt,
      lastStatus: result.status,
      lastError: result.error,
      deliveredAt: null,
    });
    if (!stop) throw new Error("crm delivery failed");
  }

  async recordCrmEvents(input: { settings: ResolvedWorkspace; events: CrmEvent[]; data: CrmLeadData }): Promise<void> {
    if (!productMode() || input.settings.legacy || !input.settings.crmWebhookUrl || !input.settings.crmWebhookSecretSet) return;
    if (!input.events.length || typeof this.prisma.crmDelivery?.create !== "function") return;
    for (const event of input.events) {
      try {
        await this.insertCrmDelivery(input.settings.id, event, input.data);
      } catch (error) {
        const message = error instanceof Error ? error.message : "error";
        this.log.warn(`CRM webhook was not stored: ${message.slice(0, 160)}`);
      }
    }
  }

  private async insertCrmDelivery(workspaceId: string, event: CrmEvent, data: CrmLeadData | { ok: true }) {
    const id = randomUUID();
    const body = crmPayload({
      id,
      event,
      createdAt: new Date().toISOString(),
      workspaceId,
      data,
    });
    await this.prisma.crmDelivery.create({
      data: { id, workspaceId, event, body, status: "pending" },
    });
    await this.enqueueCrm(id);
    return { id, event, status: "pending" as const };
  }

  private async enqueueCrm(id: string): Promise<void> {
    if (!this.crmEnqueue) return;
    try {
      await this.crmEnqueue(id);
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`CRM delivery ${id} stays pending: ${message.slice(0, 160)}`);
    }
  }

  private async finishCrm(
    id: string,
    data: { status: string; attempts: number; lastStatus: number | null; lastError: string | null; deliveredAt: Date | null },
  ): Promise<void> {
    await withSystemScope(async () => await this.prisma.crmDelivery.update({ where: { id }, data }));
  }

  private async sweepCrmDeliveries(): Promise<void> {
    if (!productMode()) return;
    const store = this.prisma.crmDelivery;
    if (!store || typeof store.findMany !== "function" || !this.crmEnqueue) return;
    try {
      const rows = await withSystemScope(
        async () =>
          await store.findMany({
            where: { status: "pending" },
            select: { id: true },
            orderBy: { createdAt: "asc" },
            take: 50,
          }),
      );
      for (const row of rows) await this.enqueueCrm(row.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`CRM sweep skipped: ${message.slice(0, 160)}`);
    }
  }

  private async maybeExportLead(input: {
    settings: ResolvedWorkspace;
    conversationId: string;
    phone: string;
    name: string | null;
    createdAt: Date | null | undefined;
    before: { status: string; viewingConfirmed: boolean };
    after: DeskState;
  }) {
    if (input.settings.legacy || !input.settings.leadExportUrl) return;
    try {
      const after = {
        status: input.after.status,
        viewingConfirmed: input.after.viewing?.status === "confirmed",
      };
      const event = leadExportEvent(input.before, after);
      if (!event) return;
      const row = await this.prisma.workspace.findUnique({ where: { id: input.settings.id } });
      const encrypted = (row as { leadExportSecretEnc?: string | null } | null)?.leadExportSecretEnc ?? null;
      let secret: string | null = null;
      if (encrypted) secret = new CryptoService().decrypt(encrypted);
      const viewing = input.after.viewing;
      const payload: LeadExportPayload = {
        event,
        eventId: randomUUID(),
        sentAt: new Date().toISOString(),
        phone: input.phone,
        name: input.name,
        language: input.after.language,
        intent: input.after.qualification.intent,
        area: input.after.qualification.area,
        bedrooms: input.after.qualification.bedrooms,
        budgetMinAed: input.after.qualification.budgetMinAed,
        budgetMaxAed: input.after.qualification.budgetMaxAed,
        timeline: input.after.qualification.timeline,
        financing: input.after.qualification.financing,
        purpose: input.after.qualification.purpose,
        agent: input.after.agentName,
        status: input.after.status,
        viewingTime: viewing ? (input.after.language === "ar" ? viewing.labelAr : viewing.labelEn) : null,
        listingRefs: input.after.offeredListingRefs,
        conversationLink: `/leads/${input.conversationId}`,
        createdAt: (input.createdAt ?? new Date()).toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const result = await postLeadExport({
        url: input.settings.leadExportUrl,
        secret,
        body: leadExportBody(payload),
      });
      await this.prisma.workspace.update({
        where: { id: input.settings.id },
        data: {
          leadExportStatus: result.ok ? "delivered" : "failed",
          leadExportError: result.error,
          leadExportAt: new Date(),
        },
      });
    } catch {
      this.log.warn(`Lead export failed for workspace ${input.settings.id}`);
    }
  }

  private async persistState(
    id: string,
    state: DeskState,
    extra: {
      handedOffAt?: Date | null;
      agentAckAt?: Date | null;
      leadName?: string | null;
      qualifiedAt?: Date;
      viewingRequestedAt?: Date;
      viewingConfirmedAt?: Date;
    },
  ): Promise<boolean> {
    const saved = await this.writeRow(id, () =>
      this.prisma.conversation.update({
        where: { id },
        data: {
          state: state as unknown as Prisma.InputJsonValue,
          status: state.status,
          language: state.language,
          assignedAgentId: state.agentId,
          handedOffAt: extra.handedOffAt ?? undefined,
          agentAckAt: extra.agentAckAt ?? undefined,
          leadName: extra.leadName ?? undefined,
          ...(extra.qualifiedAt ? { qualifiedAt: extra.qualifiedAt } : {}),
          ...(extra.viewingRequestedAt ? { viewingRequestedAt: extra.viewingRequestedAt } : {}),
          ...(extra.viewingConfirmedAt ? { viewingConfirmedAt: extra.viewingConfirmedAt } : {}),
        },
      }),
    );
    return saved != null;
  }

  private weeklyLead(
    row: Parameters<DeskService["outcomeLead"]>[0] & { qualifiedAt?: Date | null },
    settings: { businessHours: ResolvedWorkspace["businessHours"]; timezone: string; closedDates: ResolvedWorkspace["closedDates"] },
  ): WeeklyLead {
    const at = row.sourceReceivedAt ?? row.firstInboundAt ?? row.createdAt;
    return {
      ...this.outcomeLead(row),
      afterHours: isAfterHours(at, settings.businessHours, settings.timezone, settings.closedDates),
      qualified: row.qualifiedAt != null,
      optedOut: asState(row.state).optedOut === true,
    };
  }

  private async touchInbound(id: string, existing: Date | null) {
    const now = new Date();
    await this.writeRow(id, () =>
      this.prisma.conversation.update({
        where: { id },
        data: {
          ...(existing ? {} : { firstInboundAt: now }),
          lastInboundAt: now,
        },
      }),
    );
  }

  /** True when a reset deleted the row while Gemini was still in flight. */
  private async dropped(id: string): Promise<boolean> {
    const row = await this.prisma.conversation.findUnique({ where: { id }, select: { id: true } });
    if (row) return false;
    this.log.warn(`Conversation ${id} was reset; dropping the in-flight reply`);
    return true;
  }

  private async conversationOrNull(id: string, workspaceId?: string | null) {
    try {
      return await this.getConversation(id, workspaceId);
    } catch (error) {
      if (error instanceof NotFoundException) return null;
      throw error;
    }
  }

  private async writeRow<T>(conversationId: string, fn: () => Promise<T>): Promise<T | null> {
    try {
      return await fn();
    } catch (error) {
      if (!isMissingRow(error)) throw error;
      this.log.warn(`Conversation ${conversationId} was reset; skipping a write`);
      return null;
    }
  }

  private async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.locks.set(
      key,
      prev.then(() => gate),
    );
    await prev.catch(() => undefined);
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

function lifecycleStamps(
  conversation: { qualifiedAt?: Date | null; viewingRequestedAt?: Date | null },
  events: string[],
  now: Date,
): { qualifiedAt?: Date; viewingRequestedAt?: Date } {
  return {
    ...(events.includes("qualified") && !conversation.qualifiedAt ? { qualifiedAt: now } : {}),
    ...(events.includes("viewing_requested") && !conversation.viewingRequestedAt ? { viewingRequestedAt: now } : {}),
  };
}

export function isMissingRow(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: string }).code;
  return code === "P2025" || code === "P2003";
}

export { isUniqueViolation };

const QUALIFICATION_KEYS = [
  "intent",
  "budgetMinAed",
  "budgetMaxAed",
  "area",
  "bedrooms",
  "timeline",
  "financing",
  "purpose",
] as const satisfies ReadonlyArray<keyof Qualification>;

function modelBudget(patch: Partial<Qualification>): { min: number | null; max: number | null } | null {
  if (patch.budgetMinAed == null && patch.budgetMaxAed == null) return null;
  return { min: patch.budgetMinAed ?? null, max: patch.budgetMaxAed ?? null };
}

function leadChanged(before: Outbound[], after: Outbound[]): boolean {
  return JSON.stringify(before) !== JSON.stringify(after);
}

function patchChangesReply(qualification: Qualification, patch: Partial<Qualification>): boolean {
  return QUALIFICATION_KEYS.some((key) => {
    const value = patch[key];
    return value != null && qualification[key] !== value;
  });
}

function agentGender(value: string | null | undefined): AgentGender | null {
  if (value === "female" || value === "male") return value;
  return null;
}

function routeAgent(
  agent: {
    id: string;
    name: string;
    phone: string;
    languages: string[];
    areas: string[];
    active: boolean;
    sortOrder: number;
    gender?: string | null;
    isFallback?: boolean;
    maxOpenLeads?: number | null;
    workingHours?: unknown;
  },
  openLeadCount = 0,
): RouteAgent {
  return {
    id: agent.id,
    name: agent.name,
    phone: agent.phone,
    languages: agent.languages.filter((lang): lang is Language => lang === "en" || lang === "ar"),
    areas: agent.areas,
    active: agent.active,
    sortOrder: agent.sortOrder,
    gender: agentGender(agent.gender),
    isFallback: Boolean(agent.isFallback),
    maxOpenLeads: agent.maxOpenLeads ?? null,
    openLeadCount,
    workingHours: agent.workingHours && typeof agent.workingHours === "object" ? (agent.workingHours as RouteAgent["workingHours"]) : null,
  };
}

function seedAgentRow(agent: (typeof SEED_AGENTS)[number], workspaceId: string) {
  return {
    id: agent.id,
    workspaceId,
    name: agent.name,
    phone: agent.phone,
    languages: agent.languages,
    areas: agent.areas,
    active: agent.active,
    sortOrder: agent.sortOrder,
    gender: agent.gender ?? null,
  };
}

function metricRangeDays(from: Date | null, to: Date | null, leads: OutcomeLead[]): number {
  let earliest = Number.POSITIVE_INFINITY;
  let latest = Number.NEGATIVE_INFINITY;
  for (const lead of leads) {
    const at = (lead.firstInboundAt ?? lead.createdAt).getTime();
    if (at < earliest) earliest = at;
    if (at > latest) latest = at;
  }
  const observedFrom = Number.isFinite(earliest) ? new Date(earliest) : null;
  const observedTo = Number.isFinite(latest) ? new Date(latest) : null;
  const start = from ?? observedFrom;
  const end = to ?? observedTo;
  if (!start || !end) return 1;
  return inclusiveRangeDays(start, end);
}

function parseMetricBound(value: string | undefined, end: boolean): Date | null {
  if (!value?.trim()) return null;
  const raw = value.trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T${end ? "23:59:59.999" : "00:00:00.000"}Z`)
    : new Date(raw);
  if (Number.isNaN(date.getTime())) throw new BadRequestException("from and to must be dates");
  return date;
}

function parseMetricPhase(value: string | undefined): MetricsPhase {
  if (!value || value === "all") return "all";
  if (value === "shadow" || value === "live") return value;
  throw new BadRequestException("phase must be shadow, live, or all");
}

function parseMetricChannel(value: string | undefined, fallback: MetricsChannel): MetricsChannel {
  if (!value) return fallback;
  if (value === "whatsapp" || value === "simulator" || value === "all") return value;
  throw new BadRequestException("channel must be whatsapp, simulator, or all");
}

interface LeadExportJob {
  settings: ResolvedWorkspace;
  conversationId: string;
  phone: string;
  name: string | null;
  createdAt: Date | null | undefined;
  before: { status: string; viewingConfirmed: boolean };
  after: DeskState;
}

function profileError(code: string, field: string, message: string): BadRequestException {
  return new BadRequestException({ code, field, message });
}

/**
 * Profile keys of the settings patch, validated before anything is written.
 * Timezone is not accepted: v1 is Asia/Dubai only.
 */
function holidayDates(value: unknown): string[] {
  if (!Array.isArray(value)) throw profileError("invalid_date", "closedDates", "Use YYYY-MM-DD dates");
  const dates: string[] = [];
  for (const item of value) {
    const text = typeof item === "string" ? item.trim() : item;
    if (!isCalendarDate(text)) throw profileError("invalid_date", "closedDates", "Use YYYY-MM-DD dates");
    dates.push(text);
  }
  const unique = [...new Set(dates)].sort();
  if (unique.length > MAX_CLOSED_DATES) {
    throw profileError("too_many_dates", "closedDates", `Up to ${MAX_CLOSED_DATES} holidays`);
  }
  return unique;
}

/** Writes `{dates, ramadan}`. A dates-only save keeps the Ramadan hours already stored. */
function closedDatesValue(
  value: unknown,
  existing: { dates?: string[]; ramadan?: { from: string; to: string; open: string; close: string } | null } | null,
): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  let dates: string[];
  let ramadan: unknown = existing?.ramadan ?? null;
  if (Array.isArray(value)) {
    dates = holidayDates(value);
  } else if (value && typeof value === "object") {
    const raw = value as { dates?: unknown; ramadan?: unknown };
    dates = raw.dates === undefined ? [...(existing?.dates ?? [])] : holidayDates(raw.dates);
    if ("ramadan" in raw) {
      if (raw.ramadan == null) ramadan = null;
      else {
        const parsed = parseClosedDates({ dates: ["2020-01-01"], ramadan: raw.ramadan });
        if (!parsed?.ramadan) throw profileError("invalid_date", "closedDates.ramadan", "Check the Ramadan dates and hours");
        ramadan = parsed.ramadan;
      }
    }
  } else {
    throw profileError("invalid_date", "closedDates", "Use YYYY-MM-DD dates");
  }
  const next = { ...(dates.length ? { dates } : {}), ...(ramadan ? { ramadan } : {}) };
  return Object.keys(next).length ? (next as Prisma.InputJsonValue) : Prisma.JsonNull;
}

function profilePatch(
  patch: Record<string, unknown>,
  existingClosed: { dates?: string[]; ramadan?: { from: string; to: string; open: string; close: string } | null } | null,
) {
  for (const field of ["name", "brokerageName"] as const) {
    const value = patch[field];
    if (typeof value !== "string" || !value.trim()) continue;
    const length = value.trim().length;
    if (length < 2 || length > 120) throw profileError("invalid_name", field, "Use 2 to 120 characters");
  }
  for (const field of ["managerPhone", "approverPhone"] as const) {
    const value = patch[field];
    if (typeof value === "string" && value.trim()) requireE164(value, field);
  }
  const out: {
    licenceNumber?: string | null;
    licenceDeferred?: boolean;
    closedDates?: Prisma.InputJsonValue | typeof Prisma.JsonNull;
    businessHours?: Prisma.InputJsonValue;
    languages?: string[];
    tone?: Tone | null;
    doNotSay?: string[];
  } = {};
  if (patch.licenceNumber !== undefined) {
    const licence = patch.licenceNumber === null ? "" : normalizeLicence(patch.licenceNumber);
    if (licence === null) throw profileError("invalid_licence", "licenceNumber", "Enter 4 to 20 digits");
    out.licenceNumber = licence || null;
  }
  if (typeof patch.licenceDeferred === "boolean") out.licenceDeferred = patch.licenceDeferred;
  if (patch.closedDates !== undefined) out.closedDates = closedDatesValue(patch.closedDates, existingClosed);
  if (patch.businessHours !== undefined) {
    const hours = checkBusinessHours(patch.businessHours);
    if (!hours.ok) {
      throw profileError("invalid_hours", hours.day ? `businessHours.${hours.day}` : "businessHours", "Opening time must be before closing time");
    }
    out.businessHours = hours.hours as Prisma.InputJsonValue;
  }
  if (patch.languages !== undefined) {
    const languages = parseLanguages(patch.languages);
    if (!languages) throw profileError("invalid_languages", "languages", "Choose English, Arabic, or both");
    out.languages = languages;
  }
  if (patch.tone !== undefined) {
    if (patch.tone !== null && patch.tone !== "" && !isTone(patch.tone)) throw profileError("invalid_tone", "tone", "Choose formal, warm, or brief");
    out.tone = isTone(patch.tone) ? patch.tone : null;
  }
  if (patch.doNotSay !== undefined) {
    const phrases = parseDoNotSay(patch.doNotSay);
    if (!phrases) {
      throw profileError("invalid_do_not_say", "doNotSay", `Up to ${MAX_DO_NOT_SAY} phrases of ${MAX_DO_NOT_SAY_LENGTH} characters or fewer`);
    }
    out.doNotSay = phrases;
  }
  if (Array.isArray(patch.faqs)) {
    const index = patch.faqs.findIndex((item) => {
      if (!item || typeof item !== "object") return false;
      const row = item as { label?: unknown; answerEn?: unknown; answerAr?: unknown };
      const answered = [row.answerEn, row.answerAr].some((answer) => typeof answer === "string" && answer.trim());
      return typeof row.label === "string" && row.label.trim() !== "" && !answered;
    });
    if (index >= 0) throw profileError("faq_answer_required", `faqs.${index}`, "Add an answer in English or Arabic");
  }
  return out;
}

const LEAD_STATUSES = new Set(["new", "qualifying", "qualified", "handed_off", "viewing_booked", "lost"]);

function parseLeadStatus(value: string | undefined): string | null {
  const status = value?.trim() ?? "";
  if (!status || status === "all") return null;
  if (!LEAD_STATUSES.has(status)) throw new BadRequestException("status is not a lead status");
  return status;
}

function parseAgentFilter(value: string | undefined): string | "unassigned" | null {
  const agent = value?.trim() ?? "";
  if (!agent || agent === "all") return null;
  if (agent === "unassigned") return "unassigned";
  return agent;
}

function optionalMetric(value: unknown): number | null | undefined {
  if (value === null) return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return undefined;
}

function leadExportRecord(row: {
  id: string;
  createdAt: Date;
  firstInboundAt: Date | null;
  firstReplyAt: Date | null;
  leadPhone: string;
  leadName: string | null;
  language: string;
  status: string;
  channel: string;
  assignedAgentId: string | null;
  assignedAgent: { id: string; name: string } | null;
  state: unknown;
  isTest: boolean;
  source?: string | null;
  sourceReceivedAt?: Date | null;
}): LeadExportRecord {
  const state = asState(row.state);
  return {
    id: row.id,
    createdAt: row.createdAt,
    firstInboundAt: row.firstInboundAt,
    firstReplyAt: row.firstReplyAt,
    phone: row.leadPhone,
    name: row.leadName,
    language: row.language,
    status: row.status,
    channel: row.channel,
    agentId: row.assignedAgent?.id ?? row.assignedAgentId ?? null,
    agentName: row.assignedAgent?.name ?? null,
    area: state.qualification.area,
    intent: state.qualification.intent,
    budgetMinAed: state.qualification.budgetMinAed,
    budgetMaxAed: state.qualification.budgetMaxAed,
    bedrooms: state.qualification.bedrooms,
    isTest: row.isTest === true,
    source: row.source ?? null,
    sourceReceivedAt: row.sourceReceivedAt ?? null,
  };
}

function assertDisclosureIdentifiesAssistant(en: string | null | undefined, ar: string | null | undefined) {
  const problems: string[] = [];
  if (en && !disclosureIdentifiesAssistant("en", en)) problems.push('English disclosure must include "AI".');
  if (ar && !disclosureIdentifiesAssistant("ar", ar)) {
    problems.push('Arabic disclosure must include "الذكاء الاصطناعي", "مساعد ذكي", or "المساعد الذكي".');
  }
  if (problems.length) throw new BadRequestException(problems.join(" "));
}

function optionalText(value: unknown): string | null | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || null;
}

async function crmWebhookUrlPatch(value: unknown): Promise<string | null | undefined> {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    await checkedAddress(trimmed);
  } catch (error) {
    if (error instanceof SafeUrlError && error.code === "https") {
      throw new BadRequestException("CRM webhook URL must be https");
    }
    throw new BadRequestException("CRM webhook URL is not allowed");
  }
  return trimmed;
}

async function leadExportUrlPatch(value: unknown): Promise<string | null | undefined> {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    await checkedAddress(trimmed);
  } catch (error) {
    if (error instanceof SafeUrlError && error.code === "https") {
      throw new BadRequestException("Lead export URL must be https");
    }
    throw new BadRequestException("Lead export URL is not allowed");
  }
  return trimmed;
}

function requireE164(raw: string, field = "phone"): string {
  const phone = normalizePhone(typeof raw === "string" ? raw : "");
  if (!toWhatsappNumber(phone)) {
    throw new BadRequestException({ code: "invalid_phone", field, message: "Phone must be a valid E.164 number" });
  }
  return phone;
}

function agentName(value: unknown): string {
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > 80) throw new BadRequestException({ code: "invalid_name", field: "name", message: "Enter a name up to 80 characters" });
  return name;
}

function agentLanguages(value: unknown): Language[] {
  const languages = parseLanguages(value);
  if (!languages) throw new BadRequestException({ code: "invalid_languages", field: "languages", message: "Choose English, Arabic, or both" });
  return languages;
}

function agentSpecialities(value: unknown): string[] {
  const tags = parseSpecialities(value);
  if (!tags) {
    throw new BadRequestException({ code: "invalid_specialities", field: "specialities", message: "Use up to 10 short tags" });
  }
  return tags;
}

/** Newest included inbound when the column is still null. Messages are already newest-first. */
function portalListingLabel(input: Pick<PortalLeadFields, "bedrooms" | "propertyType" | "location" | "listingRef" | "portal">): string {
  if (input.bedrooms != null && input.location) return `${input.bedrooms} bed in ${input.location}`;
  if (input.propertyType && input.location) return `${input.propertyType} in ${input.location}`;
  if (input.listingRef) return input.listingRef;
  return portalDisplayName(input.portal);
}

function listedInboundAt(
  lastInboundAt: Date | string | null | undefined,
  messages: Array<{ audience: string; direction: string; kind?: string; createdAt: Date | string }> | null | undefined,
): Date | null {
  if (lastInboundAt) return new Date(lastInboundAt);
  const inbound = (messages ?? []).find(
    (message) => message.audience === "lead" && message.direction === "in" && message.kind !== "email",
  );
  return inbound?.createdAt ? new Date(inbound.createdAt) : null;
}

function deliveryWarning(
  messages: Array<{ audience?: string; direction: string; status: string; meta?: unknown; createdAt?: Date | string }>,
): { status: string; reason: string } | null {
  const ordered = [...messages].sort(
    (a, b) => new Date(a.createdAt ?? 0).getTime() - new Date(b.createdAt ?? 0).getTime(),
  );
  let warning: { status: string; reason: string } | null = null;
  for (const message of ordered) {
    if (message.status === "internal") continue;
    if (message.meta && typeof message.meta === "object" && (message.meta as { internal?: unknown }).internal === true) continue;
    if (message.audience && message.audience !== "lead") continue;
    if (message.direction !== "out") continue;
    if (message.status === "not_sent" || message.status === "failed" || message.status === "window_closed") {
      const meta = message.meta && typeof message.meta === "object" ? (message.meta as { reason?: unknown }) : null;
      const reason = typeof meta?.reason === "string" ? meta.reason : "";
      warning = { status: message.status, reason };
    } else if (message.status === "sent" || message.status === "delivered" || message.status === "read") {
      warning = null;
    }
  }
  return warning;
}

type ReplySource = "ai" | "fallback" | "template" | "human" | "approval" | "engine";

function leadReplySource(input: {
  llmDown: boolean;
  compliance: boolean;
  configured: boolean;
  circuitOpen: boolean;
}): ReplySource {
  if (input.compliance || !input.configured || input.circuitOpen) return "engine";
  if (input.llmDown) return "fallback";
  return "ai";
}

function managerAlertBody(input: {
  kind: "send_failed" | "llm_fallback" | "unreplied_inbound" | "window_closed";
  leadPhone: string;
  reason?: string;
  language: "en" | "ar";
  outcome?: "sent" | "draft" | "not_sent";
  replyInFlight?: boolean;
}): string {
  const ar = input.language === "ar";
  if (input.kind === "unreplied_inbound") {
    if (input.replyInFlight) {
      return ar
        ? `وصل عميل والرد قد لا يكون قد أُرسل؛ يرجى التحقق.\nالعميل: ${input.leadPhone}`
        : `A lead message was stored and the reply may not have been sent; please check.\nLead: ${input.leadPhone}`;
    }
    return ar
      ? `وصل عميل ولم يُرسل رد.\nالعميل: ${input.leadPhone}`
      : `A lead message was stored and no reply was sent.\nLead: ${input.leadPhone}`;
  }
  if (input.kind === "window_closed") {
    return ar
      ? `نافذة الـ 24 ساعة مغلقة. لم يُرسل نص حر.\nالعميل: ${input.leadPhone}`
      : `The 24-hour window is closed. A free-form message was not sent.\nLead: ${input.leadPhone}`;
  }
  if (input.kind === "send_failed") {
    const reason = input.reason || "send_failed";
    return ar
      ? `لم يُرسل رد واتساب.\nالعميل: ${input.leadPhone}\nالسبب: ${reason}`
      : `WhatsApp reply was not sent.\nLead: ${input.leadPhone}\nReason: ${reason}`;
  }
  const outcome = input.outcome ?? "sent";
  const detail = ar
    ? outcome === "draft"
      ? "حُفظ رد ثابت كمسودة."
      : outcome === "not_sent"
        ? "لم يُرسل الرد الثابت."
        : "أُرسل رد ثابت."
    : outcome === "draft"
      ? "A fixed reply was saved as a draft."
      : outcome === "not_sent"
        ? "A fixed reply was not sent."
        : "A fixed reply was sent.";
  return ar
    ? `تعذّر على المساعد استخدام النموذج.\nالعميل: ${input.leadPhone}\n${detail}`
    : `The assistant could not use the model.\nLead: ${input.leadPhone}\n${detail}`;
}

function leadReplyReserved(status: string): boolean {
  return status === "reply_started" || status === "sent" || status === "delivered" || status === "read" || status === "draft";
}

function skippedReply(status: string): { skip: true; sent: boolean; status: string } {
  const sent = status === "sent" || status === "delivered" || status === "read";
  return { skip: true, sent, status };
}

function replyMeta(source: ReplySource, extra?: Record<string, unknown>, draft?: string): Prisma.InputJsonValue {
  return {
    ...(extra ?? {}),
    source,
    ...(draft !== undefined ? { draft } : {}),
  };
}

function llmCallFailed(outcome: string | undefined): boolean {
  return Boolean(outcome && (outcome.endsWith("_timeout") || outcome.endsWith("_http_error")));
}

function conversationLeftToHuman(conversation: { handedOffAt?: Date | null; status?: string; state?: unknown }): boolean {
  if (conversation.handedOffAt) return true;
  if (conversation.status === "handed_off") return true;
  const state = asState(conversation.state);
  return state.handoffSent || state.agentAcknowledged || state.status === "handed_off";
}

function internalMeta(value: unknown): boolean {
  return Boolean(value && typeof value === "object" && (value as { internal?: unknown }).internal === true);
}

function metaReason(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const reason = (value as { reason?: unknown }).reason;
  return typeof reason === "string" ? reason : "";
}

function asMeta(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return { ...(value as Record<string, unknown>) };
}

function sendFailureReason(error: unknown): string {
  if (error instanceof WhatsappPermanentError) return `meta_${error.code}`;
  const raw = error instanceof Error ? error.message : "send_failed";
  const redacted = redactTokens(raw) ?? "send_failed";
  return redacted.replace(/\+?\d{8,}/g, "[redacted]").slice(0, 180);
}

/** Three tries. The waits before the second and third are 2m and 10m; 30m is the next gap, and the third failure stops. */
const REMINDER_ATTEMPTS = 3;
const REMINDER_BACKOFF_MS = [2 * 60_000, 10 * 60_000, 30 * 60_000];

function viewingReminderFailureIsFinal(reason: string): boolean {
  if (
    reason === "no_whatsapp_connection" ||
    reason === "window_closed_no_template" ||
    reason === "window_closed" ||
    reason === "opted_out"
  ) {
    return true;
  }
  // meta_ is only produced for WhatsappPermanentError: the terminal codes plus other final 4xx responses.
  return /^meta_\d+$/.test(reason);
}

function viewingReminderRetryDue(state: DeskState, startsAt: string, now: Date): boolean {
  const outcome = state.viewingReminder;
  if (!outcome || outcome.startsAt !== startsAt || outcome.status !== "retrying") return false;
  if (outcome.attempts >= REMINDER_ATTEMPTS) return false;
  const next = new Date(outcome.nextAttemptAt ?? "").getTime();
  return !Number.isNaN(next) && next <= now.getTime();
}

function viewingReminderWaiting(state: DeskState, startsAt: string, now: Date): boolean {
  const outcome = state.viewingReminder;
  if (!outcome || outcome.startsAt !== startsAt) return false;
  if (outcome.status === "failed") return true;
  return !viewingReminderRetryDue(state, startsAt, now);
}

function legalReminderRetryAt(proposed: Date, startsAt: string): Date | null {
  const start = new Date(startsAt).getTime();
  if (Number.isNaN(proposed.getTime()) || Number.isNaN(start)) return null;
  const at = avoidDubaiQuietHours(proposed);
  if (dubaiQuietHours(at) || at.getTime() >= start) return null;
  return at;
}

function reminderConfirmedAt(value: Date | string | null | undefined): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "string") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

interface FollowUpRow {
  id: string;
  workspaceId?: string | null;
  leadPhone?: string | null;
  leadName?: string | null;
  channel?: string | null;
  language?: string | null;
  status?: string | null;
  state?: unknown;
  handedOffAt?: Date | string | null;
  firstInboundAt?: Date | string | null;
  firstReplyAt?: Date | string | null;
  lastInboundAt?: Date | string | null;
  followUp1At?: Date | string | null;
  followUp3At?: Date | string | null;
  followUp7At?: Date | string | null;
  followUpsStopped?: boolean | null;
}

function followUpLeadOf(row: FollowUpRow) {
  const state = asState(row.state);
  return {
    followUpsStopped: row.followUpsStopped === true,
    optedOut: state.optedOut === true,
    humanHeld: state.humanHeld === true,
    handedOffAt: row.handedOffAt,
    status: row.status,
    firstInboundAt: row.firstInboundAt,
    firstReplyAt: row.firstReplyAt,
    lastInboundAt: row.lastInboundAt,
    followUp1At: row.followUp1At,
    followUp3At: row.followUp3At,
    followUp7At: row.followUp7At,
  };
}

function followUpColumn(day: FollowUpDay): "followUp1At" | "followUp3At" | "followUp7At" {
  if (day === 1) return "followUp1At";
  if (day === 3) return "followUp3At";
  return "followUp7At";
}

function followUpName(value: string | null | undefined, placeholder: string, phone?: string | null): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text === placeholder || (phone && text === phone)) return null;
  return text;
}

const REPORT_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function uniqueEmails(values: Array<string | null | undefined>): string[] {
  const emails: string[] = [];
  for (const value of values) {
    const email = (value ?? "").trim().toLowerCase();
    if (!REPORT_EMAIL.test(email) || emails.includes(email)) continue;
    emails.push(email);
  }
  return emails;
}

function asState(value: unknown): DeskState {
  if (!value || typeof value !== "object") return emptyState();
  const state = value as DeskState;
  if (!state.qualification) return emptyState();
  return state;
}

const LISTING_FEED_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** Query embedding budget when no LLM provider sets one. */
const KNOWLEDGE_QUERY_TIMEOUT_MS = 2_500;
const PLAYGROUND_MAX_TEXT = 1_000;
const TEST_SEND_GAP_MS = 20_000;
/** Placeholder lead number for playground turns. Never sent to, never stored. */
const PLAYGROUND_PHONE = "+971500000000";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 160) : "unknown";
}
const LISTING_FEEDS_PER_PASS = 3;
const MAX_FEED_URL_LENGTH = 2000;

const LISTING_INPUT_FIELDS = [
  "ref",
  "title",
  "community",
  "building",
  "purpose",
  "bedrooms",
  "bathrooms",
  "sizeSqft",
  "priceAed",
  "furnishing",
  "description",
  "active",
  "permitNumber",
  "permitExpiresOn",
] as const;

function listingInput(input: Record<string, unknown>, areas: ResolvedWorkspace["areas"]): ListingCsvRow {
  const result = validateListingInput(input, areas);
  if (result.ok) return result.row;
  const first = result.errors[0];
  throw new BadRequestException({ code: "invalid_listing", field: first?.field ?? null, message: first?.message ?? "Check the listing", errors: result.errors });
}

function toIsoDate(value: Date | string): string {
  return (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10);
}

function assertFeedUrl(value: string) {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new BadRequestException({ code: "url_invalid", field: "url", message: "Enter a full https URL" });
  }
  if (parsed.protocol !== "https:") throw new BadRequestException({ code: "url_https", field: "url", message: "Listing feed URL must be https" });
  if (value.length > MAX_FEED_URL_LENGTH || parsed.username || parsed.password) {
    throw new BadRequestException({ code: "url_invalid", field: "url", message: "Enter a full https URL" });
  }
}

function feedView(
  row: { listingFeedUrl?: string | null; listingFeedStatus?: string | null; listingFeedError?: string | null; listingFeedCheckedAt?: Date | null } | null,
) {
  return {
    url: row?.listingFeedUrl ?? null,
    status: row?.listingFeedStatus ?? null,
    error: row?.listingFeedError ?? null,
    checkedAt: row?.listingFeedCheckedAt ? new Date(row.listingFeedCheckedAt).toISOString() : null,
  };
}

interface ListingWriter {
  listing: {
    updateMany(args: { where: { ref?: string; workspaceId?: string }; data: { active: boolean } }): Promise<unknown>;
    findUnique(args: { where: Prisma.ListingWhereUniqueInput }): Promise<{ id: string } | null>;
    findFirst(args: { where: { workspaceId: string; ref: string } }): Promise<{ id: string } | null>;
    update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
  };
}
