import { Controller, Get, Header, NotFoundException, Param, Post, Req, UseGuards } from "@nestjs/common";
import { adminCan } from "@sabbaq/core";
import type { Request } from "express";
import { PrismaService } from "../prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { presentNumber, refreshFromGraph } from "./whatsapp-admin";

@Controller("admin/whatsapp")
@UseGuards(AdminSessionGuard)
export class AdminWhatsappController {
  constructor(private readonly prisma: PrismaService) {}

  graph: (row: { wabaId: string }) => Promise<{ quality_rating?: string | null; messaging_limit_tier?: string | null; account_mode?: string | null }> = async () => ({});

  @Get("numbers")
  @Header("Cache-Control", "no-store")
  @AdminPerm("whatsapp.read")
  async numbers(@Req() req: Request & { adminActor?: AdminActor }) {
    const unmask = adminCan(req.adminActor?.role ?? "", "support.unmask");
    const rows = await this.prisma.whatsAppConnection.findMany({
      orderBy: { connectedAt: "desc" },
      select: {
        id: true,
        displayNumber: true,
        tokenExpiresAt: true,
        tokenIsValid: true,
        tokenInvalid: true,
        tokenCheckedAt: true,
        qualityRating: true,
      },
    });
    return { ok: true as const, numbers: rows.map((row) => presentNumber(row, unmask)) };
  }

  @Post("numbers/:id/refresh")
  @Header("Cache-Control", "no-store")
  @AdminPerm("whatsapp.write")
  async refresh(@Param("id") id: string) {
    const row = await this.prisma.whatsAppConnection.findUnique({ where: { id }, select: { id: true, wabaId: true, accessTokenEnc: true } });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    const graph = await this.graph(row);
    const data = refreshFromGraph(graph);
    await this.prisma.whatsAppConnection.update({ where: { id }, data });
    return { ok: true as const, ...data };
  }
}
