import { BadRequestException, Body, Controller, Get, Header, NotFoundException, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { adminCan } from "@sabbaq/core";
import {
  demoDeskSelect,
  demoDeskWhere,
  isDemoDeskId,
  parseListQuery,
  parseUpdateBody,
  toDemoDeskItem,
  updateData,
  type DemoDeskRecord,
} from "./admin-demo";
import { AuditLog } from "../common/audit";
import { PrismaService } from "../common/prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { maskLeadPhone } from "./support";

@Controller("admin/demo-requests")
@UseGuards(AdminSessionGuard)
export class AdminSalesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLog,
  ) {}

  @Get("index")
  @Header("Cache-Control", "no-store")
  @AdminPerm("sales.read")
  async list(
    @Req() req: Request & { adminActor?: AdminActor },
    @Query("status") status?: string,
    @Query("q") q?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ) {
    const parsed = parseListQuery({ status, q, page, pageSize });
    if (!parsed.ok) throw new BadRequestException({ ok: false, errors: parsed.errors });
    const where = demoDeskWhere(parsed.value);
    const skip = (parsed.value.page - 1) * parsed.value.pageSize;
    const [rows, total] = await Promise.all([
      this.prisma.demoRequest.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: parsed.value.pageSize,
        select: { ...demoDeskSelect, utm: true },
      }),
      this.prisma.demoRequest.count({ where }),
    ]);
    return {
      ok: true as const,
      items: rows.map((row) => ({ ...presentDemo(toDemoDeskItem(row), req.adminActor?.role ?? ""), utm: row.utm ?? null })),
      page: parsed.value.page,
      pageSize: parsed.value.pageSize,
      total,
    };
  }

  @Patch(":id")
  @Header("Cache-Control", "no-store")
  @AdminPerm("sales.write")
  async update(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string, @Body() body: unknown) {
    if (!isDemoDeskId(id)) throw new BadRequestException({ ok: false, errors: { id: "invalid" } });
    const parsed = parseUpdateBody(body);
    if (!parsed.ok) throw new BadRequestException({ ok: false, errors: parsed.errors });
    const existing = await this.prisma.demoRequest.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new NotFoundException({ ok: false, error: "not_found" });
    const actor = req.adminActor?.email ?? "";
    const row = await this.prisma.demoRequest.update({
      where: { id },
      data: updateData(parsed.value, actor, new Date()),
      select: { ...demoDeskSelect, utm: true },
    });
    if (parsed.value.status) {
      await this.audit.record({ actorEmail: actor, action: "sales.status", targetId: id, meta: { status: parsed.value.status } });
    }
    if (parsed.value.notes !== undefined) {
      await this.audit.record({ actorEmail: actor, action: "sales.note", targetId: id, meta: { noted: true } });
    }
    return { ok: true as const, item: { ...presentDemo(toDemoDeskItem(row), req.adminActor?.role ?? ""), utm: row.utm ?? null } };
  }
}

export function presentDemo<T extends { whatsapp: string }>(item: T, role: string): T {
  if (adminCan(role, "support.unmask")) return item;
  return { ...item, whatsapp: maskLeadPhone(item.whatsapp) };
}

const FOLLOW_UP_MS = 7 * 86_400_000;

export function trialFollowUp(endsAt: Date | string | null, now = new Date()): boolean {
  if (!endsAt) return false;
  const ms = new Date(endsAt).getTime() - now.getTime();
  return ms >= 0 && ms <= FOLLOW_UP_MS;
}

@Controller("admin/sales")
@UseGuards(AdminSessionGuard)
export class AdminFollowUpsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLog,
  ) {}

  @Get("follow-ups")
  @Header("Cache-Control", "no-store")
  @AdminPerm("sales.read")
  async followUps() {
    const now = new Date();
    const until = new Date(now.getTime() + FOLLOW_UP_MS);
    const [trials, booked, tasks] = await Promise.all([
      this.prisma.workspace.findMany({
        where: { billingStatus: "trialing", trialEndsAt: { gte: now, lte: until } },
        select: { id: true, slug: true, brandName: true, trialEndsAt: true },
        take: 100,
      }),
      this.prisma.demoRequest.findMany({
        where: { status: "booked" },
        select: { id: true, name: true, brokerage: true },
        take: 100,
      }),
      this.prisma.salesTask.findMany({ where: { doneAt: null }, orderBy: { dueOn: "asc" }, take: 100 }),
    ]);
    return { ok: true as const, trials: trials.filter((row) => trialFollowUp(row.trialEndsAt, now)), booked, tasks };
  }

  @Post("tasks")
  @Header("Cache-Control", "no-store")
  @AdminPerm("sales.write")
  async create(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: { demoRequestId?: string; workspaceId?: string; dueOn?: string; note?: string }) {
    const dueOn = new Date(body.dueOn ?? "");
    if (Number.isNaN(dueOn.getTime())) throw new BadRequestException({ ok: false, error: "due" });
    const created = await this.prisma.salesTask.create({
      data: {
        demoRequestId: body.demoRequestId || null,
        workspaceId: body.workspaceId || null,
        dueOn,
        note: (body.note ?? "").trim().slice(0, 500),
        authorEmail: req.adminActor?.email ?? "",
      },
    });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "sales.task", targetId: created.id, meta: { taskId: created.id } });
    return { ok: true as const, id: created.id };
  }

  @Post("tasks/:id/done")
  @Header("Cache-Control", "no-store")
  @AdminPerm("sales.write")
  async done(@Param("id") id: string) {
    const existing = await this.prisma.salesTask.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new NotFoundException({ ok: false, error: "not_found" });
    const updated = await this.prisma.salesTask.update({ where: { id }, data: { doneAt: new Date() } });
    return { ok: true as const, doneAt: updated.doneAt };
  }
}
