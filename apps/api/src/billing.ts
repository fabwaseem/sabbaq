import { ConflictException, NotFoundException } from "@nestjs/common";
import { PLAN_LIMITS, planLimits, trialDaysLeft, trialEndFrom, type PlanLimits } from "@sabbaq/core";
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
  /** Paddle checkout is off until the seller account and legal pages are approved. */
  checkoutEnabled: boolean;
}

const BILLING_SELECT = {
  plan: true,
  billingStatus: true,
  paidUntil: true,
  trialEndsAt: true,
  shadowForced: true,
} as const;

type BillingRow = {
  plan: string | null;
  billingStatus: string | null;
  paidUntil: Date | null;
  trialEndsAt: Date | null;
  shadowForced: boolean;
};

/** Plan and trial state. No Paddle calls here; checkout and webhooks build on these columns. */
export class BillingService {
  constructor(private readonly prisma: PrismaService) {}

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

  private async row(workspaceId: string): Promise<BillingRow> {
    const row = await this.prisma.workspace.findUnique({ where: { id: workspaceId }, select: BILLING_SELECT });
    if (!row) throw new NotFoundException("Workspace not found");
    return { ...row, shadowForced: row.shadowForced === true };
  }
}

function present(row: BillingRow, now: Date): BillingSummary {
  const iso = (value: Date | null) => (value ? new Date(value).toISOString() : null);
  return {
    plan: row.plan,
    status: row.billingStatus,
    paidUntil: iso(row.paidUntil),
    trialEndsAt: iso(row.trialEndsAt),
    trialDaysLeft: row.billingStatus === "trialing" ? trialDaysLeft(row.trialEndsAt, now) : null,
    shadowForced: row.shadowForced,
    limits: planLimits(row.plan),
    checkoutEnabled: process.env.BILLING_CHECKOUT_ENABLED === "true",
  };
}
