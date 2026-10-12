import { BadRequestException, HttpException, NotFoundException } from "@nestjs/common";
import {
  ONBOARDING_STEPS,
  SKIPPABLE_STEPS,
  billingActive,
  billingStarted,
  failingChecks,
  goLiveReport,
  isOnboardingStep,
  onboardingSteps,
  onboardingView,
  permitValid,
  productMode,
  tokenHealth,
  trialDaysLeft,
  type GoLiveFacts,
  type GoLiveReport,
  type OnboardingStep,
  type OnboardingView,
} from "@sabbaq/core";
import { Analytics } from "../common/analytics";
import { primaryConnection } from "./onboarding";
import type { PrismaService } from "../common/prisma.service";
import { withSystemScope } from "../workspace/workspace-scope";

interface StateRow {
  workspaceId: string;
  currentStep: string;
  completed: string[];
  skipped: string[];
  review: boolean;
}

interface StepFacts {
  areas: number;
  /** A licence number is stored, or the owner deferred it to before go-live. */
  licence: boolean;
  faqs: number;
  /** Product mode. Omitted by older callers; treated as zero. */
  readySources?: number;
  failedSources?: number;
  sourceCount?: number;
  live: boolean;
  activeAgents: number;
  fallbackAgents: number;
  managerPhone: boolean;
  approverPhone: boolean;
  listings: number;
  whatsappReady: boolean;
  billingStatus: string | null;
  /** The shadow trial or a subscription has started. Always true outside product mode. */
  billingStarted: boolean;
}

export interface StepFailure {
  code: string;
  field: string | null;
  message: string;
}

/**
 * Wizard progress per workspace. Only the step pointer and explicit completes/skips are stored;
 * whether a step can complete is always read from the brokerage's own rows.
 */
export class OnboardingStates {
  constructor(
    private readonly prisma: PrismaService,
    private readonly analytics = new Analytics(prisma),
  ) {}

  async view(workspaceId: string): Promise<OnboardingView> {
    return this.present(workspaceId, await this.row(workspaceId));
  }

  /** Once per page load, from the wizard. Unknown steps are ignored rather than stored. */
  async viewed(workspaceId: string, step: unknown): Promise<void> {
    if (!isOnboardingStep(step)) return;
    await this.analytics.track(workspaceId, "onboarding_step_viewed", { step });
  }

  async setCurrent(workspaceId: string, step: unknown): Promise<OnboardingView> {
    const target = knownStep(step, "currentStep");
    await this.row(workspaceId);
    const row = await this.prisma.onboardingState.update({ where: { workspaceId }, data: { currentStep: target } });
    return this.present(workspaceId, row);
  }

  async complete(workspaceId: string, step: unknown): Promise<OnboardingView> {
    const target = knownStep(step, "step");
    const row = await this.row(workspaceId);
    try {
      if (target === "golive") await this.startShadow(workspaceId);
      else {
        const failure = stepFailure(target, await this.facts(workspaceId));
        if (failure) throw new BadRequestException(failure);
      }
    } catch (error) {
      await this.trackFailure(workspaceId, target, error);
      throw error;
    }
    const already = onboardingSteps(row.completed).includes(target);
    const completed = onboardingSteps([...row.completed, target]);
    const skipped = onboardingSteps(row.skipped).filter((item) => item !== target);
    const next = await this.prisma.onboardingState.update({
      where: { workspaceId },
      data: { completed, skipped, currentStep: nextStep(target, completed, skipped) },
    });
    if (!already) {
      await this.analytics.track(workspaceId, "onboarding_step_completed", {
        step: target,
        properties: await this.completedProperties(workspaceId, target),
      });
    }
    return this.present(workspaceId, next);
  }

  /** The owner pressed the live toggle and the checklist refused it. */
  async trackLiveBlocked(workspaceId: string, missing: readonly string[]): Promise<void> {
    await this.analytics.track(workspaceId, "onboarding_golive_blocked", { step: "golive", properties: { mode: "live", missing: [...missing] } });
  }

  async trackLive(workspaceId: string): Promise<void> {
    await this.analytics.track(workspaceId, "onboarding_step_completed", { step: "golive", properties: { mode: "live" } });
  }

  private async trackFailure(workspaceId: string, step: OnboardingStep, error: unknown) {
    const body = error instanceof HttpException ? error.getResponse() : null;
    const record = body && typeof body === "object" ? (body as { code?: unknown; missing?: unknown }) : {};
    if (typeof record.code !== "string") return;
    if (record.code === "golive_blocked") {
      const missing = Array.isArray(record.missing) ? record.missing.filter((item): item is string => typeof item === "string") : [];
      await this.analytics.track(workspaceId, "onboarding_golive_blocked", { step, properties: { mode: "shadow", missing } });
      return;
    }
    await this.analytics.track(workspaceId, "onboarding_step_failed", { step, properties: { code: record.code } });
  }

