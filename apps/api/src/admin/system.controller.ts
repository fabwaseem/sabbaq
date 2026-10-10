import { Controller, Get, Header, UseGuards } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { AdminPerm, AdminSessionGuard } from "./admin-perm";
import { buildHealth, versionCard, type CheckState } from "./system-health";

@Controller("admin/system")
@UseGuards(AdminSessionGuard)
export class AdminSystemController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("health")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.read")
  async health() {
    const report = await buildHealth({
      site: probe("https://getsabbaq.com/en"),
      dashboard: probe(process.env.APP_ORIGIN ? `${process.env.APP_ORIGIN.replace(/\/$/, "")}/login` : ""),
      database: this.database(),
      env: process.env,
    });
    return { ok: true as const, ...report };
  }

  @Get("version")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.read")
  version() {
    return { ok: true as const, ...versionCard(process.env) };
  }

  private async database(): Promise<CheckState> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return "up";
    } catch {
      return "down";
    }
  }
}

async function probe(url: string): Promise<CheckState> {
  if (!url) return "skipped";
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000), redirect: "manual" });
    return response.status === 200 ? "up" : "down";
  } catch {
    return "down";
  }
}
