import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import {
  adminAuthorized,
  browserCall,
  demoDeskSelect,
  demoDeskWhere,
  headerValue,
  isDemoDeskId,
  parseActor,
  parseListQuery,
  parseUpdateBody,
  toDemoDeskItem,
  updateData,
  type DemoDeskRecord,
} from "./admin-demo";
import { PrismaService } from "../common/prisma.service";

@Injectable()
export class AdminApiKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    assertAdminCaller(req);
    return true;
  }
}

export function assertAdminCaller(req: {
  header?: (name: string) => string | undefined;
  headers?: Record<string, string | string[] | undefined>;
}): void {
  if (browserCall(headerValue(req, "origin"), headerValue(req, "sec-fetch-site"))) {
    throw new ForbiddenException({ ok: false, error: "browser_not_allowed" });
  }
  if (!adminAuthorized(headerValue(req, "authorization"), process.env.ADMIN_API_KEY)) {
    throw new UnauthorizedException({ ok: false, error: "unauthorized" });
  }
}

@Controller("admin/demo-desk")
@UseGuards(AdminApiKeyGuard)
export class AdminDemoDeskController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Req() req: Request,
    @Query("status") status?: string,
    @Query("q") q?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ) {
    assertAdminCaller(req);
    const parsed = parseListQuery({ status, q, page, pageSize });
    if (!parsed.ok) throw new BadRequestException({ ok: false, errors: parsed.errors });
    const where = demoDeskWhere(parsed.value);
    const skip = (parsed.value.page - 1) * parsed.value.pageSize;
    const [rows, total, newCount] = await Promise.all([
      this.prisma.demoRequest.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: parsed.value.pageSize,
        select: demoDeskSelect,
      }),
      this.prisma.demoRequest.count({ where }),
      this.prisma.demoRequest.count({ where: { status: "new" } }),
    ]);
    return {
      ok: true as const,
      items: rows.map((row) => toDemoDeskItem(row)),
      page: parsed.value.page,
      pageSize: parsed.value.pageSize,
      total,
      newCount,
    };
  }

  @Patch(":id")
  @Header("Cache-Control", "no-store")
  async update(@Param("id") id: string, @Body() body: unknown, @Req() req: Request) {
    assertAdminCaller(req);
    if (!isDemoDeskId(id)) throw new BadRequestException({ ok: false, errors: { id: "invalid" } });
    const parsed = parseUpdateBody(body);
    if (!parsed.ok) throw new BadRequestException({ ok: false, errors: parsed.errors });
    const actor = parseActor(headerValue(req, "x-admin-actor"));
    if (!actor.ok) throw new BadRequestException({ ok: false, errors: actor.errors });

    const existing = await this.prisma.demoRequest.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new NotFoundException({ ok: false, error: "not_found" });

    const row = await this.prisma.demoRequest.update({
      where: { id },
      data: updateData(parsed.value, actor.email, new Date()),
      select: demoDeskSelect,
    });
    return { ok: true as const, item: toDemoDeskItem(row as DemoDeskRecord) };
  }
}
