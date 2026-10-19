import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const entry = path.join(root, "scripts/server-entry.cjs");
const fixture = path.join(root, "tests/fixtures/stand-in-server.cjs");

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

async function until(url: string, child: ChildProcess): Promise<Response> {
  const started = Date.now();
  let last = "";
  while (Date.now() - started < 10_000) {
    if (child.exitCode != null) throw new Error(`server exited ${child.exitCode}: ${last}`);
    try {
      return await fetch(url);
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`server did not listen: ${last}`);
}

describe("server entry", () => {
  it("matches the admin entry", () => {
    const admin = path.resolve(root, "../admin/scripts/server-entry.cjs");
    expect(readFileSync(admin, "utf8")).toBe(readFileSync(entry, "utf8"));
  });

  it("keeps an in-flight request alive, fails health, then exits 0", async () => {
    const port = await freePort();
    const logs: string[] = [];
    const child = spawn(process.execPath, [entry], {
      cwd: root,
      env: {
        ...process.env,
        STANDALONE_SERVER: fixture,
        PORT: String(port),
        HOSTNAME: "127.0.0.1",
        SHUTDOWN_DRAIN_MS: "700",
        NODE_ENV: "production",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout?.on("data", (chunk: Buffer) => logs.push(chunk.toString()));
    child.stderr?.on("data", (chunk: Buffer) => logs.push(chunk.toString()));
    const base = `http://127.0.0.1:${port}`;
    const ready = await until(`${base}/api/health`, child);
    expect(ready.status).toBe(200);
    expect(ready.headers.get("cache-control")).toBe("no-store");
    expect(ready.headers.get("connection")).not.toBe("close");
    expect(await ready.json()).toEqual({ status: "ok", path: "/api/health" });
    const meta = await fetch(`${base}/meta`);
    expect(await meta.json()).toEqual({ keepAliveTimeout: 65_000, headersTimeout: 66_000 });

    const slow = fetch(`${base}/slow?hold=1200`).then(async (response) => ({
      status: response.status,
      connection: response.headers.get("connection"),
      body: await response.json(),
      at: Date.now(),
    }));
    await new Promise((resolve) => setTimeout(resolve, 80));
    const signaled = Date.now();
    child.kill("SIGTERM");
    let health: Response | undefined;
    const probeStarted = Date.now();
    while (Date.now() - probeStarted < 4_000) {
      if (child.exitCode != null) throw new Error(`server exited before health went 503: ${logs.join("")}`);
      const response = await fetch(`${base}/api/health`);
      if (response.status === 503) {
        health = response;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    if (!health) throw new Error(`health stayed ok: ${logs.join("")}`);
    expect(health.status, logs.join("")).toBe(503);
    expect(health.headers.get("cache-control")).toBe("no-store");
    expect(health.headers.get("connection")).toBe("close");
    expect(await health.json()).toEqual({ status: "draining" });
    expect(child.exitCode).toBeNull();

    const finished = await slow;
    expect(finished.status).toBe(200);
    expect(finished.connection).toBe("close");
    expect(finished.body).toMatchObject({ path: "/slow" });
    const exit = await new Promise<number>((resolve) => {
      if (child.exitCode != null) resolve(child.exitCode);
      else child.once("exit", (code) => resolve(code ?? -1));
    });
    expect(exit).toBe(0);
    expect(Date.now() - signaled).toBeGreaterThanOrEqual(650);
    expect(finished.at).toBeGreaterThan(signaled);
    const text = logs.join("");
    expect(text).toContain("closing server");
    expect(text).toMatch(/closed, in-flight=\d+/);
    expect(text).toContain("exiting 0");
  }, 20_000);
});
