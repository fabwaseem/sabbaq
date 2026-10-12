import { Body, Controller, Header, Post, UseGuards } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { AdminPerm, AdminSessionGuard } from "./admin-perm";
import { buildRollup, dubaiDayBounds, type RollupSource } from "./rollup";

@Controller("admin/rollups")
@UseGuards(AdminSessionGuard)
export class AdminRollupController {
  constructor(private readonly prisma: PrismaService) {}

  @Post("run")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.write")
  async run(@Body() body: unknown) {
    const requested = typeof body === "object" && body && "day" in body && typeof (body as { day?: unknown }).day === "string" ? (body as { day: string }).day : "";
    const day = /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : dubaiYesterday();
    const source = await loadRollupSource(this.prisma, day);
    const row = buildRollup(day, source);
    const date = dubaiDayBounds(day).start;
    await this.prisma.$transaction(async (tx) => {
      await tx.workspaceDay.deleteMany({ where: { day: date } });
      await tx.platformDay.deleteMany({ where: { day: date } });
      await tx.platformDay.create({ data: { ...platformData(row), day: date } });
      if (row.workspaces.length > 0) {
        await tx.workspaceDay.createMany({
          data: row.workspaces.map((item) => ({ ...item, day: date })),
        });
      }
    });
    return { ok: true as const, day, leads: row.leads, mrrUsd: row.mrrUsd };
  }
}

function dubaiYesterday(now = new Date()): string {
  const dubai = new Date(now.getTime() + 4 * 60 * 60 * 1000);
  dubai.setUTCDate(dubai.getUTCDate() - 1);
  return dubai.toISOString().slice(0, 10);
}

function platformData(row: ReturnType<typeof buildRollup>) {
  const { workspaces: _workspaces, day: _day, ...rest } = row;
  return rest;
}

async function loadRollupSource(prisma: PrismaService, day: string): Promise<RollupSource> {
  const { start, end } = dubaiDayBounds(day);
  const [workspaces, users, conversations, messages, costs, audits] = await Promise.all([
    prisma.workspace.findMany({ select: { id: true, plan: true, billingStatus: true, founding: true, createdAt: true } }),
    prisma.user.findMany({ where: { createdAt: { gte: start, lt: end } }, select: { createdAt: true, superadmin: true } }),
    prisma.conversation.findMany({
      where: { firstInboundAt: { gte: start, lt: end } },
      select: { id: true, workspaceId: true, firstInboundAt: true, firstReplyAt: true, systemThread: true, isTest: true },
    }),
    prisma.message.findMany({
      where: { createdAt: { gte: start, lt: end } },
      select: { createdAt: true, direction: true, status: true, conversation: { select: { workspaceId: true } } },
    }),
    prisma.costEvent.findMany({ where: { createdAt: { gte: start, lt: end } }, select: { workspaceId: true, usd: true, createdAt: true } }),
    prisma.auditEvent.findMany({
      where: { createdAt: { gte: start, lt: end }, action: { in: ["billing.activated", "billing.canceled"] } },
      select: { action: true, workspaceId: true, createdAt: true },
    }),
  ]);
  return {
    workspaces: workspaces.map((row) => ({ id: row.id, plan: row.plan ?? "", billingStatus: row.billingStatus, founding: row.founding, createdAt: row.createdAt })),
    users,
    conversations,
    messages: messages.map((row) => ({ workspaceId: row.conversation.workspaceId, createdAt: row.createdAt, direction: row.direction, status: row.status })),
    costs,
    audits,
  };
}
