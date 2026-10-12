import {
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  Logger,
  Optional,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import type { RawBodyRequest } from "@nestjs/common";
import type { Request, Response } from "express";
import { handleDemoRequest, type DemoRequestHttp } from "./demo-request";
import { readSignupStatus } from "../auth/signup-availability";
import { readSettingMap } from "../admin/platform-defaults";
import { PrismaService } from "../common/prisma.service";
import { RATE_LIMIT_STORE, limiterForDemo, type RateWindowStore } from "../common/rate-limit";

@Controller("public")
export class PublicDemoController {
  private readonly log = new Logger(PublicDemoController.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(RATE_LIMIT_STORE) private readonly rates?: RateWindowStore,
  ) {}

  @Get("signup-status")
  async signupStatus() {
    const saved = await readSettingMap(this.prisma);
    return readSignupStatus(process.env, { open: saved["signup.open"] });
  }

  @Post("demo-request")
  @HttpCode(201)
  async demoRequest(@Req() req: RawBodyRequest<Request>, @Res({ passthrough: true }) res: Response) {
    const result = await handleDemoRequest(
      this.prisma,
      readHttp(req),
      this.rates ? { limiter: limiterForDemo(this.rates) } : undefined,
    );
    for (const [key, value] of Object.entries(result.headers)) res.setHeader(key, value);
    if (result.status === 500) this.log.error("demo-request failed");
    else if (result.logMessage) this.log.log(result.logMessage);
    if (result.status !== 201) throw new HttpException(result.body, result.status);
    return result.body;
  }
}

@Controller()
export class DemoRequestAdminController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("admin/demo-requests")
  list(@Headers("x-superadmin") superadmin?: string) {
    if (superadmin !== "1") throw new ForbiddenException("Superadmin only");
    return this.prisma.demoRequest.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
    });
  }
}

function readHttp(req: RawBodyRequest<Request>): DemoRequestHttp {
  return {
    body: req.body,
    rawBodyLength: req.rawBody?.length,
    contentLength: req.header("content-length"),
    contentType: req.header("content-type"),
    origin: req.header("origin"),
    userAgent: req.header("user-agent"),
    realIp: req.header("cf-connecting-ip") || req.header("x-real-ip"),
    forwardedFor: req.header("x-forwarded-for"),
    ip: req.ip,
  };
}
