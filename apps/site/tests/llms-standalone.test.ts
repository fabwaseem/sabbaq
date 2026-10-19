import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const standalone = path.join(root, ".next/standalone");
const PLACE = "Dubai, United Arab Emirates";

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) walk(file, out);
    else out.push(file);
  }
  return out;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForServer(port: number, child: ChildProcess): Promise<void> {
  const started = Date.now();
  let last = "";
  while (Date.now() - started < 20_000) {
    if (child.exitCode != null) throw new Error(`standalone server exited ${child.exitCode}: ${last}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/llms.txt`);
      if (response.status !== 0) return;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`standalone server did not listen: ${last}`);
}

describe("standalone llms routes", () => {
  let child: ChildProcess | undefined;
  let port = 0;

  afterAll(() => {
    child?.kill("SIGTERM");
  });

  it("builds the standalone server and serves both llms files without the source markdown", async () => {
    expect(readFileSync(path.join(root, "src/content/legal-markdown.ts"), "utf8")).not.toContain("readFileSync");
    execFileSync("pnpm", ["exec", "next", "build"], { cwd: root, stdio: "inherit", timeout: 180_000 });
    expect(existsSync(path.join(standalone, "server.js"))).toBe(true);
    expect(existsSync(path.join(standalone, "src/content/legal/privacy.en.md"))).toBe(false);

    const bundled = walk(standalone).filter((file) => file.endsWith(".js"));
    const leaked = bundled.filter((file) => readFileSync(file, "utf8").includes("/src/content/legal/"));
    expect(leaked).toEqual([]);

    port = await freePort();
    const logs: string[] = [];
    child = spawn(process.execPath, ["server.js"], {
      cwd: standalone,
      env: { ...process.env, NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(port) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout?.on("data", (chunk: Buffer) => logs.push(chunk.toString()));
    child.stderr?.on("data", (chunk: Buffer) => logs.push(chunk.toString()));
    await waitForServer(port, child);

    for (const pathname of ["/llms.txt", "/llms-full.txt"]) {
      const response = await fetch(`http://127.0.0.1:${port}${pathname}`);
      const body = await response.text();
      expect(response.status, `${pathname}\n${body.slice(0, 800)}\n${logs.join("")}`).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/plain");
      expect(body, pathname).toContain(PLACE);
      expect(body, pathname).not.toContain("Lahore");
      expect(body, pathname).not.toContain("Waseem");
    }
    const summary = await fetch(`http://127.0.0.1:${port}/llms.txt`).then((response) => response.text());
    expect(summary).toContain("Location: Dubai, United Arab Emirates");
    expect(summary).not.toContain("Lahore");
    expect(summary).not.toContain("Waseem");
    expect(summary).not.toContain("Dubai Marina");

    const drainPort = await freePort();
    const drainLogs: string[] = [];
    const drained = spawn(process.execPath, [path.join(root, "scripts/server-entry.cjs")], {
      cwd: root,
      env: {
        ...process.env,
        NODE_ENV: "production",
        HOSTNAME: "127.0.0.1",
        PORT: String(drainPort),
        SHUTDOWN_DRAIN_MS: "900",
        SHUTDOWN_PROBE: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    drained.stdout?.on("data", (chunk: Buffer) => drainLogs.push(chunk.toString()));
    drained.stderr?.on("data", (chunk: Buffer) => drainLogs.push(chunk.toString()));
    const healthUrl = `http://127.0.0.1:${drainPort}/api/health`;
    const started = Date.now();
    let healthy = false;
    while (Date.now() - started < 20_000) {
      if (drained.exitCode != null) throw new Error(`drain server exited ${drained.exitCode}: ${drainLogs.join("")}`);
      try {
        const response = await fetch(healthUrl);
        if (response.status === 200) {
          expect(response.headers.get("cache-control")).toContain("no-store");
          expect(await response.json()).toEqual({ status: "ok" });
          healthy = true;
          break;
        }
      } catch {
        /* not listening yet */
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(healthy, drainLogs.join("")).toBe(true);
    const slow = fetch(`${healthUrl}?hold=1600`).then(async (response) => ({
      status: response.status,
      body: await response.json(),
      at: Date.now(),
    }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    const signaled = Date.now();
    drained.kill("SIGTERM");
    let draining = false;
    while (Date.now() - signaled < 5_000) {
      if (drained.exitCode != null) break;
      const response = await fetch(healthUrl);
      if (response.status === 503) {
        expect(response.headers.get("cache-control")).toContain("no-store");
        expect(await response.json()).toEqual({ status: "draining" });
        draining = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    expect(draining, drainLogs.join("")).toBe(true);
    expect(drained.exitCode).toBeNull();
    const finished = await slow;
    expect(finished.status).toBe(200);
    expect(finished.body).toEqual({ status: "ok" });
    expect(finished.at).toBeGreaterThan(signaled);
    const exit = await new Promise<number>((resolve) => {
      if (drained.exitCode != null) resolve(drained.exitCode);
      else drained.once("exit", (code) => resolve(code ?? -1));
    });
    expect(exit, drainLogs.join("")).toBe(0);
    expect(Date.now() - signaled).toBeGreaterThanOrEqual(800);
  }, 240_000);
});