  private async completedProperties(workspaceId: string, step: OnboardingStep): Promise<Record<string, unknown>> {
    if (step === "golive") return { mode: "shadow" };
    if (step !== "listings") return {};
    try {
      const listings = await this.activeListings(workspaceId);
      return { rows: listings.length, missingPermits: countMissingPermits(listings) };
    } catch {
      return {};
    }
  }

  private activeListings(workspaceId: string) {
    return this.prisma.listing.findMany({ where: { workspaceId, active: true }, select: { permitNumber: true, permitExpiresOn: true } });
  }

  /** Both checklists and the warnings, for the go-live page and the shadow toggle. */
  async goLive(workspaceId: string): Promise<
    GoLiveReport & {
      completedAt: string | null;
      shadowMode: boolean;
      shadowForced: boolean;
      liveSince: string | null;
      billing: { plan: string | null; status: string | null; trialEndsAt: string | null; trialDaysLeft: number | null };
    }
  > {
    const [facts, workspace] = await Promise.all([
      this.goLiveFacts(workspaceId),
      this.prisma.workspace.findUnique({
        where: { id: workspaceId },
        select: { onboardingCompletedAt: true, shadowMode: true, shadowForced: true, liveSince: true, plan: true, billingStatus: true, trialEndsAt: true },
      }),
    ]);
    const iso = (value: Date | string | null | undefined) => (value ? new Date(value).toISOString() : null);
    return {
      ...goLiveReport(facts),
      completedAt: iso(workspace?.onboardingCompletedAt),
      shadowMode: workspace?.shadowMode !== false || workspace?.shadowForced === true,
      shadowForced: workspace?.shadowForced === true,
      liveSince: iso(workspace?.liveSince),
      billing: {
        plan: workspace?.plan ?? null,
        status: workspace?.billingStatus ?? null,
        trialEndsAt: iso(workspace?.trialEndsAt),
        trialDaysLeft: workspace?.billingStatus === "trialing" ? trialDaysLeft(workspace.trialEndsAt) : null,
      },
    };
  }

  /** The go-live step: the shadow checklist must pass, then the first start time is kept. */
  private async startShadow(workspaceId: string) {
    const report = goLiveReport(await this.goLiveFacts(workspaceId));
    const missing = failingChecks(report, "shadow");
    if (missing.length) {
      throw new BadRequestException({ code: "golive_blocked", field: null, message: "Finish the checklist before starting shadow mode", missing });
    }
    const workspace = await this.prisma.workspace.findUnique({ where: { id: workspaceId }, select: { onboardingCompletedAt: true } });
    if (!workspace?.onboardingCompletedAt) {
      await this.prisma.workspace.update({ where: { id: workspaceId }, data: { onboardingCompletedAt: new Date() } });
    }
  }

  private async present(workspaceId: string, row: StateRow): Promise<OnboardingView> {
    const workspace = await this.prisma.workspace.findUnique({ where: { id: workspaceId }, select: { onboardingCompletedAt: true } });
    const completed = await this.displayedCompleted(workspaceId, row.completed);
    return onboardingView({ ...row, completed, completedAt: workspace?.onboardingCompletedAt ?? null });
  }

  /** A stored "done" is hidden while every uploaded source failed or is still waiting. The row is not rewritten. */
  private async displayedCompleted(workspaceId: string, completed: string[]): Promise<string[]> {
    if (!productMode() || !onboardingSteps(completed).includes("knowledge")) return completed;
    const facts = await this.facts(workspaceId);
    if ((facts.sourceCount ?? 0) > 0 && (facts.readySources ?? 0) === 0) {
      return onboardingSteps(completed).filter((step) => step !== "knowledge");
    }
    return completed;
  }

