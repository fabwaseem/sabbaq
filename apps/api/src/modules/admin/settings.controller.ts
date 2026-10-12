import { BadRequestException, Body, Controller, Get, Header, Optional, Put, Req, UseGuards } from "@nestjs/common";
import { PLAN_LIMITS, PLAN_PRICES } from "@sabbaq/core";
import type { Request } from "express";
import { AuditLog } from "../common/audit";
import { PrismaService } from "../common/prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { SETTING_KEYS, keywordList, parseSettings, readSettingMap, settingsAuditValue } from "./platform-defaults";

@Controller("admin/settings")
@UseGuards(AdminSessionGuard)
export class AdminSettingsController {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly audit?: AuditLog,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @AdminPerm("settings.write")
  async list() {
    const saved = await readSettingMap(this.prisma);
    const settings = Object.fromEntries(SETTING_KEYS.map((key) => [key, saved[key] ?? null]));
    return { ok: true as const, settings, plans: PLAN_LIMITS, prices: PLAN_PRICES };
  }

  @Put()
  @Header("Cache-Control", "no-store")
  @AdminPerm("settings.write")
  async save(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: unknown) {
    const parsed = parseSettings(body);
    if (!parsed.ok) throw new BadRequestException({ ok: false, error: parsed.error });
    const actor = req.adminActor?.email ?? "";
    for (const entry of parsed.entries) {
      await this.prisma.platformSetting.upsert({
        where: { key: entry.key },
        update: { value: entry.value, updatedBy: actor },
        create: { key: entry.key, value: entry.value, updatedBy: actor },
      });
      await this.audit?.record({
        actorEmail: actor,
        action: "settings.put",
        targetId: entry.key,
        meta: { key: entry.key, value: entry.key.endsWith("list") ? String(keywordList(entry.value).length) : settingsAuditValue(entry.value) },
      });
    }
    return { ok: true as const };
  }
}
