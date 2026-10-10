import { BadRequestException, Body, Controller, Get, Header, NotFoundException, Param, Patch, Query, Req, UseGuards } from "@nestjs/common";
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
} from "../admin-demo";
import { AuditLog } from "../audit";
import { PrismaService } from "../prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { maskLeadPhone } from "./support";

@Controller("admin/demo-requests")
@UseGuards(AdminSessionGuard)
export class AdminSalesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLog,
  ) {}

  @Get()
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
