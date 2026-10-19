import "reflect-metadata";
import { existsSync, readFileSync } from "fs";
import type { IncomingMessage } from "node:http";
import { resolve } from "path";
import { json, raw, type NextFunction, type Request, type Response } from "express";
import { RequestMethod, ShutdownSignal } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { INBOUND_EMAIL_MAX_BYTES } from "@sabbaq/core";
import { AppModule } from "./app.module";
import { loadConfig } from "./modules/common/config";
import { adminDemoCorsMiddleware, adminDemoCorsOverride } from "./modules/admin/admin-demo";
import { demoRequestCorsMiddleware, demoRequestCorsOverride } from "./modules/demo/demo-request";
import { armShutdownSignals, noteRequest } from "./modules/common/drain-flag";
import { securityHeadersMiddleware } from "./modules/common/security-headers";
import { configureHttpTimeouts, installDrainHeaders } from "./modules/common/shutdown";

function inboundEmailPath(req: Request): boolean {
  const path = (req.originalUrl || req.url || "").split("?")[0] ?? "";
  return path === "/v1/webhooks/inbound-email";
}

function rememberRaw(req: Request, _res: unknown, buf: Buffer) {
  (req as Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
}

function loadEnvFile() {
  for (const file of [resolve(process.cwd(), ".env"), resolve(process.cwd(), "../../.env")]) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
}

loadEnvFile();

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  installDrainHeaders();
  app.use((_req: Request, res: Response, next: NextFunction) => {
    noteRequest(res);
    next();
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!inboundEmailPath(req)) return next();
    const length = Number(req.headers["content-length"] ?? 0);
    if (Number.isFinite(length) && length > INBOUND_EMAIL_MAX_BYTES) {
      res.status(413).json({ ok: false });
      return;
    }
    const type = String(req.headers["content-type"] ?? "").toLowerCase();
    if (type.includes("application/json")) {
      return json({ limit: INBOUND_EMAIL_MAX_BYTES, verify: rememberRaw })(req, res, next);
    }
    return raw({ limit: INBOUND_EMAIL_MAX_BYTES, type: () => true, verify: rememberRaw })(req, res, next);
  });
  // Listing files may be 5 MB. Routes check their own smaller caps after parsing.
  app.useBodyParser("json", {
    limit: "6mb",
    type: (req: IncomingMessage) =>
      !inboundEmailPath(req as Request) && /^application\/json/i.test(String(req.headers["content-type"] ?? "")),
  });
  // Knowledge uploads arrive as raw bytes. The service checks the 20 MB cap and the file's magic bytes.
  app.useBodyParser("raw", {
    limit: "21mb",
    type: ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/octet-stream"],
  });
  app.setGlobalPrefix("v1", {
    exclude: [{ path: "api/health", method: RequestMethod.GET }],
  });
  app.use(securityHeadersMiddleware);
  // Restricts only POST /v1/public/demo-request. Every other route keeps global CORS.
  app.use(demoRequestCorsMiddleware);
  app.use(adminDemoCorsMiddleware);
  app.enableCors({ origin: true, credentials: true });
  app.use(demoRequestCorsOverride);
  app.use(adminDemoCorsOverride);
  const { port } = loadConfig();
  armShutdownSignals();
  app.enableShutdownHooks([ShutdownSignal.SIGTERM, ShutdownSignal.SIGINT], { useProcessExit: true });
  await app.listen(port, "0.0.0.0");
  configureHttpTimeouts(app.getHttpServer());
}

void bootstrap();
