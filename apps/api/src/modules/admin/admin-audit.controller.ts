import { Controller, Get, Header, Query, UseGuards } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { listAdminAudit, parseAuditListQuery, type AuditListStore } from "./admin-audit";
import { AdminPerm, AdminSessionGuard } from "./admin-perm";

@Controller("admin")
@UseGuards(AdminSessionGuard)
export class AdminAuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("audit")
  @Header("Cache-Control", "no-store")
  @AdminPerm("audit.read")
  async list(
    @Query("action") action?: string,
    @Query("actor") actor?: string,
    @Query("workspaceId") workspaceId?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ) {
    const query = parseAuditListQuery({ action, actor, workspaceId, page, pageSize });
    const result = await listAdminAudit(this.prisma as unknown as AuditListStore, query);
    return { ok: true as const, ...query, rows: result.rows, total: result.total };
  }
}
