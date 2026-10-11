import { BadRequestException, ConflictException, Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { killOn, type FlagStore } from "./admin/flags";
import { readSettingMap, trialLengthDays } from "./admin/platform-defaults";
import type { Prisma } from "./generated/prisma/client";
import {
  FOUNDING_LOCK_MONTHS,
  OVERAGE_BLOCK_PRICE,
  PAID_PLANS,
  PAST_DUE_GRACE_DAYS,
  PLAN_LIMITS,
  addMonths,
  conversationAllowance,
  contactStart,
  dayKey,
  foundingSignupOpen,
  foundingSpotsLeft,
  isPortalSource,
  PORTAL_INTRO_TEMPLATE,
  isBillingInterval,
  isPaidPlan,
  median,
  monthBounds,
  planLimits,
  planPrice,
  previousMonthLabel,
  selectOutcomeLeads,
  trialDaysLeft,
  trialConversationSoft,
  trialDraftGraceOver,
  usageThresholdsReached,
  workspacePlanLimits,
  type BillingInterval,
  type OutcomeLead,
  type OutcomeQuery,
  type PaidPlan,
  type PlanLimits,
} from "@sabbaq/core";
import type { AuditInput, AuditStore } from "./audit";
import { paddleConfig, planForPrice } from "./config";
import { billingStatusAudit, projectBillingTransaction, saveBillingTransaction } from "./admin/billing-transactions";
import { appOrigin, deliverAuthMail, mailConfigured, usageNoticeMail } from "./mailer";
import { PaddleClient, PaddleError } from "./paddle";
import { paddleFacts, type PaddleEvent, type PaddleFacts } from "./paddle-webhook";
import { isUniqueViolation } from "./prisma-errors";
import type { PrismaService } from "./prisma.service";
import { withSystemScope, withWorkspace } from "./workspace-scope";

export interface BillingSummary {
  plan: string | null;
  status: string | null;
  paidUntil: string | null;
  trialEndsAt: string | null;
  trialDaysLeft: number | null;
  shadowForced: boolean;
  limits: PlanLimits;
  founding: boolean;
  /** Paddle checkout is off until the seller account and legal pages are approved. */
  checkoutEnabled: boolean;
  /** What Paddle.js needs to open the overlay. Null while checkout is off. */
  checkout: { clientToken: string; environment: "sandbox" | "production" } | null;
  /** YYYY-MM in the workspace timezone that `usage` counts. */
  month: string;
  /** Distinct leads who wrote in on WhatsApp this month. Test and system threads excluded. */
  usage: number;
  /** Included lead conversations a month. Null for custom (enterprise). */
  cap: number | null;
  overageBlocks: number;
  /** `10 - count(FoundingSpot)` while the offer runs, else 0. */
  foundingSpotsLeft: number;
  /** The owner can open the Paddle portal (there is a Paddle customer and an API key). */
  portal: boolean;
  /** past_due: when it started, so the page can say how long the grace lasts. */
  pastDueSince: string | null;
  /** First-month guarantee claims go to this address. */
  guaranteeEmail: string;
}

export interface UsageMeter {
  month: string;
  usage: number;
  cap: number | null;
  overageBlocks: number;
}

export interface CheckoutSession {
  transactionId: string;
  plan: PaidPlan;
  interval: BillingInterval;
  price: { aed: number; usd: number };
  clientToken: string;
  environment: "sandbox" | "production";
  successUrl: string;
}

const BILLING_SELECT = {
  plan: true,
  billingStatus: true,
  paidUntil: true,
  trialEndsAt: true,
  shadowForced: true,
  founding: true,
  timezone: true,
  paddleCustomerId: true,
  pastDueSince: true,
} as const;

type BillingRow = {
  plan: string | null;
  billingStatus: string | null;
  paidUntil: Date | null;
  trialEndsAt: Date | null;
  shadowForced: boolean;
  founding: boolean;
  timezone: string;
  paddleCustomerId?: string | null;
  pastDueSince?: Date | null;
};

const DEFAULT_TIMEZONE = "Asia/Dubai";
/** A Paddle refusal is retried by the daily pass this many times before it waits for a person. */
const OVERAGE_MAX_ATTEMPTS = 5;
/** Statuses that pay for the month just closed, so its overage is billed. */
const OVERAGE_STATUSES = ["active", "past_due"];
/** Statuses whose usage is metered for notices. */
const METERED_STATUSES = ["trialing", "active", "past_due"];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** pg_advisory_xact_lock key space for guarantee refund records (founding spots use 727001). */
const REFUND_LOCK_KEY = 727002;

export interface GuaranteeRefund {
  id: string;
  createdAt: string;
  actorEmail: string;
  workspaceId: string | null;
  adjustmentId: string | null;
  month: string | null;
  medianMs: number | null;
}

const PADDLE_SELECT = {
  id: true,
  billingStatus: true,
  paidUntil: true,
  pastDueSince: true,
  paddleCustomerId: true,
  paddleSubscriptionId: true,
} as const;

type PaddleWorkspace = {
  id: string;
  billingStatus: string | null;
  paidUntil: Date | null;
  pastDueSince?: Date | null;
  paddleCustomerId: string | null;
  paddleSubscriptionId: string | null;
};

/** pg_advisory_xact_lock(int, int) for founding spots. Distinct from the scheduler's pair. */
const FOUNDING_LOCK_KEY_1 = 727_001;
const FOUNDING_LOCK_KEY_2 = 10;

type PaddleTarget = "active" | "trialing" | "past_due" | "paused" | "canceled";

export type PaddleOutcome =
  | { applied: true; workspaceId: string; status: PaddleTarget | "overage_linked" }
  | { applied: false; reason: "ignored_type" | "no_subscription" | "ignored_status" | "no_workspace" | "other_subscription" | "stale"; workspaceId?: string };

function paddleTarget(status: string | null): PaddleTarget | null {
  return status === "active" || status === "trialing" || status === "past_due" || status === "paused" || status === "canceled" ? status : null;
}

/** Plan, trial, and checkout. Webhooks (not the return URL) are what mark a workspace paid. */
export class BillingService {
  private readonly log = new Logger(BillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly paddle?: PaddleClient,
  ) {}

  async summary(workspaceId: string, now = new Date()): Promise<BillingSummary> {
    return await this.withMeter(workspaceId, await this.row(workspaceId), now);
  }

  /** Monthly lead count for the desk and admin. Missing workspaces return an empty meter. */
  async usageForWorkspace(workspaceId: string, now = new Date()): Promise<UsageMeter | null> {
    const row = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { plan: true, billingStatus: true, founding: true, timezone: true },
    });
    if (!row) return null;
    return await this.usage(workspaceId, row.plan, row.timezone || DEFAULT_TIMEZONE, now, undefined, {
      founding: row.founding === true,
      billingStatus: row.billingStatus,
    });
  }

  private async withMeter(workspaceId: string, row: BillingRow, now: Date): Promise<BillingSummary> {
    return {
      ...present(row, now),
      ...(await this.usage(workspaceId, row.plan, row.timezone, now, undefined, row)),
      foundingSpotsLeft: foundingSpotsLeft(await this.foundingTaken(), now),
    };
  }

  /** Admin console: the month's live median and what has already been refunded. Reads only. */
  async guaranteeReport(workspaceId: string, month: string) {
    return await withSystemScope(async () => {
      const ws = await this.prisma.workspace.findUnique({
        where: { id: workspaceId },
        select: { id: true, slug: true, brandName: true, plan: true, billingStatus: true, liveSince: true, timezone: true },
      });
      if (!ws) throw new NotFoundException({ ok: false, message: "Workspace not found" });
      const timeZone = ws.timezone || DEFAULT_TIMEZONE;
      const query = guaranteeQuery(month, timeZone, ws.liveSince ?? null);
      const window = { gte: query.from!, lte: query.to! };
      const rows = await this.prisma.conversation.findMany({
        where: {
          workspaceId,
          channel: "whatsapp",
          isTest: false,
          systemThread: false,
          OR: [{ firstInboundAt: window }, { sourceReceivedAt: window }],
        },
        select: {
          status: true,
          channel: true,
          source: true,
          createdAt: true,
          firstInboundAt: true,
          firstReplyAt: true,
          sourceReceivedAt: true,
        },
      });
      const introTemplateApproved = await this.introTemplateApproved(workspaceId);
      const leads: OutcomeLead[] = rows.map((row) => ({
        status: row.status,
        channel: row.channel,
        isTest: false,
        systemThread: false,
        createdAt: row.createdAt,
        firstInboundAt: row.firstInboundAt,
        firstReplyAt: row.firstReplyAt,
        contactStartedAt: row.sourceReceivedAt,
        source: row.source,
        handedOffAt: null,
        agentAckAt: null,
        slaAlerted: false,
        viewingRequested: false,
        viewingConfirmed: false,
        handoffReason: null,
        agentId: null,
        agentName: null,
      }));
      return {
        workspace: { id: ws.id, slug: ws.slug, brandName: ws.brandName, plan: ws.plan, billingStatus: ws.billingStatus, timezone: timeZone },
        ...guaranteeFacts(leads, month, timeZone, ws.liveSince ?? null, introTemplateApproved),
        refunds: await this.guaranteeRefunds(workspaceId),
      };
    });
  }

  async guaranteeRefunds(workspaceId?: string): Promise<GuaranteeRefund[]> {
    const rows = await withSystemScope(
      async () =>
        await this.prisma.auditEvent.findMany({
          where: { action: "billing.refund", ...(workspaceId ? { workspaceId } : {}) },
          orderBy: { createdAt: "desc" },
          take: 200,
          select: { id: true, createdAt: true, actorEmail: true, workspaceId: true, targetId: true, meta: true },
        }),
    );
    return rows.map((row) => {
      const meta = row.meta && typeof row.meta === "object" && !Array.isArray(row.meta) ? (row.meta as Record<string, unknown>) : {};
      return {
        id: row.id,
        createdAt: row.createdAt.toISOString(),
        actorEmail: row.actorEmail,
        workspaceId: row.workspaceId,
        adjustmentId: row.targetId,
        month: typeof meta.month === "string" ? meta.month : null,
        medianMs: typeof meta.medianMs === "number" ? meta.medianMs : null,
      };
    });
  }

  /**
   * Records a refund already made by hand in Paddle. One per workspace (the guarantee covers the first
   * paid month only) and one per adjustment id. Serialised so two clicks cannot both pass the check.
   */
  async recordGuaranteeRefund(
    input: { workspaceId: string; month: string; medianMs: number | null; adjustmentId: string },
    actorEmail: string,
    ip: string | null,
    audit: { record(input: AuditInput, store?: AuditStore): Promise<void> },
  ): Promise<GuaranteeRefund> {
    return await withSystemScope(async () => {
      const ws = await this.prisma.workspace.findUnique({ where: { id: input.workspaceId }, select: { id: true, slug: true } });
      if (!ws) throw new NotFoundException({ ok: false, message: "Workspace not found" });
      const run = async (db: Prisma.TransactionClient | PrismaService) => {
        if (typeof (db as { $queryRawUnsafe?: unknown }).$queryRawUnsafe === "function") {
          await db.$queryRawUnsafe(`SELECT pg_advisory_xact_lock(${REFUND_LOCK_KEY}, 0)::text AS locked`);
        }
        const existing = await db.auditEvent.findMany({
          where: { action: "billing.refund", OR: [{ workspaceId: ws.id }, { targetId: input.adjustmentId }] },
          select: { workspaceId: true, targetId: true },
        });
        if (existing.some((row) => row.targetId === input.adjustmentId)) {
          throw new ConflictException({ ok: false, message: "That adjustment id is already recorded" });
        }
        if (existing.some((row) => row.workspaceId === ws.id)) {
          throw new ConflictException({ ok: false, message: "This workspace already has a guarantee refund. It covers the first paid month only." });
        }
        await audit.record(
          {
            actorEmail,
            action: "billing.refund",
            workspaceId: ws.id,
            targetId: input.adjustmentId,
            ip,
            meta: { adjustmentId: input.adjustmentId, month: input.month, medianMs: input.medianMs, slug: ws.slug },
          },
          db,
        );
      };
      const transaction = (this.prisma as unknown as { $transaction?: unknown }).$transaction;
      if (typeof transaction === "function") await this.prisma.$transaction(async (tx) => await run(tx));
      else await run(this.prisma);
      const [row] = (await this.guaranteeRefunds(ws.id)).filter((refund) => refund.adjustmentId === input.adjustmentId);
      if (!row) throw new ServiceUnavailableException({ ok: false, message: "The refund was not stored" });
      return row;
    });
  }

  /** Email leads count toward the guarantee only after Meta approves the intro template. */
  private async introTemplateApproved(workspaceId: string): Promise<boolean> {
    const templates = (this.prisma as unknown as { whatsAppTemplate?: { findFirst?: unknown } }).whatsAppTemplate;
    if (typeof templates?.findFirst !== "function") return false;
    const row = await this.prisma.whatsAppTemplate.findFirst({
      where: { workspaceId, name: PORTAL_INTRO_TEMPLATE, status: { equals: "APPROVED", mode: "insensitive" } },
      select: { id: true },
    });
    return Boolean(row);
  }

  private async foundingTaken(): Promise<number> {
    const spots = (this.prisma as unknown as { foundingSpot?: { count?: unknown } }).foundingSpot;
    if (typeof spots?.count !== "function") return 0;
    return await withSystemScope(async () => await this.prisma.foundingSpot.count());
  }

  /**
   * The commercial meter (doc 05), not CostEvent: distinct WhatsApp leads with at least one inbound
   * message in the calendar month, in the workspace timezone. A lead who writes twice counts once.
   */
  async usage(
    workspaceId: string,
    plan: string | null,
    timeZone: string,
    now = new Date(),
    month?: string,
    workspace?: { founding?: boolean | null; billingStatus?: string | null },
  ): Promise<UsageMeter> {
    const zone = timeZone?.trim() || DEFAULT_TIMEZONE;
    const label = month ?? dayKey(now, zone).slice(0, 7);
    const context = {
      plan,
      founding: workspace?.founding,
      billingStatus: workspace?.billingStatus ?? (plan === "trial" || plan === null ? "trialing" : "active"),
    };
    const conversations = (this.prisma as unknown as { conversation?: { count?: unknown } }).conversation;
    if (typeof conversations?.count !== "function") {
      const empty = conversationAllowance(0, context);
      return { month: label, usage: 0, cap: empty.cap, overageBlocks: empty.overageBlocks };
    }
    const { start, end } = monthBounds(label, zone);
    const used = await withWorkspace(
      workspaceId,
      async () =>
        await this.prisma.conversation.count({
          where: {
            workspaceId,
            channel: "whatsapp",
            isTest: false,
            systemThread: false,
            messages: { some: { audience: "lead", direction: "in", createdAt: { gte: start, lt: end } } },
          },
        }),
    );
    const allowance = conversationAllowance(used, context);
    return { month: label, usage: used, cap: allowance.cap, overageBlocks: allowance.overageBlocks };
  }

  /**
   * One email per threshold (80%, 100%) per month to the owners. The UsageNotice row is the claim;
   * it is removed again when mail is configured but nothing went out, so the next pass retries.
   */
  async runUsageNotices(now = new Date()): Promise<number> {
    if (!hasModels(this.prisma, ["workspace", "usageNotice", "conversation"])) return 0;
    const workspaces = await withSystemScope(
      async () =>
        await this.prisma.workspace.findMany({
          where: { billingStatus: { in: METERED_STATUSES } },
          select: { id: true, plan: true, timezone: true, brandName: true, billingStatus: true, founding: true },
        }),
    );
    let sent = 0;
    for (const workspace of workspaces) {
      try {
        const meter = await this.usage(workspace.id, workspace.plan, workspace.timezone, now, undefined, workspace);
        const trial = trialConversationSoft(workspace);
        for (const threshold of usageThresholdsReached(meter.usage, meter.cap, trial)) {
          const claimed = await withWorkspace(workspace.id, async () => {
            try {
              return await this.prisma.usageNotice.create({
                data: { workspaceId: workspace.id, month: meter.month, threshold, usage: meter.usage },
                select: { id: true },
              });
            } catch (error) {
              if (isUniqueViolation(error, "threshold") || isUniqueViolation(error, "month")) return null;
              throw error;
            }
          });
          if (!claimed) continue;
          const recipients = await this.ownerEmails(workspace.id);
          const mail = usageNoticeMail({
            brand: workspace.brandName,
            threshold,
            usage: meter.usage,
            cap: meter.cap ?? 0,
            trial: workspace.billingStatus === "trialing",
            link: `${appOrigin()}/billing`,
          });
          let delivered = 0;
          for (const to of recipients) {
            if ((await deliverAuthMail({ to, ...mail }, process.env, (line) => this.log.warn(line))).emailed) delivered++;
          }
          if (delivered > 0) sent++;
          else if (mailConfigured() && recipients.length > 0) {
            await withWorkspace(workspace.id, async () => await this.prisma.usageNotice.deleteMany({ where: { id: claimed.id } }));
          }
        }
      } catch (error) {
        this.log.warn(`Usage notice failed for workspace ${workspace.id}: ${errorText(error)}`);
      }
    }
    return sent;
  }

  /**
   * Bill the month that just closed. The BillingCharge insert is the claim, unique per workspace,
   * kind, and month, so two passes cannot both charge. A Paddle 4xx marks the row failed and the
   * next pass retries; a timeout or 5xx leaves it pending, because Paddle may have charged.
   */
  async runOverageCharges(now = new Date()): Promise<{ charged: number; failed: number }> {
    const outcome = { charged: 0, failed: 0 };
    const config = paddleConfig();
    if (!config.apiKey || !config.overagePrice) return outcome;
    if (!hasModels(this.prisma, ["workspace", "billingCharge", "conversation"])) return outcome;
    const workspaces = await withSystemScope(
      async () =>
        await this.prisma.workspace.findMany({
          where: { billingStatus: { in: OVERAGE_STATUSES }, paddleSubscriptionId: { not: null }, plan: { in: [...PAID_PLANS] } },
          select: { id: true, plan: true, timezone: true, paddleSubscriptionId: true },
        }),
    );
    const paddle = this.paddle ?? new PaddleClient(config);
    for (const workspace of workspaces) {
      const subscriptionId = workspace.paddleSubscriptionId;
      if (!subscriptionId) continue;
      try {
        const zone = workspace.timezone?.trim() || DEFAULT_TIMEZONE;
        const month = previousMonthLabel(dayKey(now, zone).slice(0, 7));
        const charge = await this.claimOverage(workspace.id, workspace.plan, zone, month, now);
        if (!charge) continue;
        try {
          await paddle.chargeSubscription(subscriptionId, { priceId: config.overagePrice, quantity: charge.blocks });
          await withWorkspace(workspace.id, async () =>
            await this.prisma.billingCharge.updateMany({
              where: { id: charge.id, status: "pending" },
              data: { status: "charged", chargedAt: now, error: null },
            }),
          );
          outcome.charged++;
          this.log.log(`Overage for ${workspace.id} ${month}: ${charge.blocks} block(s) charged`);
        } catch (error) {
          const refused = error instanceof PaddleError && error.status >= 400 && error.status < 500;
          await withWorkspace(workspace.id, async () =>
            await this.prisma.billingCharge.updateMany({
              where: { id: charge.id, status: "pending" },
              data: { ...(refused ? { status: "failed" } : {}), error: errorText(error).slice(0, 300) },
            }),
          );
          outcome.failed++;
          this.log.warn(`Overage charge for ${workspace.id} ${month} ${refused ? "refused" : "left pending (unknown outcome)"}: ${errorText(error)}`);
        }
      } catch (error) {
        this.log.warn(`Overage pass failed for workspace ${workspace.id}: ${errorText(error)}`);
      }
    }
    return outcome;
  }

  /** A pending charge row this pass owns, or null when there is nothing to bill or another pass has it. */
  private async claimOverage(
    workspaceId: string,
    plan: string | null,
    zone: string,
    month: string,
    now: Date,
  ): Promise<{ id: string; blocks: number } | null> {
    const meter = await this.usage(workspaceId, plan, zone, now, month);
    if (meter.overageBlocks <= 0 || meter.cap === null) return null;
    const { start, end } = monthBounds(month, zone);
    return await withWorkspace(workspaceId, async () => {
      try {
        const created = await this.prisma.billingCharge.create({
          data: {
            workspaceId,
            kind: "overage",
            month,
            periodStart: start,
            periodEnd: end,
            usage: meter.usage,
            cap: meter.cap!,
            blocks: meter.overageBlocks,
            amountUsd: Math.round(meter.overageBlocks * OVERAGE_BLOCK_PRICE.usd * 100) / 100,
            attempts: 1,
          },
          select: { id: true, blocks: true },
        });
        return created;
      } catch (error) {
        if (!isUniqueViolation(error, "month") && !isUniqueViolation(error, "kind")) throw error;
      }
      const existing = await this.prisma.billingCharge.findFirst({
        where: { workspaceId, kind: "overage", month },
        select: { id: true, blocks: true, status: true, attempts: true },
      });
      if (!existing || existing.status !== "failed" || existing.attempts >= OVERAGE_MAX_ATTEMPTS) return null;
      const retried = await this.prisma.billingCharge.updateMany({
        where: { id: existing.id, status: "failed", attempts: existing.attempts },
        data: { status: "pending", attempts: { increment: 1 } },
      });
      return retried.count === 1 ? { id: existing.id, blocks: existing.blocks } : null;
    });
  }

  private async ownerEmails(workspaceId: string): Promise<string[]> {
    const memberships = (this.prisma as unknown as { membership?: { findMany?: unknown } }).membership;
    if (typeof memberships?.findMany !== "function") return [];
    const rows = (await withSystemScope(
      async () =>
        await this.prisma.membership.findMany({
          where: { workspaceId, role: "owner" },
          select: { user: { select: { email: true } } },
        }),
    )) as Array<{ user: { email: string } | null }>;
    return [...new Set(rows.map((row) => normalizedEmail(row.user?.email)).filter((email): email is string => Boolean(email)))];
  }

  /**
   * "Start shadow trial". No card. A trial runs once per workspace: pressing it again while
   * trialing or paid returns the current state, and an ended trial cannot restart.
   */
  async startTrial(workspaceId: string, now = new Date()): Promise<BillingSummary> {
    const current = await this.row(workspaceId);
    if (current.billingStatus === "trialing" || current.billingStatus === "active") return await this.withMeter(workspaceId, current, now);
    if (current.billingStatus) {
      throw new ConflictException({ code: "trial_used", field: "billing", message: "The trial has already been used. Choose a plan to continue." });
    }
    const saved = await readSettingMap(this.prisma);
    const open = async (db: PrismaService) => {
      if (typeof db.$queryRawUnsafe === "function") {
        await db.$queryRawUnsafe("SELECT pg_advisory_xact_lock(727002, 11)::text AS locked");
      }
      const fresh = await db.workspace.findUnique({
        where: { id: workspaceId },
        select: { ...BILLING_SELECT, priceLockedUntil: true },
      });
      if (!fresh) throw new NotFoundException("Workspace not found");
      if (fresh.billingStatus === "trialing" || fresh.billingStatus === "active" || fresh.billingStatus) return;
      let founding = fresh.founding === true;
      if (!founding) {
        // The request is scoped to this workspace. The cap counts every founding row, so the read is system-scoped.
        const existing = await withSystemScope(
          async () => await db.workspace.findMany({ where: { founding: true }, select: { founding: true } }),
        );
        const taken = existing.filter((row) => row.founding === true).length;
        founding = foundingSignupOpen(taken, now);
      }
      const days = trialLengthDays({ founding, standard: saved["trial.days"], foundingDays: saved["trial.founding_days"] });
      const ends = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
      await db.workspace.updateMany({
        where: { id: workspaceId, billingStatus: null },
        data: {
          plan: "trial",
          billingStatus: "trialing",
          trialEndsAt: ends,
          paidUntil: ends,
          llmMonthlyCapUsd: PLAN_LIMITS.trial.llmMonthlyCapUsd,
          shadowMode: true,
          ...(founding ? { founding: true } : {}),
          ...(founding && !fresh.priceLockedUntil ? { priceLockedUntil: addMonths(now, FOUNDING_LOCK_MONTHS.month) } : {}),
        },
      });
    };
    if (typeof this.prisma.$transaction === "function") await this.prisma.$transaction(async (tx) => await open(tx as PrismaService));
    else await open(this.prisma);
    const after = await this.row(workspaceId);
    if (after.billingStatus !== "trialing" && after.billingStatus !== "active") {
      throw new ConflictException({ code: "trial_used", field: "billing", message: "The trial has already been used. Choose a plan to continue." });
    }
    return await this.withMeter(workspaceId, after, now);
  }

  /**
   * A Paddle transaction for the overlay. The server picks the price id from env; anything the
   * client sends besides `plan` and `interval` is ignored. Missing config is a 503, never a $0 checkout.
   */
  async checkout(workspaceId: string, body: { plan?: unknown; interval?: unknown }, callerEmail?: string | null): Promise<CheckoutSession> {
    const config = paddleConfig();
    const killed = await killOn(this.prisma as unknown as FlagStore, "kill.checkout");
    if (!config.checkoutEnabled || killed) {
      throw new ServiceUnavailableException({ code: "checkout_unavailable", message: "Paid plans are not open yet" });
    }
    const plan = typeof body?.plan === "string" ? body.plan.trim().toLowerCase() : "";
    const interval = body?.interval === undefined ? "month" : typeof body.interval === "string" ? body.interval.trim().toLowerCase() : "";
    if (!isPaidPlan(plan)) throw new BadRequestException({ code: "invalid_plan", field: "plan", message: "Choose Starter, Growth, or Scale" });
    if (!isBillingInterval(interval)) throw new BadRequestException({ code: "invalid_plan", field: "interval", message: "Choose monthly or annual" });
    const priceId = config.prices[plan][interval];
    if (!config.apiKey || !config.clientToken || !priceId) {
      this.log.error(`Checkout refused: Paddle ${!config.apiKey ? "API key" : !config.clientToken ? "client token" : `price for ${plan}/${interval}`} is not set`);
      throw new ServiceUnavailableException({ code: "checkout_unavailable", message: "Checkout is not configured" });
    }

    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { plan: true, billingStatus: true, paddleCustomerId: true, paddleSubscriptionId: true, brandName: true },
    });
    if (!workspace) throw new NotFoundException("Workspace not found");
    if (workspace.plan === "enterprise") {
      throw new ConflictException({ code: "enterprise_plan", message: "Enterprise is invoiced directly. Contact us to change it." });
    }
    if (workspace.paddleSubscriptionId && (workspace.billingStatus === "active" || workspace.billingStatus === "past_due" || workspace.billingStatus === "paused")) {
      throw new ConflictException({ code: "already_subscribed", message: "Change or cancel the plan from the billing portal" });
    }

    const paddle = this.paddle ?? new PaddleClient(config);
    try {
      const customerId = workspace.paddleCustomerId ?? (await this.linkCustomer(workspaceId, workspace.brandName, callerEmail, paddle));
      const transaction = await paddle.createTransaction({ priceId, customerId, customData: { workspaceId } });
      await this.prisma.paddleCheckout.create({ data: { transactionId: transaction.id, workspaceId } });
      return {
        transactionId: transaction.id,
        plan,
        interval,
        price: planPrice(plan, interval),
        clientToken: config.clientToken,
        environment: config.environment,
        successUrl: `${appOrigin()}/billing?checkout=return`,
      };
    } catch (error) {
      if (!(error instanceof PaddleError)) throw error;
      this.log.warn(`Paddle checkout failed for workspace ${workspaceId}: ${error.code} ${error.message}`);
      throw new ServiceUnavailableException({ code: "checkout_failed", message: "Paddle did not open a checkout. Try again in a minute." });
    }
  }

  /**
   * The doc 05 state machine, driven by a signature-checked Paddle event. The subscription's own
   * `status` decides the write, so created/activated/updated/resumed all converge. An event older
   * than the last one applied is skipped, because Paddle does not promise delivery order. Every
   * write is absolute (period end, not "+1 month"), so a replay changes nothing.
   */
  async applyPaddleEvent(event: PaddleEvent): Promise<PaddleOutcome> {
    await this.rememberTransaction(event);
    if (event.eventType === "transaction.completed") return await this.linkOverageTransaction(event);
    if (!event.eventType.startsWith("subscription.")) return { applied: false, reason: "ignored_type" };
    const facts = paddleFacts(event);
    if (!facts.subscriptionId) return { applied: false, reason: "no_subscription" };
    const target = paddleTarget(facts.status);
    if (!target) return { applied: false, reason: "ignored_status" };
    const workspace = await this.workspaceForPaddle(facts);
    if (!workspace) {
      this.log.warn(`Paddle ${event.eventType} ${event.eventId} matched no workspace (subscription ${facts.subscriptionId})`);
      return { applied: false, reason: "no_workspace" };
    }
    if (
      workspace.paddleSubscriptionId &&
      workspace.paddleSubscriptionId !== facts.subscriptionId &&
      (workspace.billingStatus === "active" || workspace.billingStatus === "past_due" || workspace.billingStatus === "paused")
    ) {
      this.log.warn(`Paddle ${facts.subscriptionId} ignored: workspace ${workspace.id} already runs ${workspace.paddleSubscriptionId}`);
      return { applied: false, reason: "other_subscription", workspaceId: workspace.id };
    }

    const data: Prisma.WorkspaceUpdateManyMutationInput = {
      paddleSubscriptionId: facts.subscriptionId,
      ...(facts.occurredAt ? { paddleEventAt: facts.occurredAt } : {}),
      ...(!workspace.paddleCustomerId && facts.customerId ? { paddleCustomerId: facts.customerId } : {}),
    };
    const at = facts.occurredAt ?? new Date();
    let priced: { id: string; plan: PaidPlan; interval: BillingInterval } | null = null;
    if (target === "active") {
      const config = paddleConfig();
      priced =
        facts.priceIds
          .map((id) => {
            const match = planForPrice(id, config);
            return match ? { id, ...match } : null;
          })
          .find((item) => item !== null) ?? null;
      if (!priced) throw new Error(`Paddle price ${facts.priceIds.join(",") || "(none)"} is not a configured plan`);
      Object.assign(data, {
        billingStatus: "active",
        plan: priced.plan,
        paddlePriceId: priced.id,
        paidUntil: facts.periodEnd ?? workspace.paidUntil,
        shadowForced: false,
        pastDueSince: null,
        llmMonthlyCapUsd: planLimits(priced.plan).llmMonthlyCapUsd,
      });
    } else if (target === "trialing") {
      data.billingStatus = "trialing";
    } else if (target === "past_due") {
      data.billingStatus = "past_due";
      if (workspace.billingStatus !== "past_due" || !workspace.pastDueSince) data.pastDueSince = at;
    } else {
      data.billingStatus = target;
      data.shadowForced = true;
      data.pastDueSince = null;
    }

    const where: Prisma.WorkspaceWhereInput = facts.occurredAt
      ? { id: workspace.id, OR: [{ paddleEventAt: null }, { paddleEventAt: { lte: facts.occurredAt } }] }
      : { id: workspace.id };
    const apply = async (db: PrismaService) => {
      const result = await db.workspace.updateMany({ where, data });
      if (result.count === 0 || !priced) return { count: result.count, spot: null as number | null };
      return { count: result.count, spot: await this.claimFoundingSpot(db, workspace.id, priced.interval, at) };
    };
    const result = await withWorkspace(workspace.id, async () =>
      typeof this.prisma.$transaction === "function"
        ? await this.prisma.$transaction(async (tx) => await apply(tx as unknown as PrismaService))
        : await apply(this.prisma),
    );
    if (result.count === 0) return { applied: false, reason: "stale", workspaceId: workspace.id };
    await this.noteStatusFlip(workspace.billingStatus, String(data.billingStatus ?? ""), workspace.id, facts.subscriptionId);
    this.log.log(
      `Paddle ${event.eventType} moved workspace ${workspace.id} to ${String(data.billingStatus)}${result.spot ? ` (founding spot ${result.spot})` : ""}`,
    );
    return { applied: true, workspaceId: workspace.id, status: target };
  }

  private async rememberTransaction(event: PaddleEvent): Promise<void> {
    const store = (this.prisma as unknown as { billingTransaction?: { findUnique?: unknown; create?: unknown } }).billingTransaction;
    if (typeof store?.findUnique !== "function" || typeof store.create !== "function") return;
    try {
      const projected = projectBillingTransaction(event, event.eventId, paddleConfig());
      if (!projected) return;
      const facts = paddleFacts(event);
      const workspace = await this.workspaceForPaddle(facts);
      await saveBillingTransaction(
        store as Parameters<typeof saveBillingTransaction>[0],
        projected,
        workspace?.id ?? null,
      );
    } catch {
      this.log.warn(`Paddle ${event.eventId} was not projected`);
    }
  }

  private async noteStatusFlip(previous: string | null, next: string, workspaceId: string, subscriptionId: string | null): Promise<void> {
    const action = billingStatusAudit(previous, next);
    const audit = (this.prisma as unknown as { auditEvent?: { create?: (args: unknown) => Promise<unknown> } }).auditEvent;
    if (!action || typeof audit?.create !== "function") return;
    try {
      await audit.create({
        data: { actorEmail: "paddle@getsabbaq.com", action, workspaceId, targetId: subscriptionId, meta: { status: next } },
      });
    } catch {
      this.log.warn(`Paddle status audit ${action} was not written for ${workspaceId}`);
    }
  }

  /**
   * Inside the activation transaction: take the next founding spot if one is left and the offer
   * has not closed. The advisory lock serialises concurrent activations, so two webhooks cannot
   * both take spot 10. A workspace keeps the spot it already has. Returns the spot number taken.
   */
  private async claimFoundingSpot(db: PrismaService, workspaceId: string, interval: BillingInterval, at: Date): Promise<number | null> {
    const spots = (db as unknown as { foundingSpot?: { count?: unknown } }).foundingSpot;
    if (typeof spots?.count !== "function") return null;
    if (foundingSpotsLeft(0, at) === 0) return null;
    const raw = db as unknown as { $queryRawUnsafe?: (query: string) => Promise<unknown> };
    if (typeof raw.$queryRawUnsafe === "function") {
      await raw.$queryRawUnsafe(`SELECT pg_advisory_xact_lock(${FOUNDING_LOCK_KEY_1}, ${FOUNDING_LOCK_KEY_2})::text AS locked`);
    }
    const existing = await db.foundingSpot.findUnique({ where: { workspaceId }, select: { number: true } });
    if (existing) return null;
    const taken = await db.foundingSpot.count();
    if (foundingSpotsLeft(taken, at) === 0) return null;
    const number = taken + 1;
    await db.foundingSpot.create({ data: { workspaceId, number, claimedAt: at } });
    await db.workspace.updateMany({
      where: { id: workspaceId },
      data: { founding: true, priceLockedUntil: addMonths(at, FOUNDING_LOCK_MONTHS[interval]) },
    });
    return number;
  }

  /**
   * Three days into `past_due`, shadow is forced. Until then the workspace keeps the shadow flag
   * it had, so a card retry does not pull a live brokerage offline the same hour.
   */
  async enforceDunning(now = new Date()): Promise<number> {
    const workspaces = this.prisma.workspace as { findMany?: unknown; updateMany?: unknown } | undefined;
    if (typeof workspaces?.findMany !== "function" || typeof workspaces.updateMany !== "function") return 0;
    const cutoff = new Date(now.getTime() - PAST_DUE_GRACE_DAYS * 24 * 60 * 60 * 1000);
    const due = await withSystemScope(
      async () =>
        await this.prisma.workspace.findMany({
          where: { billingStatus: "past_due", shadowForced: false, pastDueSince: { lte: cutoff } },
          select: { id: true },
        }),
    );
    let forced = 0;
    for (const { id } of due) {
      const result = await withWorkspace(
        id,
        async () =>
          await this.prisma.workspace.updateMany({
            where: { id, billingStatus: "past_due", shadowForced: false, pastDueSince: { lte: cutoff } },
            data: { shadowForced: true },
          }),
      );
      forced += result.count;
    }
    return forced;
  }

  /** A Paddle customer-portal link for this workspace's own customer: cancel, card, invoices. */
  async portal(workspaceId: string): Promise<{ url: string }> {
    const config = paddleConfig();
    if (!config.apiKey) throw new ServiceUnavailableException({ code: "portal_unavailable", message: "The billing portal is not configured" });
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { plan: true, paddleCustomerId: true, paddleSubscriptionId: true },
    });
    if (!workspace) throw new NotFoundException("Workspace not found");
    if (workspace.plan === "enterprise") {
      throw new ConflictException({ code: "enterprise_plan", message: "Enterprise is invoiced directly. Contact us to change it." });
    }
    if (!workspace.paddleCustomerId) {
      throw new ConflictException({ code: "no_billing_account", message: "Choose a plan first. The portal opens once you have paid." });
    }
    const paddle = this.paddle ?? new PaddleClient(config);
    try {
      return await paddle.createPortalSession(workspace.paddleCustomerId, workspace.paddleSubscriptionId ? [workspace.paddleSubscriptionId] : []);
    } catch (error) {
      if (!(error instanceof PaddleError)) throw error;
      this.log.warn(`Paddle portal failed for workspace ${workspaceId}: ${error.code} ${error.message}`);
      throw new ServiceUnavailableException({ code: "portal_failed", message: "Paddle did not open the portal. Try again in a minute." });
    }
  }

  /** An overage transaction carries no plan change. Its id goes on the charge row we already claimed. */
  private async linkOverageTransaction(event: PaddleEvent): Promise<PaddleOutcome> {
    const facts = paddleFacts(event);
    const overagePrice = paddleConfig().overagePrice;
    if (!facts.transactionId || !facts.subscriptionId || !overagePrice || !facts.priceIds.includes(overagePrice)) {
      return { applied: false, reason: "ignored_type" };
    }
    if (!hasModels(this.prisma, ["workspace", "billingCharge"])) return { applied: false, reason: "ignored_type" };
    const workspace = await withSystemScope(
      async () => await this.prisma.workspace.findFirst({ where: { paddleSubscriptionId: facts.subscriptionId }, select: { id: true } }),
    );
    if (!workspace) return { applied: false, reason: "no_workspace" };
    const linked = await withWorkspace(workspace.id, async () => {
      const already = await this.prisma.billingCharge.findFirst({ where: { paddleTransactionId: facts.transactionId }, select: { id: true } });
      if (already) return 0;
      const open = await this.prisma.billingCharge.findFirst({
        where: { workspaceId: workspace.id, kind: "overage", paddleTransactionId: null, status: { in: ["charged", "pending"] } },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (!open) return 0;
      const result = await this.prisma.billingCharge.updateMany({
        where: { id: open.id, paddleTransactionId: null },
        data: { paddleTransactionId: facts.transactionId, status: "charged", chargedAt: facts.occurredAt ?? new Date() },
      });
      return result.count;
    });
    if (!linked) return { applied: false, reason: "stale", workspaceId: workspace.id };
    return { applied: true, workspaceId: workspace.id, status: "overage_linked" };
  }

  /**
   * The subscription id once linked. A first payment matches the checkout row this server stored
   * for that transaction. `custom_data.workspaceId` is ignored. An existing Paddle customer still
   * matches the one workspace that already has that customer id.
   */
  private async workspaceForPaddle(facts: PaddleFacts): Promise<PaddleWorkspace | null> {
    return await withSystemScope(async () => {
      const linked = await this.prisma.workspace.findFirst({ where: { paddleSubscriptionId: facts.subscriptionId }, select: PADDLE_SELECT });
      if (linked) return linked;
      const checkedOut = await this.workspaceForCheckout(facts);
      if (checkedOut) return checkedOut;
      if (!facts.customerId) return null;
      const byCustomer = await this.prisma.workspace.findMany({ where: { paddleCustomerId: facts.customerId }, select: PADDLE_SELECT, take: 2 });
      return byCustomer.length === 1 ? byCustomer[0] : null;
    });
  }

  /** The workspace recorded when we created this Paddle transaction. Client-supplied ids are not read. */
  private async workspaceForCheckout(facts: PaddleFacts): Promise<PaddleWorkspace | null> {
    const store = this.prisma.paddleCheckout as { findUnique?: (args: unknown) => Promise<{ workspaceId?: string } | null> } | undefined;
    if (!facts.transactionId || typeof store?.findUnique !== "function") return null;
    const checkout = await store.findUnique({ where: { transactionId: facts.transactionId }, select: { workspaceId: true } });
    if (!checkout?.workspaceId) return null;
    const workspace = await this.prisma.workspace.findUnique({ where: { id: checkout.workspaceId }, select: PADDLE_SELECT });
    if (!workspace) return null;
    if (workspace.paddleCustomerId && facts.customerId && workspace.paddleCustomerId !== facts.customerId) {
      this.log.warn(`Paddle transaction ${facts.transactionId} refused: customer ${facts.customerId} does not match workspace ${workspace.id}`);
      return null;
    }
    return workspace;
  }

  /**
   * Daily: a trial past `trialEndsAt` forces shadow so replies stay drafts for TRIAL_DRAFT_GRACE_DAYS.
   * After that grace the trial is canceled. Data stays.
   * The guarded update means a checkout that landed meanwhile is never overwritten.
   */
  async expireTrials(now = new Date()): Promise<number> {
    const workspaces = this.prisma.workspace as { findMany?: unknown; updateMany?: unknown; findUnique?: unknown } | undefined;
    if (
      typeof workspaces?.findMany !== "function" ||
      typeof workspaces.updateMany !== "function" ||
      typeof workspaces.findUnique !== "function"
    ) {
      return 0;
    }
    const due = await withSystemScope(
      async () =>
        await this.prisma.workspace.findMany({
          where: { billingStatus: "trialing", trialEndsAt: { lte: now } },
          select: { id: true },
        }),
    );
    let changed = 0;
    for (const { id } of due) {
      const current = await withSystemScope(
        async () =>
          await this.prisma.workspace.findUnique({
            where: { id },
            select: { billingStatus: true, trialEndsAt: true, shadowForced: true },
          }),
      );
      if (!current || current.billingStatus !== "trialing") continue;
      const graceOver = trialDraftGraceOver(current.trialEndsAt, now);
      if (!graceOver && current.shadowForced) continue;
      const data = graceOver ? { billingStatus: "canceled" as const, shadowForced: true } : { shadowForced: true };
      const result = await withWorkspace(
        id,
        async () =>
          await this.prisma.workspace.updateMany({
            where: {
              id,
              billingStatus: "trialing",
              trialEndsAt: { lte: now },
              ...(graceOver ? {} : { shadowForced: false }),
            },
            data,
          }),
      );
      changed += result.count;
    }
    return changed;
  }

  /** The Paddle customer is the workspace owner, not whoever pressed the button (a superadmin, say). */
  private async linkCustomer(workspaceId: string, brand: string, callerEmail: string | null | undefined, paddle: PaddleClient): Promise<string> {
    const email = (await this.ownerEmail(workspaceId)) ?? normalizedEmail(callerEmail);
    if (!email) throw new BadRequestException({ code: "owner_email_required", message: "The workspace owner needs an email address" });
    const customerId = await paddle.createCustomer(email, brand);
    await this.prisma.workspace.updateMany({ where: { id: workspaceId, paddleCustomerId: null }, data: { paddleCustomerId: customerId } });
    const stored = await this.prisma.workspace.findUnique({ where: { id: workspaceId }, select: { paddleCustomerId: true } });
    return stored?.paddleCustomerId ?? customerId;
  }

  private async ownerEmail(workspaceId: string): Promise<string | null> {
    const memberships = (this.prisma as unknown as { membership?: { findMany?: unknown } }).membership;
    if (typeof memberships?.findMany !== "function") return null;
    const rows = (await withSystemScope(
      async () =>
        await this.prisma.membership.findMany({
          where: { workspaceId, role: "owner" },
          orderBy: { createdAt: "asc" },
          select: { user: { select: { email: true } } },
        }),
    )) as Array<{ user: { email: string } | null }>;
    for (const row of rows) {
      const email = normalizedEmail(row.user?.email);
      if (email) return email;
    }
    return null;
  }

  private async row(workspaceId: string): Promise<BillingRow> {
    const row = await this.prisma.workspace.findUnique({ where: { id: workspaceId }, select: BILLING_SELECT });
    if (!row) throw new NotFoundException("Workspace not found");
    return { ...row, shadowForced: row.shadowForced === true, founding: row.founding === true };
  }
}

function hasModels(prisma: PrismaService, models: string[]): boolean {
  const client = prisma as unknown as Record<string, Record<string, unknown> | undefined>;
  return models.every((model) => typeof client[model]?.findMany === "function" || typeof client[model]?.count === "function");
}

function errorText(error: unknown): string {
  return error instanceof Error && error.message ? error.message.slice(0, 200) : "error";
}

function normalizedEmail(value: string | null | undefined): string | null {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return EMAIL.test(email) ? email : null;
}

function present(row: BillingRow, now: Date): Omit<BillingSummary, keyof UsageMeter | "foundingSpotsLeft"> {
  const iso = (value: Date | null) => (value ? new Date(value).toISOString() : null);
  const config = paddleConfig();
  const checkoutEnabled = config.checkoutEnabled && Boolean(config.clientToken);
  return {
    plan: row.plan,
    status: row.billingStatus,
    paidUntil: iso(row.paidUntil),
    trialEndsAt: iso(row.trialEndsAt),
    trialDaysLeft: row.billingStatus === "trialing" ? trialDaysLeft(row.trialEndsAt, now) : null,
    shadowForced: row.shadowForced,
    limits: workspacePlanLimits(row),
    founding: row.founding,
    checkoutEnabled,
    checkout: checkoutEnabled ? { clientToken: config.clientToken, environment: config.environment } : null,
    portal: Boolean(config.apiKey && row.paddleCustomerId && row.plan !== "enterprise"),
    pastDueSince: row.billingStatus === "past_due" ? iso(row.pastDueSince ?? null) : null,
    guaranteeEmail: guaranteeEmail(),
  };
}

/** Where owners write to claim the first-month guarantee. There is no self-serve refund button. */
export function guaranteeEmail(): string {
  return normalizedEmail(process.env.BILLING_CONTACT_EMAIL) ?? "billing@getsabbaq.com";
}

export const GUARANTEE_MEDIAN_MS = 5 * 60 * 1000;
/** The published policy applies only to a month with at least this many handled leads. */
export const GUARANTEE_MIN_LEADS = 20;

function emailLead(lead: OutcomeLead): boolean {
  return Boolean(lead.contactStartedAt) || isPortalSource(lead.source);
}

/** Live WhatsApp leads whose first message landed inside the month, in the workspace timezone. */
export function guaranteeQuery(month: string, timeZone: string, liveSince: Date | null): OutcomeQuery {
  const bounds = monthBounds(month, timeZone);
  return { from: bounds.start, to: new Date(bounds.end.getTime() - 1), phase: "live", channel: "whatsapp", liveSince, timeZone };
}

export interface GuaranteeFacts {
  month: string;
  from: string;
  to: string;
  liveSince: string | null;
  leads: number;
  answered: number;
  unanswered: number;
  /** Strict median: an unanswered lead counts as the slowest. Null when there are no leads or the median lead was never answered. */
  medianFirstReplyMs: number | null;
  medianUnanswered: boolean;
  /** `refund`: median not under 5 minutes, and at least 20 leads. `keep`: under, or below the minimum. `no_live_leads`: none qualify. */
  verdict: "refund" | "keep" | "no_live_leads";
  /** False when the month has fewer than 20 handled leads. */
  applies: boolean;
}

/** The inputs you check by hand before refunding. Read-only: it never touches Paddle or the workspace. */
export function guaranteeFacts(
  leads: OutcomeLead[],
  month: string,
  timeZone: string,
  liveSince: Date | null,
  introTemplateApproved = false,
): GuaranteeFacts {
  const query = guaranteeQuery(month, timeZone, liveSince);
  const prepared = leads.flatMap((lead) => {
    const email = emailLead(lead);
    const whatsapp = Boolean(lead.firstInboundAt);
    if (email && !whatsapp && !introTemplateApproved) return [];
    const contactStartedAt = introTemplateApproved && email ? lead.contactStartedAt ?? null : null;
    return [{ ...lead, contactStartedAt }];
  });
  const selected = selectOutcomeLeads(prepared, query).filter((lead) => contactStart(lead));
  const replies = selected.map((lead) => {
    const start = contactStart(lead);
    if (!start || !lead.firstReplyAt) return Number.POSITIVE_INFINITY;
    return Math.max(0, lead.firstReplyAt.getTime() - start.getTime());
  });
  const answered = replies.filter(Number.isFinite).length;
  const middle = median(replies);
  const medianUnanswered = middle === Number.POSITIVE_INFINITY;
  const medianFirstReplyMs = middle === null || medianUnanswered ? null : Math.round(middle);
  const applies = selected.length >= GUARANTEE_MIN_LEADS;
  const slow = medianUnanswered || (middle ?? 0) >= GUARANTEE_MEDIAN_MS;
  return {
    month,
    from: query.from!.toISOString(),
    to: query.to!.toISOString(),
    liveSince: liveSince ? liveSince.toISOString() : null,
    leads: selected.length,
    answered,
    unanswered: selected.length - answered,
    medianFirstReplyMs,
    medianUnanswered,
    applies,
    verdict: selected.length === 0 ? "no_live_leads" : applies && slow ? "refund" : "keep",
  };
}
