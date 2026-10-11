import { BadRequestException, Body, ConflictException, Controller, Get, Header, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { AuditLog } from "../common/audit";
import { PrismaService } from "../common/prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { activeAnnouncement, announcementsOverlap, parseAnnouncement } from "./announce";

@Controller("admin")
@UseGuards(AdminSessionGuard)
export class AdminAnnounceController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLog,
  ) {}

  @Post("announcements")
  @Header("Cache-Control", "no-store")
  @AdminPerm("sales.write")
  async create(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: unknown) {
    const parsed = parseAnnouncement(body);
    if (!parsed.ok) throw new BadRequestException({ ok: false, error: parsed.error });
    const existing = await this.prisma.announcement.findMany();
    if (existing.some((row) => announcementsOverlap(row, parsed.value))) {
      throw new ConflictException({ ok: false, error: "overlap" });
    }
    const actor = req.adminActor?.email ?? "";
    const created = await this.prisma.announcement.create({ data: { ...parsed.value, createdBy: actor } });
    await this.audit.record({ actorEmail: actor, action: "comms.announce", targetId: created.id, meta: { locale: parsed.value.locale } });
    return { ok: true as const, id: created.id };
  }

  @Put("maintenance")
  @Header("Cache-Control", "no-store")
  @AdminPerm("kill.write")
  async maintenance(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: { enabled?: boolean; message?: string }) {
    const enabled = body.enabled === true;
    const actor = req.adminActor?.email ?? "";
    const message = (body.message ?? "").trim().slice(0, 200);
    await this.save("maintenance.dashboard", enabled ? "on" : "off", actor);
    await this.save("maintenance.message", message, actor);
    await this.audit.record({ actorEmail: actor, action: "flag.set", targetId: "maintenance.dashboard", meta: { key: "maintenance.dashboard", value: enabled ? "on" : "off" } });
    return { ok: true as const, enabled };
  }

  private async save(key: string, value: string, updatedBy: string) {
    await this.prisma.platformSetting.upsert({
      where: { key },
      update: { value, updatedBy },
      create: { key, value, updatedBy },
    });
  }
}

@Controller()
export class AnnouncementsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("announcements")
  @Header("Cache-Control", "no-store")
  async list(@Query("locale") locale?: string) {
    const rows = await this.prisma.announcement.findMany({ orderBy: { startsAt: "desc" }, take: 50 });
    const active = activeAnnouncement(rows, new Date(), locale === "ar" ? "ar" : "en");
    return { ok: true as const, announcement: active ? { body: active.body } : null };
  }

  @Get("maintenance")
  @Header("Cache-Control", "no-store")
  async maintenance() {
    const flag = await this.prisma.platformSetting.findUnique({ where: { key: "maintenance.dashboard" } });
    const message = await this.prisma.platformSetting.findUnique({ where: { key: "maintenance.message" } });
    return { ok: true as const, on: flag?.value === "on", message: message?.value ?? "" };
  }
}
