import { BadRequestException, Body, Controller, Get, Header, Post, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { AuditLog } from "../common/audit";
import { PrismaService } from "../common/prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { KILL_KEYS, flagSetAudit, isKillKey, killOn, setFlag, type FlagStore } from "./flags";

@Controller("admin")
@UseGuards(AdminSessionGuard)
export class AdminFlagsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLog,
  ) {}

  @Get("flags")
  @Header("Cache-Control", "no-store")
  @AdminPerm("overview.read")
  async list() {
    const store = this.prisma as unknown as FlagStore;
    const kills = {
      "kill.sends": await killOn(store, "kill.sends"),
      "kill.llm": await killOn(store, "kill.llm"),
      "kill.checkout": await killOn(store, "kill.checkout"),
    };
    const flags = store.featureFlag ? await store.featureFlag.findMany({ where: {} }) : [];
    return { ok: true as const, kills, flags: flags.filter((row) => !isKillKey(row.key)) };
  }

  @Put("flags")
  @Header("Cache-Control", "no-store")
  @AdminPerm("flags.write")
  async put(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: unknown) {
    const parsed = parseFlag(body);
    if (!parsed) throw new BadRequestException({ ok: false, error: "invalid" });
    if (isKillKey(parsed.key)) throw new BadRequestException({ ok: false, error: "kill_reserved" });
    const actor = req.adminActor?.email ?? "";
    const row = await setFlag(this.prisma as unknown as FlagStore, { ...parsed, updatedBy: actor });
    await this.audit.record(flagSetAudit(actor, row.key, row.enabled));
    return { ok: true as const, flag: row };
  }

  @Post("kill")
  @Header("Cache-Control", "no-store")
  @AdminPerm("kill.write")
  async kill(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: unknown) {
    const parsed = parseFlag(body);
    if (!parsed || !isKillKey(parsed.key)) throw new BadRequestException({ ok: false, error: "invalid" });
    const actor = req.adminActor?.email ?? "";
    const row = await setFlag(this.prisma as unknown as FlagStore, { key: parsed.key, enabled: parsed.enabled, updatedBy: actor });
    await this.audit.record(flagSetAudit(actor, row.key, row.enabled));
    return { ok: true as const, kill: { key: parsed.key, enabled: row.enabled }, keys: KILL_KEYS };
  }
}

function parseFlag(body: unknown): { key: string; enabled: boolean; scope?: string; workspaceId?: string | null } | null {
  if (!body || typeof body !== "object") return null;
  const record = body as { key?: unknown; enabled?: unknown; scope?: unknown; workspaceId?: unknown };
  const key = typeof record.key === "string" ? record.key.trim() : "";
  if (!/^[a-z][a-z0-9._-]{0,60}$/.test(key) || typeof record.enabled !== "boolean") return null;
  const scope = record.scope === "workspace" ? "workspace" : "global";
  const workspaceId = typeof record.workspaceId === "string" ? record.workspaceId : null;
  return { key, enabled: record.enabled, scope, workspaceId };
}