  private async goLiveFacts(workspaceId: string, today = new Date().toISOString().slice(0, 10)): Promise<GoLiveFacts> {
    const [facts, workspace, owners, listings] = await Promise.all([
      this.facts(workspaceId),
      this.prisma.workspace.findUnique({
        where: { id: workspaceId },
        select: { termsAcceptedAt: true, dpaAcceptedAt: true, logoKey: true, licenceNumber: true, licenceDeferred: true },
      }),
      withSystemScope(
        async () =>
          await this.prisma.membership.findMany({
            where: { workspaceId, role: "owner" },
            include: { user: { select: { emailVerifiedAt: true } } },
          }),
      ),
      this.activeListings(workspaceId),
    ]);
    if (!workspace) throw new NotFoundException("Workspace not found");
    const missingPermits = countMissingPermits(listings, today);
    return {
      emailVerified: owners.some((row) => row.user?.emailVerifiedAt != null),
      termsAccepted: workspace.termsAcceptedAt != null && workspace.dpaAcceptedAt != null,
      areas: facts.areas,
      licenceNumber: Boolean(workspace.licenceNumber?.trim()),
      licenceDeferred: workspace.licenceDeferred === true,
      activeAgents: facts.activeAgents,
      fallbackAgents: facts.fallbackAgents,
      managerPhone: facts.managerPhone,
      approverPhone: facts.approverPhone,
      whatsappReady: facts.whatsappReady,
      billingActive: !productMode() || billingActive(facts.billingStatus),
      billingStarted: facts.billingStarted,
      listings: listings.length,
      missingPermits,
      faqs: facts.faqs,
      logo: Boolean(workspace.logoKey),
    };
  }

  async skip(workspaceId: string, step: unknown, options: { confirm?: boolean } = {}): Promise<OnboardingView> {
    const target = knownStep(step, "step");
    if (!SKIPPABLE_STEPS.has(target)) {
      throw new BadRequestException({ code: "step_required", field: null, message: "This step cannot be skipped" });
    }
    const row = await this.row(workspaceId);
    const completed = onboardingSteps(row.completed);
    if (completed.includes(target)) return this.present(workspaceId, row);
    if (target === "knowledge" && options.confirm !== true) {
      const facts = await this.facts(workspaceId);
      if (facts.listings === 0) {
        throw new BadRequestException({
          code: "handoff_confirm_required",
          field: "confirm",
          message: "Confirm that the assistant should hand off anything it cannot answer from listings",
        });
      }
    }
    const already = onboardingSteps(row.skipped).includes(target);
    const skipped = onboardingSteps([...row.skipped, target]);
    const next = await this.prisma.onboardingState.update({
      where: { workspaceId },
      data: { skipped, currentStep: nextStep(target, completed, skipped) },
    });
    if (!already) await this.analytics.track(workspaceId, "onboarding_step_skipped", { step: target });
    return this.present(workspaceId, next);
  }

  /** A workspace from before the wizard gets a review row with every step that already has data marked done. */
  private async row(workspaceId: string): Promise<StateRow> {
    const existing = await this.prisma.onboardingState.findUnique({ where: { workspaceId } });
    if (existing) return existing;
    const completed = stepsWithData(await this.facts(workspaceId));
    return this.prisma.onboardingState.upsert({
      where: { workspaceId },
      create: {
        workspaceId,
        completed,
        skipped: [],
        review: true,
        currentStep: ONBOARDING_STEPS.find((step) => !completed.includes(step)) ?? "golive",
      },
      update: {},
    });
  }

  private async facts(workspaceId: string): Promise<StepFacts> {
    const [workspace, activeAgents, fallbackAgents, listings, numbers, sources] = await Promise.all([
      this.prisma.workspace.findUnique({
        where: { id: workspaceId },
        select: {
          areas: true,
          faqs: true,
          liveSince: true,
          managerPhone: true,
          approverPhone: true,
          licenceNumber: true,
          licenceDeferred: true,
          billingStatus: true,
        },
      }),
      this.prisma.agent.count({ where: { workspaceId, active: true } }),
      this.prisma.agent.count({ where: { workspaceId, active: true, isFallback: true } }),
      this.prisma.listing.count({ where: { workspaceId } }),
      this.prisma.whatsAppConnection.findMany({
        where: { workspaceId },
        select: { isPrimary: true, connectedAt: true, tokenExpiresAt: true, tokenIsValid: true, tokenInvalid: true, tokenCheckedAt: true },
      }),
      this.prisma.knowledgeSource.findMany({ where: { workspaceId }, select: { status: true } }),
    ]);
    if (!workspace) throw new NotFoundException("Workspace not found");
    const connection = primaryConnection(numbers);
    const health = tokenHealth({
      connected: Boolean(connection),
      expiresAt: connection?.tokenExpiresAt ?? null,
      isValid: connection?.tokenInvalid ? false : connection?.tokenIsValid,
      checkedAt: connection?.tokenCheckedAt ?? null,
    });
    return {
      areas: Array.isArray(workspace.areas) ? workspace.areas.length : 0,
      licence: Boolean(workspace.licenceNumber?.trim()) || workspace.licenceDeferred === true,
      faqs: Array.isArray(workspace.faqs) ? workspace.faqs.length : 0,
      readySources: sources.filter((source) => source.status === "ready").length,
      failedSources: sources.filter((source) => source.status === "error").length,
      sourceCount: sources.length,
      live: workspace.liveSince != null,
      activeAgents,
      fallbackAgents,
      managerPhone: Boolean(workspace.managerPhone?.trim()),
      approverPhone: Boolean(workspace.approverPhone?.trim()),
      listings,
      whatsappReady: health === "ok" || health === "expiring",
      billingStatus: workspace.billingStatus ?? null,
      billingStarted: !productMode() || billingStarted(workspace.billingStatus),
    };
  }
}

