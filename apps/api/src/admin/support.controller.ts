import { Controller, Get, Header, Query, Req, UseGuards } from "@nestjs/common";
import { adminCan } from "@sabbaq/core";
import type { Request } from "express";
import { PrismaService } from "../prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { isExactPhoneQuery, matchConversations, normalPhone, presentConversations } from "./support";

@Controller("admin/support")
@UseGuards(AdminSessionGuard)
export class AdminSupportController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("conversations")
  @Header("Cache-Control", "no-store")
  @AdminPerm("support.read")
  async conversations(@Req() req: Request & { adminActor?: AdminActor }, @Query("q") q?: string) {
    const needle = q?.trim() ?? "";
    const rows = await this.prisma.conversation.findMany({
      where: isExactPhoneQuery(needle) ? { leadPhone: normalPhone(needle) } : undefined,
      orderBy: { updatedAt: "desc" },
      take: needle ? 200 : 50,
      select: { id: true, leadPhone: true, leadName: true, workspaceId: true, status: true },
    });
    const matched = matchConversations(rows, needle);
    return {
      ok: true as const,
      conversations: presentConversations(matched, adminCan(req.adminActor?.role ?? "", "support.unmask")),
    };
  }
}
