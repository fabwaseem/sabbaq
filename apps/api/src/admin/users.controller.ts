import { Controller, Get, Header, NotFoundException, Param, Query, UseGuards } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { AdminPerm, AdminSessionGuard } from "./admin-perm";
import { filterAdminUsers, presentAdminUser } from "./admin-users-query";

@Controller("admin/users")
@UseGuards(AdminSessionGuard)
export class AdminUsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @AdminPerm("user.read")
  async list(@Query("q") q?: string) {
    const rows = await this.prisma.user.findMany({
      orderBy: { createdAt: "asc" },
      select: { id: true, email: true, role: true, disabledAt: true, memberships: { select: { id: true } } },
    });
    return {
      ok: true as const,
      users: filterAdminUsers(rows, q).map((row) => ({
        id: row.id,
        email: row.email,
        role: row.role,
        disabledAt: row.disabledAt ? row.disabledAt.toISOString() : null,
        memberships: row.memberships.length,
      })),
    };
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  @AdminPerm("user.read")
  async detail(@Param("id") id: string) {
    const row = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        role: true,
        disabledAt: true,
        memberships: { select: { id: true, workspaceId: true, role: true, workspace: { select: { name: true } } } },
      },
    });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    return {
      ok: true as const,
      user: presentAdminUser({
        ...row,
        memberships: row.memberships.map((membership) => ({
          id: membership.id,
          workspaceId: membership.workspaceId,
          role: membership.role,
          workspaceName: membership.workspace.name,
        })),
      }),
    };
  }
}
