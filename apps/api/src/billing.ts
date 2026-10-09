import { BadRequestException, ConflictException, Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import {
  PLAN_LIMITS,
  isBillingInterval,
  isPaidPlan,
  planLimits,
  planPrice,
  trialDaysLeft,
  trialEndFrom,
  type BillingInterval,
  type PaidPlan,
  type PlanLimits,
} from "@sabbaq/core";
import { paddleConfig, planForPrice } from "./config";
import { appOrigin } from "./mailer";
import { PaddleClient, PaddleError } from "./paddle";
import { paddleFacts, type PaddleEvent, type PaddleFacts } from "./paddle-webhook";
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
} as const;

type BillingRow = {
  plan: string | null;
  billingStatus: string | null;
  paidUntil: Date | null;
  trialEndsAt: Date | null;
  shadowForced: boolean;
  founding: boolean;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PADDLE_SELECT = {
  id: true,
  billingStatus: true,
  paidUntil: true,
  paddleCustomerId: true,
  paddleSubscriptionId: true,
} as const;

type PaddleWorkspace = {
  id: string;
  billingStatus: string | null;
  paidUntil: Date | null;
  paddleCustomerId: string | null;
  paddleSubscriptionId: string | null;
};

type PaddleTarget = "active" | "trialing" | "past_due" | "paused" | "canceled";

export type PaddleOutcome =
  | { applied: true; workspaceId: string; status: PaddleTarget }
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
    return present(await this.row(workspaceId), now);
  }

  /**
   * "Start shadow trial". No card. A trial runs once per workspace: pressing it again while
   * trialing or paid returns the current state, and an ended trial cannot restart.
   */
  async startTrial(workspaceId: string, now = new Date()): Promise<BillingSummary> {
    const current = await this.row(workspaceId);
    if (current.billingStatus === "trialing" || current.billingStatus === "active") return present(current, now);
    if (current.billingStatus) {
      throw new ConflictException({ code: "trial_used", field: "billing", message: "The trial has already been used. Choose a plan to continue." });
    }
    const ends = trialEndFrom(now);
    const claimed = await this.prisma.workspace.updateMany({
      where: { id: workspaceId, billingStatus: null },
      data: {
        plan: "trial",
        billingStatus: "trialing",
        trialEndsAt: ends,
        paidUntil: ends,
        llmMonthlyCapUsd: PLAN_LIMITS.trial.llmMonthlyCapUsd,
        shadowMode: true,
      },
    });
    const after = await this.row(workspaceId);
    if (claimed.count === 0 && after.billingStatus !== "trialing" && after.billingStatus !== "active") {
      throw new ConflictException({ code: "trial_used", field: "billing", message: "The trial has already been used. Choose a plan to continue." });
    }
    return present(after, now);
  }

  /**
   * A Paddle transaction for the overlay. The server picks the price id from env; anything the
   * client sends besides `plan` and `interval` is ignored. Missing config is a 503, never a $0 checkout.
   */
  async checkout(workspaceId: string, body: { plan?: unknown; interval?: unknown }, callerEmail?: string | null): Promise<CheckoutSession> {
    const config = paddleConfig();
    if (!config.checkoutEnabled) {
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
    if (target === "active") {
      const config = paddleConfig();
      const priced = facts.priceIds.map((id) => ({ id, plan: planForPrice(id, config)?.plan })).find((item) => item.plan);
      if (!priced?.plan) throw new Error(`Paddle price ${facts.priceIds.join(",") || "(none)"} is not a configured plan`);
      Object.assign(data, {
        billingStatus: "active",
        plan: priced.plan,
        paddlePriceId: priced.id,
        paidUntil: facts.periodEnd ?? workspace.paidUntil,
        shadowForced: false,
        llmMonthlyCapUsd: planLimits(priced.plan).llmMonthlyCapUsd,
      });
    } else if (target === "trialing") {
      data.billingStatus = "trialing";
    } else if (target === "past_due") {
      data.billingStatus = "past_due";
    } else {
      data.billingStatus = target;
      data.shadowForced = true;
    }

    const where: Prisma.WorkspaceWhereInput = facts.occurredAt
      ? { id: workspace.id, OR: [{ paddleEventAt: null }, { paddleEventAt: { lte: facts.occurredAt } }] }
      : { id: workspace.id };
    const result = await withWorkspace(workspace.id, async () => await this.prisma.workspace.updateMany({ where, data }));
    if (result.count === 0) return { applied: false, reason: "stale", workspaceId: workspace.id };
    this.log.log(`Paddle ${event.eventType} moved workspace ${workspace.id} to ${String(data.billingStatus)}`);
    return { applied: true, workspaceId: workspace.id, status: target };
  }

  /**
   * The subscription id once linked. Before that, `custom_data.workspaceId` from checkout, trusted
   * only when that workspace has no Paddle customer yet or the same one as the event.
   */
  private async workspaceForPaddle(facts: PaddleFacts): Promise<PaddleWorkspace | null> {
    return await withSystemScope(async () => {
      const linked = await this.prisma.workspace.findFirst({ where: { paddleSubscriptionId: facts.subscriptionId }, select: PADDLE_SELECT });
      if (linked) return linked;
      if (facts.workspaceId) {
        const hinted = await this.prisma.workspace.findUnique({ where: { id: facts.workspaceId }, select: PADDLE_SELECT });
        if (hinted && (!hinted.paddleCustomerId || hinted.paddleCustomerId === facts.customerId)) return hinted;
        if (hinted) this.log.warn(`Paddle customData.workspaceId ${facts.workspaceId} refused: customer ${facts.customerId ?? "(none)"} does not match`);
        return null;
      }
      if (!facts.customerId) return null;
      const byCustomer = await this.prisma.workspace.findMany({ where: { paddleCustomerId: facts.customerId }, select: PADDLE_SELECT, take: 2 });
      return byCustomer.length === 1 ? byCustomer[0] : null;
    });
  }

  /**
   * Daily: a trial past `trialEndsAt` with no subscription becomes `canceled` and shadow is forced.
   * Data stays. The guarded update means a checkout that landed meanwhile is never overwritten.
   */
  async expireTrials(now = new Date()): Promise<number> {
    const workspaces = this.prisma.workspace as { findMany?: unknown; updateMany?: unknown } | undefined;
    if (typeof workspaces?.findMany !== "function" || typeof workspaces.updateMany !== "function") return 0;
    const due = await withSystemScope(
      async () =>
        await this.prisma.workspace.findMany({
          where: { billingStatus: "trialing", trialEndsAt: { lte: now } },
          select: { id: true },
        }),
    );
    let expired = 0;
    for (const { id } of due) {
      const result = await withWorkspace(
        id,
        async () =>
          await this.prisma.workspace.updateMany({
            where: { id, billingStatus: "trialing", trialEndsAt: { lte: now } },
            data: { billingStatus: "canceled", shadowForced: true },
          }),
      );
      expired += result.count;
    }
    return expired;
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

function normalizedEmail(value: string | null | undefined): string | null {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return EMAIL.test(email) ? email : null;
}

function present(row: BillingRow, now: Date): BillingSummary {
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
    limits: planLimits(row.plan),
    founding: row.founding,
    checkoutEnabled,
    checkout: checkoutEnabled ? { clientToken: config.clientToken, environment: config.environment } : null,
  };
}
