import { Controller, Get, Header, Res } from "@nestjs/common";
import type { Response } from "express";
import { isDraining } from "./drain-flag";

/** Unauthenticated deploy probe. No database. Outside the /v1 prefix. */
@Controller("api")
export class ProbeController {
  @Get("health")
  @Header("Cache-Control", "no-store")
  health(@Res({ passthrough: true }) res: Response) {
    if (isDraining()) {
      res.status(503);
      return { status: "draining" };
    }
    return { status: "ok" };
  }
}
