import { BadRequestException, Controller, Get, Header, NotFoundException, Param, Query, Req, UseGuards } from "@nestjs/common";
import { adminCan } from "@sabbaq/core";
import type { Request } from "express";
import { PrismaService } from "../prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { isExactPhoneQuery, matchConversations, maskLeadPhone, normalPhone, piiAccessRow, presentConversations, presentThread, stripSensitive } from "./support";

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

  @Get("conversations/:id")
  @Header("Cache-Control", "no-store")
  @AdminPerm("support.read")
  async conversation(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string, @Query("reason") reason?: string) {
    const unmask = adminCan(req.adminActor?.role ?? "", "support.unmask");
    if (unmask && !reason?.trim()) throw new BadRequestException({ ok: false, error: "reason" });
    const row = await this.prisma.conversation.findUnique({
      where: { id },
      select: { id: true, leadName: true, leadPhone: true, status: true, workspaceId: true, state: true },
    });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    const messages = await this.prisma.message.findMany({
      where: { conversationId: id },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: { id: true, direction: true, body: true, status: true, phone: true, meta: true },
    });
    if (unmask) {
      await this.prisma.piiAccessLog.create({
        data: piiAccessRow({ actorEmail: req.adminActor?.email ?? "", conversationId: id, reason: reason ?? "" }),
      });
    }
    return {
      ok: true as const,
      conversation: {
        id: row.id,
        workspaceId: row.workspaceId,
        leadName: row.leadName,
        status: row.status,
        leadPhone: unmask ? row.leadPhone : maskLeadPhone(row.leadPhone),
        state: stripSensitive(row.state),
      },
      ...presentThread({ messages, unmask }),
    };
  }
}
