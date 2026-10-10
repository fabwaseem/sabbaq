import { Controller, Get, Header, UseGuards } from "@nestjs/common";
import { paddleConfig } from "../config";
import { PrismaService } from "../prisma.service";
import { withSystemScope } from "../workspace-scope";
import { AdminPerm, AdminSessionGuard } from "./admin-perm";
import { presentBillingWorkspace } from "./billing-transactions";

@Controller("admin/billing")
@UseGuards(AdminSessionGuard)
export class AdminBillingController {
  constructor(private readonly prisma: PrismaService) {}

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
}
