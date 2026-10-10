import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startGraphMock } from "./graph-mock.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const graphPort = 4011;
const controlPort = 3999;
const apiPort = 3001;
const webPort = 3000;
const adminPort = 3010;

const encryptionKey = randomBytes(32).toString("base64");
const encryptionSalt = randomBytes(16).toString("base64");
const databaseUrl = process.env.E2E_DATABASE_URL || "postgres://postgres@127.0.0.1:5432/sabbaq_e2e";

const children = new Set();
let api = null;
let metaEsConfigId = "";

function log(name, chunk) {
  const text = chunk.toString();
  for (const line of text.split("\n")) {
    if (line.trim()) process.stdout.write(`[${name}] ${line}\n`);
  }
}

function track(child) {
  children.add(child);
  child.on("exit", () => children.delete(child));
  return child;
}

function spawnLogged(name, command, args, env, cwd = root) {
  const child = track(
    spawn(command, args, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    }),
  );
  child.stdout?.on("data", (chunk) => log(name, chunk));
  child.stderr?.on("data", (chunk) => log(name, chunk));
  child.on("exit", (code, signal) => {
    if (code && code !== 0) process.stdout.write(`[${name}] exited ${code}${signal ? ` ${signal}` : ""}\n`);
  });
  return child;
}

function baseEnv() {
  return {
    ...process.env,
    NODE_ENV: "development",
    SABBAQ_E2E: "1",
    DATABASE_URL: databaseUrl,
    PRODUCT_MODE: "1",
    SCHEDULER_ENABLED: "false",
    SESSION_SECRET: "e2e-session-secret-must-be-32chars",
    ADMIN_API_KEY: "e2e-admin-api-key-must-be-32-characters",
    ADMIN_BOOTSTRAP_EMAIL: "admin@e2e.sabbaq.test",
    ADMIN_BOOTSTRAP_PASSWORD: "e2e-admin-password",
    SUPERADMIN_EMAIL: "admin@e2e.sabbaq.test",
    APP_ORIGIN: `http://127.0.0.1:${webPort}`,
    API_URL: `http://127.0.0.1:${apiPort}`,
    DESK_INTERNAL_KEY: "e2e-internal-key",
    META_APP_ID: "123456789012345",
    META_ES_CONFIG_ID: metaEsConfigId,
    WHATSAPP_APP_SECRET: "e2e-whatsapp-app-secret",
    WHATSAPP_GRAPH_VERSION: "v21.0",
    WHATSAPP_GRAPH_BASE: `http://127.0.0.1:${graphPort}`,
    WHATSAPP_VERIFY_TOKEN: "awwal-verify",
    WHATSAPP_TOKEN: "",
    ENCRYPTION_KEY_V2: encryptionKey,
    ENCRYPTION_SALT_V2: encryptionSalt,
    CF_ACCESS_DEV_BYPASS: "1",
    CF_ACCESS_DEV_EMAIL: "admin@e2e.sabbaq.test",
    RESEND_API_KEY: "",
    GEMINI_API_KEY: "",
    OPENAI_API_KEY: "",
    TURNSTILE_SECRET_KEY: "",
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: "",
  };
}

function run(command, args, env = baseEnv()) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env, stdio: "inherit" });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${command} ${args.join(" ")} exited ${code}`))));
  });
}

async function untilOk(url, ms = 180_000) {
  const start = Date.now();
  let last = "";
  while (Date.now() - start < ms) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(8_000) });
      if (response.ok) return;
      last = `${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : "unreachable";
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`timed out waiting for ${url} (${last})`);
}

function startApi() {
  api = spawnLogged("api", "node", ["dist/main.js"], { ...baseEnv(), PORT: String(apiPort) }, path.join(root, "apps/api"));
  api.on("exit", (code) => {
    if (code && code !== 0) process.stdout.write(`[api] stopped ${code}\n`);
  });
}

async function restartApi(configId) {
  metaEsConfigId = configId;
  if (api && api.exitCode === null) {
    api.kill("SIGTERM");
    await new Promise((resolve) => api.once("exit", resolve));
  }
  startApi();
  await untilOk(`http://127.0.0.1:${apiPort}/v1/health`, 60_000);
}

function stopAll() {
  for (const child of children) child.kill("SIGTERM");
}

process.on("SIGTERM", () => {
  stopAll();
  process.exit(0);
});
process.on("SIGINT", () => {
  stopAll();
  process.exit(0);
});

await startGraphMock(graphPort);
process.stdout.write(`[graph] http://127.0.0.1:${graphPort}\n`);

await run("pnpm", ["--filter", "@sabbaq/core", "build"]);
await run("pnpm", ["--filter", "@sabbaq/api", "exec", "prisma", "generate"]);
await run("psql", [
  databaseUrl,
  "-v",
  "ON_ERROR_STOP=1",
  "-c",
  "DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; CREATE EXTENSION IF NOT EXISTS vector;",
]);
await run("pnpm", ["--filter", "@sabbaq/api", "exec", "prisma", "migrate", "deploy"], baseEnv());
await run("pnpm", ["--filter", "@sabbaq/api", "exec", "tsc", "-p", "tsconfig.json"]);

startApi();
spawnLogged("web", "pnpm", ["--filter", "@sabbaq/web", "exec", "next", "dev", "--port", String(webPort)], baseEnv());
spawnLogged("admin", "pnpm", ["--dir", "apps/admin", "exec", "next", "dev", "-p", String(adminPort)], baseEnv());

await untilOk(`http://127.0.0.1:${apiPort}/v1/health`);
await untilOk(`http://127.0.0.1:${webPort}/signup`);
await untilOk(`http://127.0.0.1:${adminPort}/login`);

const control = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (req.method === "GET" && url.pathname === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, metaEsConfigId }));
    return;
  }
  if (req.method === "POST" && url.pathname === "/meta-es") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let configId = "";
    try {
      configId = String(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}").configId ?? "");
    } catch {
      res.writeHead(400);
      res.end("bad json");
      return;
    }
    if (!/^[0-9]{0,32}$/.test(configId)) {
      res.writeHead(400);
      res.end("bad config id");
      return;
    }
    try {
      await restartApi(configId);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, metaEsConfigId }));
    } catch (error) {
      res.writeHead(500);
      res.end(error instanceof Error ? error.message : "restart failed");
    }
    return;
  }
  res.writeHead(404);
  res.end("not found");
});

control.listen(controlPort, "127.0.0.1", () => {
  process.stdout.write(`[e2e] ready http://127.0.0.1:${controlPort}/health\n`);
});
