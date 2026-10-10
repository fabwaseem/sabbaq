import { BadRequestException, Body, Controller, Get, Header, Inject, Optional, Post, Query, Req, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { foundingSpotsLeft } from "@sabbaq/core";
import { parseGuaranteeQuery, parseRefund } from "../admin-console";
import { AuditLog } from "../audit";
import { paddleConfig } from "../config";
import { DeskService } from "../desk.service";
import { PrismaService } from "../prisma.service";
import { withSystemScope } from "../workspace-scope";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { presentBillingWorkspace, presentDunning } from "./billing-transactions";

@Controller("admin/billing")
@UseGuards(AdminSessionGuard)
export class AdminBillingController {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly audit?: AuditLog,
    @Optional() @Inject(DeskService) private readonly desk?: DeskService,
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
}
