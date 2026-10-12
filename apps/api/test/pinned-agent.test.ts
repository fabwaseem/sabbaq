import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import type { Server } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { Dispatcher } from "undici";
import { pinnedAgent, pinnedConnectLookup } from "../src/modules/common/safe-url";

describe("pinned lookup", () => {
  const agents: Dispatcher[] = [];
  const servers: Server[] = [];
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(agents.splice(0).map((agent) => agent.close()));
    await Promise.all(
      servers.splice(0).map(
        (server) =>
          new Promise<void>((resolve) => {
            server.close(() => resolve());
          }),
      ),
    );
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("returns an address list when Node asks for every family", () => {
    const listed: Array<{ address: string; family: number }>[] = [];
    const single: string[] = [];
    pinnedConnectLookup("203.0.113.10", 4)("example.com", { all: true }, (err, address) => {
      expect(err).toBeNull();
      listed.push(address as Array<{ address: string; family: number }>);
    });
    pinnedConnectLookup("2001:4860:4860::8888", 6)("example.com", { all: false }, (err, address, family) => {
      expect(err).toBeNull();
      single.push(String(address));
      expect(family).toBe(6);
    });
    expect(listed).toEqual([[{ address: "203.0.113.10", family: 4 }]]);
    expect(single).toEqual(["2001:4860:4860::8888"]);
    expect(Array.isArray(listed[0])).toBe(true);
  });

  it("fetches through the real dispatcher against a local https server", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pinned-agent-"));
    dirs.push(dir);
    const keyPath = join(dir, "key.pem");
    const certPath = join(dir, "cert.pem");
    execFileSync("openssl", [
      "req",
      "-x509",
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:prime256v1",
      "-keyout",
      keyPath,
      "-out",
      certPath,
      "-days",
      "1",
      "-nodes",
      "-subj",
      "/CN=pinned.test",
      "-addext",
      "subjectAltName=DNS:pinned.test",
    ]);
    const cert = readFileSync(certPath);
    const server = createServer({ key: readFileSync(keyPath), cert }, (_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
    });
    servers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const port = (server.address() as AddressInfo).port;
    const agent = pinnedAgent("127.0.0.1", { ca: cert });
    agents.push(agent);
    const response = await fetch(`https://pinned.test:${port}/`, {
      dispatcher: agent,
    } as RequestInit & { dispatcher: Dispatcher });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });
});
