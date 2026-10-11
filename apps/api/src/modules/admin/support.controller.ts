import { BadRequestException, ConflictException, Controller, Get, Header, NotFoundException, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { adminCan, serviceWindowIsOpen } from "@sabbaq/core";
import type { Request } from "express";
import { AuditLog } from "../common/audit";
import { PrismaService } from "../common/prisma.service";
import { killOn } from "./flags";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { isExactPhoneQuery, matchConversations, maskLeadPhone, normalPhone, piiAccessRow, presentConversations, presentThread, retryDecision, stripSensitive } from "./support";

@Controller("admin/support")
@UseGuards(AdminSessionGuard)
export class AdminSupportController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLog,
  ) {}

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
      select: { id: true, leadName: true, leadPhone: true, status: true, workspaceId: true, state: true, lastInboundAt: true },
    });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    const [messages, consent] = await Promise.all([
      this.prisma.message.findMany({
        where: { conversationId: id },
        orderBy: { createdAt: "asc" },
        take: 200,
        select: { id: true, direction: true, body: true, status: true, phone: true, meta: true },
      }),
      this.prisma.consentEvent.findFirst({
        where: { conversationId: id },
        orderBy: { createdAt: "desc" },
        select: { action: true },
      }),
    ]);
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
        windowOpen: serviceWindowIsOpen(row.lastInboundAt),
        consent: consent?.action ?? null,
      },
      ...presentThread({ messages, unmask }),
    };
  }

  @Post("messages/:id/retry")
  @Header("Cache-Control", "no-store")
  @AdminPerm("support.write")
  async retry(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    const message = await this.prisma.message.findUnique({
      where: { id },
      select: { id: true, status: true, conversation: { select: { lastInboundAt: true } } },
    });
    if (!message) throw new NotFoundException({ ok: false, error: "not_found" });
    const decision = retryDecision({
      status: message.status,
      windowOpen: serviceWindowIsOpen(message.conversation.lastInboundAt),
      sendsKilled: await killOn(this.prisma, "kill.sends"),
    });
    if (!decision.ok) throw new ConflictException({ ok: false, error: decision.error });
    await this.prisma.message.update({ where: { id }, data: { status: "queued" } });
    await this.audit.record({
      actorEmail: req.adminActor?.email ?? "",
      action: "message.retry",
      targetId: id,
      meta: { messageId: id },
    });
    return { ok: true as const, resent: true };
  }
}
