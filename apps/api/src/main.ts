import "reflect-metadata";
import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";
import { loadConfig } from "./config";
import { adminDemoCorsMiddleware, adminDemoCorsOverride } from "./admin-demo";
import { demoRequestCorsMiddleware, demoRequestCorsOverride } from "./demo-request";
import { securityHeadersMiddleware } from "./security-headers";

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
  // Listing files may be 5 MB. Routes check their own smaller caps after parsing.
  app.useBodyParser("json", { limit: "6mb" });
  // Knowledge uploads arrive as raw bytes. The service checks the 20 MB cap and the file's magic bytes.
  app.useBodyParser("raw", {
    limit: "21mb",
    type: ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/octet-stream"],
  });
  app.setGlobalPrefix("v1");
  app.use(securityHeadersMiddleware);
  // Restricts only POST /v1/public/demo-request. Every other route keeps global CORS.
  app.use(demoRequestCorsMiddleware);
  app.use(adminDemoCorsMiddleware);
  app.enableCors({ origin: true, credentials: true });
  app.use(demoRequestCorsOverride);
  app.use(adminDemoCorsOverride);
  const { port } = loadConfig();
  await app.listen(port, "0.0.0.0");
}

void bootstrap();
