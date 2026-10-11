import { Controller, Get, Header, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { adminCan } from "@sabbaq/core";
import { PrismaService } from "../common/prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { killOn, type FlagStore } from "./flags";

const STALE_MS = 36 * 60 * 60 * 1000;

@Controller("admin")
@UseGuards(AdminSessionGuard)
export class AdminOverviewController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("overview")
  @Header("Cache-Control", "no-store")
  @AdminPerm("overview.read")
  async overview(@Req() req: Request & { adminActor?: AdminActor }) {
    const latest = await this.prisma.platformDay.findFirst({ orderBy: { day: "desc" } });
    const store = this.prisma as unknown as FlagStore;
    const kills = {
      "kill.sends": await killOn(store, "kill.sends"),
      "kill.llm": await killOn(store, "kill.llm"),
      "kill.checkout": await killOn(store, "kill.checkout"),
    };
    const stale = !latest || Date.now() - new Date(latest.day).getTime() > STALE_MS;
    const canKill = adminCan(req.adminActor?.role ?? "", "kill.write");
    const latestEval = this.prisma.evalRun?.findFirst ? await this.prisma.evalRun.findFirst({ orderBy: { createdAt: "desc" } }) : null;
    return {
      ok: true as const,
      rollup: latest,
      stale,
      empty: !latest,
      kills,
      evalFailed: latestEval?.failed ?? 0,
      ...(canKill ? { killUrl: "/v1/admin/kill" } : {}),
    };
  }
}
