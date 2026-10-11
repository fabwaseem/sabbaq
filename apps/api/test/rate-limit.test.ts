import { HttpException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import type { AuthService } from "../src/modules/auth/auth.service";
import { DeskController } from "../src/modules/desk/desk.controller";
import type { DeskService } from "../src/modules/desk/desk.service";
import {
  MemoryFixedWindowStore,
  PostgresRateWindowStore,
  PUBLIC_LIMITS,
  TooManyRequestsException,
  enforceLimits,
  take,
  type RateWindowStore,
} from "../src/modules/common/rate-limit";
import { apiSecurityHeaders, securityHeadersMiddleware } from "../src/modules/common/security-headers";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

function headerMap(headers: { key: string; value: string }[]) {
  return new Map(headers.map((header) => [header.key, header.value]));
}

describe("security headers", () => {
  it("sets the baseline on every API response and does not touch CORS", () => {
    const set = new Map<string, string>();
    let continued = false;
    securityHeadersMiddleware({}, { setHeader: (name, value) => set.set(name, value) }, () => {
      continued = true;
    });
    expect(continued).toBe(true);
    expect(set.has("Access-Control-Allow-Origin")).toBe(false);
    const headers = headerMap(apiSecurityHeaders());
    expect(headers.get("Strict-Transport-Security")).toBe("max-age=15552000; includeSubDomains");
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(headers.get("X-Frame-Options")).toBe("DENY");
    expect(headers.get("Permissions-Policy")).toContain("camera=()");
    const csp = headers.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("Report-Only");
    expect(set.get("Content-Security-Policy")).toBe(csp);
  });
});

describe("fixed window limiter", () => {
  it("blocks on the next hit and opens again in the following window", async () => {
    const store = new MemoryFixedWindowStore();
    const now = 5_000;
    const first = await take(store, "forgot:ip:1", 2, 10_000, now);
    const second = await take(store, "forgot:ip:1", 2, 10_000, now);
    const third = await take(store, "forgot:ip:1", 2, 10_000, now);
    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSeconds).toBeGreaterThan(0);
    const later = await take(store, "forgot:ip:1", 2, 10_000, now + 10_000);
    expect(later.allowed).toBe(true);
  });

  it("allows the request when the counter store throws", async () => {
    const store: RateWindowStore = {
      async count() {
        throw new Error("db down");
      },
      async add() {
        throw new Error("db down");
      },
      async retryAfter() {
        return 30;
      },
    };
    await expect(enforceLimits(store, [{ key: "reset:ip:1", limit: 1, windowMs: 1_000 }], 10)).resolves.toEqual({
      allowed: true,
    });
  });

  it("upserts one Postgres row and reads the returned count", async () => {
    const calls: string[] = [];
    const db = {
      async $queryRaw(query: TemplateStringsArray) {
        calls.push(query.join("?"));
        return [{ count: 4 }];
      },
      async $executeRaw() {
        return 0;
      },
    };
    const store = new PostgresRateWindowStore(db);
    await expect(store.add("login:ip:203.0.113.1", 1_000, 60_000)).resolves.toBe(4);
    expect(calls.some((sql) => sql.includes('INSERT INTO "RateLimitCounter"') && sql.includes("ON CONFLICT"))).toBe(true);
    await expect(store.count("login:ip:203.0.113.1", 1_000, 60_000)).resolves.toBe(4);
    expect(calls.some((sql) => sql.includes('FROM "RateLimitCounter"'))).toBe(true);
  });
});

function mockRes() {
  const headers: Record<string, string> = {};
  const state = { status: 0, body: undefined as unknown, sent: undefined as unknown };
  const res = {
    setHeader(name: string, value: string) {
      headers[name] = value;
      return res;
    },
    status(code: number) {
      state.status = code;
      return res;
    },
    json(body: unknown) {
      state.body = body;
      return res;
    },
    send(body: unknown) {
      state.sent = body;
      return res;
    },
  };
  return { res, headers, state };
}