function knownStep(value: unknown, field: string): OnboardingStep {
  if (!isOnboardingStep(value)) {
    throw new BadRequestException({ code: "unknown_step", field, message: "Unknown onboarding step" });
  }
  return value;
}

/** The first step after `from` that is still open, else the first open step, else go-live. */
function nextStep(from: OnboardingStep, completed: OnboardingStep[], skipped: OnboardingStep[]): OnboardingStep {
  const closed = new Set([...completed, ...skipped]);
  const index = ONBOARDING_STEPS.indexOf(from);
  const later = ONBOARDING_STEPS.slice(index + 1).find((step) => !closed.has(step));
  return later ?? ONBOARDING_STEPS.find((step) => !closed.has(step)) ?? "golive";
}

/** Legacy review rows: an old pilot has no licence column yet, so areas alone tick the profile. */
export function stepsWithData(facts: StepFacts): OnboardingStep[] {
  return ONBOARDING_STEPS.filter((step) => {
    if (step === "profile") return facts.areas > 0;
    if (step === "team") return facts.activeAgents > 0;
    if (step === "listings") return facts.listings > 0;
    if (step === "knowledge") return productMode() ? (facts.readySources ?? 0) > 0 : facts.faqs > 0;
    if (step === "whatsapp") return facts.whatsappReady;
    if (step === "billing") return facts.billingStarted;
    if (step === "golive") return facts.live;
    return false;
  });
}

/** Active listings with no permit number or a permit that expired before `today` (YYYY-MM-DD). */
export function countMissingPermits(
  listings: ReadonlyArray<{ permitNumber: string | null; permitExpiresOn: Date | string | null }>,
  today = new Date().toISOString().slice(0, 10),
): number {
  return listings.filter((listing) => !permitValid(listing, today)).length;
}

export function stepFailure(step: OnboardingStep, facts: StepFacts): StepFailure | null {
  switch (step) {
    case "profile":
      if (facts.areas === 0) return { code: "area_required", field: "areas", message: "Add at least one area" };
      if (!facts.licence) {
        return { code: "licence_required", field: "licenceNumber", message: "Add the RERA / ORN licence, or confirm you will add it before go-live" };
      }
      return null;
    case "team":
      if (facts.activeAgents === 0) return { code: "agent_required", field: "agents", message: "Add at least one active agent" };
      if (facts.fallbackAgents === 0) return { code: "fallback_required", field: "fallback", message: "Choose a fallback agent" };
      if (!facts.managerPhone) return { code: "manager_phone_required", field: "managerPhone", message: "Add the manager's WhatsApp number" };
      if (!facts.approverPhone) return { code: "approver_phone_required", field: "approverPhone", message: "Add the approver's WhatsApp number" };
      return null;
    case "listings":
      return facts.listings > 0 ? null : { code: "listing_required", field: "listings", message: "Add at least one listing, or skip this step" };
    case "knowledge":
      if (!productMode()) {
        return facts.faqs > 0 ? null : { code: "knowledge_required", field: "faqs", message: "Save at least one answer, or skip this step" };
      }
      if ((facts.readySources ?? 0) > 0) return null;
      if ((facts.failedSources ?? 0) > 0) {
        return { code: "knowledge_failed", field: "knowledge", message: "A document failed to read. Retry it, or skip this step" };
      }
      if ((facts.sourceCount ?? 0) > 0 || facts.faqs > 0) {
        return { code: "knowledge_pending", field: "knowledge", message: "Wait until a document is ready, or skip this step" };
      }
      return { code: "knowledge_required", field: "faqs", message: "Save at least one answer, or skip this step" };
    case "whatsapp":
      return facts.whatsappReady ? null : { code: "whatsapp_required", field: "whatsapp", message: "Connect a WhatsApp number" };
    case "billing":
      return facts.billingStarted ? null : { code: "trial_required", field: "billing", message: "Subscribe to a plan and add a card. Nothing is charged for 7 days." };
    default:
      return { code: "step_unavailable", field: null, message: "This step is not available yet" };
  }
}
