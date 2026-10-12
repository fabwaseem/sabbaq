import { BadRequestException, Body, Controller, Delete, Get, Header, NotFoundException, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { PrismaService } from "../common/prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { createSavedView, deleteSavedView, listSavedViews, parseSavedView, type SavedViewStore } from "./saved-views";

@Controller("admin/saved-views")
@UseGuards(AdminSessionGuard)
export class AdminSavedViewsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @AdminPerm("overview.read")
  async list(@Req() req: Request & { adminActor?: AdminActor }, @Query("resource") resource?: string) {
    const views = await listSavedViews(this.store, req.adminActor?.adminUserId ?? "", resource);
    return { ok: true as const, views };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  @AdminPerm("overview.read")
  async create(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: unknown) {
    const parsed = parseSavedView(body && typeof body === "object" ? (body as { resource?: unknown; name?: unknown; query?: unknown }) : {});
    if (!parsed.ok) throw new BadRequestException({ ok: false, error: "invalid" });
    const view = await createSavedView(this.store, req.adminActor?.adminUserId ?? "", parsed);
    return { ok: true as const, view };
  }

  @Delete(":id")
  @Header("Cache-Control", "no-store")
  @AdminPerm("overview.read")
  async remove(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    const result = await deleteSavedView(this.store, req.adminActor?.adminUserId ?? "", id);
    if (result === "missing") throw new NotFoundException({ ok: false, error: "not_found" });
    return { ok: true as const };
  }

  private get store(): SavedViewStore {
    return this.prisma as unknown as SavedViewStore;
  }
}
