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
  }, 180_000);
});
