import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Header, Inject, NotFoundException, Optional, Param, Post, Query, Req, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { foundingSpotsLeft } from "@sabbaq/core";
import { parseGuaranteeQuery, parseRefund } from "./admin-console";
import { AuditLog } from "../common/audit";
import { paddleConfig } from "../common/config";
import { DeskService } from "../desk/desk.service";
import { PaddleClient } from "../billing/paddle";
import { PrismaService } from "../common/prisma.service";
import { withSystemScope } from "../workspace/workspace-scope";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { catalogRows, subscriptionMismatches, type RemoteSubscription } from "./billing-catalog";
import { presentBillingWorkspace, presentDunning } from "./billing-transactions";

@Controller("admin/billing")
@UseGuards(AdminSessionGuard)
export class AdminBillingController {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly audit?: AuditLog,
    @Optional() @Inject(DeskService) private readonly desk?: DeskService,
    @Optional() private readonly subscriptions?: { getSubscription(id: string): Promise<RemoteSubscription> },
  ) {}

  @Get("workspaces")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.read")
  async workspaces() {
    const config = paddleConfig();
    const rows = await withSystemScope(async () =>
      this.prisma.workspace.findMany({
        where: {
          OR: [{ plan: { not: null } }, { paddleCustomerId: { not: null } }, { paddleSubscriptionId: { not: null } }, { paddlePriceId: { not: null } }],
        },
        select: {
          id: true,
          slug: true,
          brandName: true,
          plan: true,
          billingStatus: true,
          paddlePriceId: true,
          paidUntil: true,
          pastDueSince: true,
          founding: true,
          priceLockedUntil: true,
        },
        orderBy: { brandName: "asc" },
        take: 200,
      }),
    );
    return { ok: true as const, workspaces: rows.map((row) => presentBillingWorkspace(row, config)) };
  }

  @Get("transactions")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.read")
  async transactions() {
    const rows = await this.prisma.billingTransaction.findMany({ orderBy: { occurredAt: "desc" }, take: 200 });
    return { ok: true as const, transactions: rows };
  }

  @Get("guarantee")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.read")
  async guarantee(@Query("workspaceId") workspaceId?: string, @Query("month") month?: string) {
    const parsed = parseGuaranteeQuery({ workspaceId, month });
    if (!parsed.ok) throw new BadRequestException({ ok: false, errors: parsed.errors });
    const guarantee = this.desk?.guarantee;
    if (!guarantee) throw new ServiceUnavailableException({ ok: false, error: "billing_unavailable" });
    return { ok: true as const, report: await guarantee.guaranteeReport(parsed.value.workspaceId, parsed.value.month) };
  }

  @Get("refunds")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.read")
  async refunds() {
    const guarantee = this.desk?.guarantee;
    if (!guarantee) throw new ServiceUnavailableException({ ok: false, error: "billing_unavailable" });
    return { ok: true as const, refunds: await guarantee.guaranteeRefunds() };
  }

  @Post("refunds")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.write")
  async recordRefund(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: unknown) {
    const parsed = parseRefund(body);
    if (!parsed.ok) throw new BadRequestException({ ok: false, errors: parsed.errors });
    const guarantee = this.desk?.guarantee;
    if (!guarantee || !this.audit) throw new ServiceUnavailableException({ ok: false, error: "billing_unavailable" });
    const refund = await guarantee.recordGuaranteeRefund(parsed.value, req.adminActor?.email ?? "", null, this.audit);
    return { ok: true as const, refund };
  }

  @Get("dunning")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.read")
  async dunning() {
    const rows = await this.prisma.workspace.findMany({
      where: { billingStatus: "past_due" },
      select: { id: true, slug: true, brandName: true, pastDueSince: true, shadowForced: true },
      orderBy: { pastDueSince: "asc" },
      take: 200,
    });
    return { ok: true as const, workspaces: rows.map((row) => presentDunning(row)) };
  }

  @Get("founding")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.read")
  async founding() {
    const spots = await this.prisma.foundingSpot.findMany({
      orderBy: { number: "asc" },
      include: { workspace: { select: { brandName: true, slug: true, priceLockedUntil: true } } },
    });
    return { ok: true as const, spotsLeft: foundingSpotsLeft(spots.length), spots };
  }

  @Get("catalog")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.read")
  catalog(@Req() req: Request & { adminActor?: AdminActor }) {
    return { ok: true as const, rows: catalogRows(paddleConfig(), req.adminActor?.role ?? "") };
  }

  @Post("charges/:id/retry")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.write")
  async retryCharge(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    const charge = await withSystemScope(async () =>
      this.prisma.billingCharge.findUnique({ where: { id }, select: { id: true, workspaceId: true, status: true } }),
    );
    if (!charge) throw new NotFoundException({ ok: false, error: "not_found" });
    if (charge.status !== "failed") throw new ConflictException({ ok: false, error: "not_failed" });
    await withSystemScope(async () =>
      this.prisma.billingCharge.updateMany({ where: { id, status: "failed" }, data: { status: "pending", attempts: { increment: 1 } } }),
    );
    await this.audit?.record({
      actorEmail: req.adminActor?.email ?? "",
      action: "billing.charge_retry",
      workspaceId: charge.workspaceId,
      targetId: id,
      meta: { chargeId: id },
    });
    return { ok: true as const, id };
  }

  @Post("reconcile")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.write")
  async reconcile(@Req() req: Request & { adminActor?: AdminActor }) {
    if (req.adminActor?.role !== "owner") throw new ForbiddenException({ ok: false, error: "forbidden" });
    const rows = await this.prisma.workspace.findMany({
      where: { paddleSubscriptionId: { not: null } },
      select: { id: true, billingStatus: true, paddlePriceId: true, paddleSubscriptionId: true },
    });
    const reader = this.subscriptions ?? (paddleConfig().apiKey ? new PaddleClient() : null);
    if (!reader) throw new ServiceUnavailableException({ ok: false, error: "paddle_unavailable" });
    const remote = new Map<string, RemoteSubscription>();
    for (const row of rows) {
      if (!row.paddleSubscriptionId) continue;
      remote.set(row.paddleSubscriptionId, await reader.getSubscription(row.paddleSubscriptionId));
    }
    const mismatches = subscriptionMismatches(rows, remote);
    await this.audit?.record({
      actorEmail: req.adminActor?.email ?? "",
      action: "billing.reconcile",
      meta: { count: mismatches.length },
    });
    return { ok: true as const, mismatches };
  }
}
