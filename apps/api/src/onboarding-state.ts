import { BadRequestException, NotFoundException } from "@nestjs/common";
import {
  ONBOARDING_STEPS,
  SKIPPABLE_STEPS,
  isOnboardingStep,
  onboardingSteps,
  onboardingView,
  tokenHealth,
  type OnboardingStep,
  type OnboardingView,
} from "@sabbaq/core";
import type { PrismaService } from "./prisma.service";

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
  live: boolean;
  activeAgents: number;
  fallbackAgents: number;
  managerPhone: boolean;
  approverPhone: boolean;
  listings: number;
  whatsappReady: boolean;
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
  constructor(private readonly prisma: PrismaService) {}

  async view(workspaceId: string): Promise<OnboardingView> {
    return onboardingView(await this.row(workspaceId));
  }

  async setCurrent(workspaceId: string, step: unknown): Promise<OnboardingView> {
    const target = knownStep(step, "currentStep");
    await this.row(workspaceId);
    const row = await this.prisma.onboardingState.update({ where: { workspaceId }, data: { currentStep: target } });
    return onboardingView(row);
  }

  async complete(workspaceId: string, step: unknown): Promise<OnboardingView> {
    const target = knownStep(step, "step");
    const row = await this.row(workspaceId);
    const failure = stepFailure(target, await this.facts(workspaceId));
    if (failure) throw new BadRequestException(failure);
    const completed = onboardingSteps([...row.completed, target]);
    const skipped = onboardingSteps(row.skipped).filter((item) => item !== target);
    const next = await this.prisma.onboardingState.update({
      where: { workspaceId },
      data: { completed, skipped, currentStep: nextStep(target, completed, skipped) },
    });
    return onboardingView(next);
  }

  async skip(workspaceId: string, step: unknown, options: { confirm?: boolean } = {}): Promise<OnboardingView> {
    const target = knownStep(step, "step");
    if (!SKIPPABLE_STEPS.has(target)) {
      throw new BadRequestException({ code: "step_required", field: null, message: "This step cannot be skipped" });
    }
    const row = await this.row(workspaceId);
    const completed = onboardingSteps(row.completed);
    if (completed.includes(target)) return onboardingView(row);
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
    const skipped = onboardingSteps([...row.skipped, target]);
    const next = await this.prisma.onboardingState.update({
      where: { workspaceId },
      data: { skipped, currentStep: nextStep(target, completed, skipped) },
    });
    return onboardingView(next);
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
    const [workspace, activeAgents, fallbackAgents, listings, connection] = await Promise.all([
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
        },
      }),
      this.prisma.agent.count({ where: { workspaceId, active: true } }),
      this.prisma.agent.count({ where: { workspaceId, active: true, isFallback: true } }),
      this.prisma.listing.count({ where: { workspaceId } }),
      this.prisma.whatsAppConnection.findUnique({
        where: { workspaceId },
        select: { tokenExpiresAt: true, tokenIsValid: true, tokenInvalid: true, tokenCheckedAt: true },
      }),
    ]);
    if (!workspace) throw new NotFoundException("Workspace not found");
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
      live: workspace.liveSince != null,
      activeAgents,
      fallbackAgents,
      managerPhone: Boolean(workspace.managerPhone?.trim()),
      approverPhone: Boolean(workspace.approverPhone?.trim()),
      listings,
      whatsappReady: health === "ok" || health === "expiring",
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
    if (step === "knowledge") return facts.faqs > 0;
    if (step === "whatsapp") return facts.whatsappReady;
    if (step === "golive") return facts.live;
    return false;
  });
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
      return facts.faqs > 0 ? null : { code: "knowledge_required", field: "faqs", message: "Save at least one answer, or skip this step" };
    case "whatsapp":
      return facts.whatsappReady ? null : { code: "whatsapp_required", field: "whatsapp", message: "Connect a WhatsApp number" };
    default:
      return { code: "step_unavailable", field: null, message: "This step is not available yet" };
  }
}