describe("public POST limits", () => {
  const previous = process.env.PRODUCT_MODE;

  it("limits forgot, reset, and invite accept with Retry-After", async () => {
    process.env.PRODUCT_MODE = "1";
    try {
    const store = new MemoryFixedWindowStore();
    const calls: string[] = [];
    const auth = {
      requestReset: async (email: string) => {
        calls.push(email);
        return { ok: true };
      },
      resetPassword: async () => ({ ok: true }),
      acceptInvite: async () => ({ ok: true }),
    } as unknown as AuthService;
    const controller = new DeskController({} as DeskService, {} as WhatsAppService, auth, undefined, store);
    const headers: Record<string, string> = {};
    const res = { setHeader: (name: string, value: string) => { headers[name] = value; } };

    for (let i = 0; i < PUBLIC_LIMITS.forgotEmail; i += 1) {
      await expect(controller.forgot({ email: "A@Broker.example" }, "203.0.113.8", undefined, res as never)).resolves.toEqual({
        ok: true,
      });
    }
    await expect(controller.forgot({ email: "a@broker.example" }, "203.0.113.8", undefined, res as never)).rejects.toBeInstanceOf(
      TooManyRequestsException,
    );
    expect(Number(headers["Retry-After"])).toBeGreaterThan(0);
    expect(calls).toHaveLength(PUBLIC_LIMITS.forgotEmail);

    for (let i = 0; i < PUBLIC_LIMITS.resetIp; i += 1) {
      await expect(controller.resetPassword({ token: "t", password: "long-enough" }, "198.51.100.2")).resolves.toEqual({
        ok: true,
      });
    }
    await expect(controller.resetPassword({ token: "t", password: "long-enough" }, "198.51.100.2")).rejects.toBeInstanceOf(
      HttpException,
    );
    await expect(controller.resetPassword({ token: "t", password: "long-enough" }, "198.51.100.9")).resolves.toEqual({
      ok: true,
    });

    for (let i = 0; i < PUBLIC_LIMITS.acceptIp; i += 1) {
      await expect(controller.acceptInvite({ token: "invite", password: "long-enough" }, "198.51.100.3")).resolves.toEqual({
        ok: true,
      });
    }
    await expect(controller.acceptInvite({ token: "invite", password: "long-enough" }, "198.51.100.3")).rejects.toMatchObject({
      status: 429,
    });
    } finally {
      if (previous === undefined) delete process.env.PRODUCT_MODE;
      else process.env.PRODUCT_MODE = previous;
    }
  });

  it("limits the shared demo password without counting a different address", async () => {
    const store = new MemoryFixedWindowStore();
    const controller = new DeskController({} as DeskService, {} as WhatsAppService, undefined, undefined, store);
    const headers: Record<string, string> = {};
    const res = { setHeader: (name: string, value: string) => { headers[name] = value; } };
    for (let i = 0; i < PUBLIC_LIMITS.demoPasswordIp; i += 1) {
      await expect(controller.demoAttempt("203.0.113.10")).resolves.toEqual({ ok: true });
    }
    await expect(controller.demoAttempt("203.0.113.10", undefined, res as never)).rejects.toBeInstanceOf(HttpException);
    expect(headers["Retry-After"]).toMatch(/^[1-9]\d*$/);
    await expect(controller.demoAttempt("203.0.113.11")).resolves.toEqual({ ok: true });
  });

  it("checks the Meta signature on every webhook POST and can 429 before that check", async () => {
    const seen: string[] = [];
    const signatureOk = (raw: Buffer, header?: string) => {
      seen.push(header ?? "");
      return header === "sha256=good";
    };
    const desk = {
      workspaceForWebhook: async () => "ws",
      ingest: async () => {
        throw new Error("should not ingest a bad signature");
      },
    } as unknown as DeskService;
    const open = new DeskController(desk, { signatureOk } as unknown as WhatsAppService);
    const bad = mockRes();
    const body = { entry: [] };
    const req = { rawBody: Buffer.from("{}"), body, ip: "203.0.113.1", header: () => undefined };
    await open.inboundWebhook(req as never, "sha256=bad", bad.res as never);
    await open.inboundWebhookForWorkspace(req as never, undefined as never, "north", bad.res as never);
    expect(seen).toEqual(["sha256=bad", ""]);
    expect(bad.state.status).toBe(401);
    expect(bad.state.sent).toBe("Invalid signature");

    const good = mockRes();
    const ingest = { called: false };
    const okDesk = {
      workspaceForWebhook: async () => null,
      ingest: async () => {
        ingest.called = true;
      },
    } as unknown as DeskService;
    const allowed = new DeskController(okDesk, { signatureOk } as unknown as WhatsAppService);
    await allowed.inboundWebhook(req as never, "sha256=good", good.res as never);
    expect(good.state.status).toBe(200);
    expect(ingest.called).toBe(false);

    const routeArgs: unknown[][] = [];
    const ingested: string[] = [];
    const routedDesk = {
      workspaceForWebhook: async (...args: unknown[]) => {
        routeArgs.push(args);
        return "ws-north";
      },
      ingest: async (input: { waMessageId?: string; workspaceId?: string }) => {
        ingested.push(`${input.workspaceId}:${input.waMessageId}`);
      },
    } as unknown as DeskService;
    const routed = new DeskController(routedDesk, { signatureOk } as unknown as WhatsAppService);
    const routedRes = mockRes();
    await routed.inboundWebhookForWorkspace(
      {
        rawBody: Buffer.from("{}"),
        body: {
          entry: [
            {
              id: "waba-north",
              changes: [
                {
                  field: "messages",
                  value: {
                    metadata: { phone_number_id: "pn-north" },
                    messages: [{ from: "971500000000", id: "wamid.routed", text: { body: "Hi" } }],
                  },
                },
              ],
            },
          ],
        },
        ip: "203.0.113.9",
        header: () => undefined,
      } as never,
      "sha256=good",
      "north",
      routedRes.res as never,
    );
    expect(routedRes.state.status).toBe(200);
    expect(routeArgs).toEqual([["pn-north", "north", "waba-north"]]);
    expect(ingested).toEqual(["ws-north:wamid.routed"]);

    const flooded = mockRes();
    const floodedStore: RateWindowStore = {
      async count() {
        return 0;
      },
      async add() {
        return PUBLIC_LIMITS.webhookIp + 1;
      },
      async retryAfter() {
        return 15;
      },
    };
    let signed = 0;
    const blocked = new DeskController(
      desk,
      { signatureOk: () => { signed += 1; return true; } } as unknown as WhatsAppService,
      undefined,
      undefined,
      floodedStore,
    );
    await blocked.inboundWebhook(req as never, "sha256=good", flooded.res as never);
    await blocked.inboundWebhookForWorkspace(req as never, "sha256=good", "north", flooded.res as never);
    expect(signed).toBe(0);
    expect(flooded.state.status).toBe(429);
    expect(flooded.headers["Retry-After"]).toBe("15");
  });
});
