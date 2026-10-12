import { createHash } from "crypto";
import { ForbiddenException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AGENT_BANDS,
  DEMO_LIMITS,
  bodyTooLarge,
  clientIp,
  corsHeaders,
  createRateLimiter,
  demoRateLimiter,
  demoRequestCorsMiddleware,
  demoRequestCorsOverride,
  handleDemoRequest,
  hashIp,
  honeypotTripped,
  parseSiteOrigins,
  siteOriginAllowed,
  timeTrapTripped,
  validateDemoRequest,
  type DemoRequestHttp,
  type DemoRequestStore,
} from "../src/modules/demo/demo-request";
import { DemoRequestAdminController, PublicDemoController } from "../src/modules/demo/public-demo.controller";
import type { PrismaService } from "../src/modules/common/prisma.service";

const NOW = 1_700_000_000_000;

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    name: "Layla Hassan",
    brokerage: "Palm Crest Properties",
    whatsapp: "050 123 4567",
    agents: "1-10",
    locale: "en",
    startedAt: NOW - 5_000,
    website: "",
    ...overrides,
  };
}

function http(overrides: Partial<DemoRequestHttp> = {}): DemoRequestHttp {
  return {
    body: validBody(),
    contentType: "application/json",
    contentLength: "120",
    realIp: "203.0.113.7",
    userAgent: "Mozilla/5.0",
    ...overrides,
  };
}

function store(seed?: Partial<DemoRequestStore["demoRequest"]>): DemoRequestStore & {
  demoRequest: {
    count: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
  };
} {
  return {
    demoRequest: {
      count: vi.fn().mockResolvedValue(0),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async ({ data }) => ({ id: "req_1", ...data })),
      ...seed,
    },
  };
}

beforeEach(() => {
  demoRateLimiter.reset();
  delete process.env.SITE_ORIGINS;
});

afterEach(() => {
  demoRateLimiter.reset();
  delete process.env.SITE_ORIGINS;
});

describe("demo request validation", () => {
  it("normalises a UAE mobile number to E.164", () => {
    const result = validateDemoRequest(validBody());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.whatsapp).toBe("+971501234567");
    expect(result.value.agents).toBe("1-10");
    expect(result.value.leadVolume).toBeNull();
  });

  it("accepts each agent band and both locales", () => {
    for (const agents of AGENT_BANDS) {
      for (const locale of ["en", "ar"] as const) {
        const result = validateDemoRequest(validBody({ agents, locale, name: "هدى" }));
        expect(result.ok, `${agents} ${locale}`).toBe(true);
      }
    }
  });

  it("requires name, brokerage, whatsapp, agents and locale", () => {
    const result = validateDemoRequest({});
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual({
      name: "required",
      brokerage: "required",
      whatsapp: "required",
      agents: "required",
      locale: "required",
    });
  });

  it("rejects short, long and non-string names", () => {
    const short = validateDemoRequest(validBody({ name: "A" }));
    const long = validateDemoRequest(validBody({ name: "ن".repeat(81) }));
    const numeric = validateDemoRequest(validBody({ name: 12 }));
    expect(short.ok).toBe(false);
    expect(long.ok).toBe(false);
    expect(numeric.ok).toBe(false);
    if (!short.ok) expect(short.errors.name).toBe("invalid");
    if (!long.ok) expect(long.errors.name).toBe("too_long");
    if (!numeric.ok) expect(numeric.errors.name).toBe("invalid");
  });

  it("bounds brokerage, strips control characters, and keeps an 80-character name", () => {
    const name = `A${"b".repeat(79)}`;
    const ok = validateDemoRequest(validBody({ name: `\u0000${name}\n`, brokerage: "  Palm Crest  " }));
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.value.name).toBe(name);
    expect(ok.value.brokerage).toBe("Palm Crest");
    const tooLong = validateDemoRequest(validBody({ brokerage: "x".repeat(121) }));
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.errors.brokerage).toBe("too_long");
  });

  it("rejects numbers that are not valid UAE or international phones", () => {
    for (const whatsapp of ["123", "not-a-phone", "+1 201", "050"]) {
      const result = validateDemoRequest(validBody({ whatsapp }));
      expect(result.ok, whatsapp).toBe(false);
      if (!result.ok) expect(result.errors.whatsapp).toBe("invalid");
    }
    const international = validateDemoRequest(validBody({ whatsapp: "+971501234567" }));
    expect(international.ok).toBe(true);
    if (international.ok) expect(international.value.whatsapp).toBe("+971501234567");
  });

  it("rejects unknown agent bands and locales", () => {
    const agents = validateDemoRequest(validBody({ agents: "10" }));
    const locale = validateDemoRequest(validBody({ locale: "EN" }));
    expect(agents.ok).toBe(false);
    expect(locale.ok).toBe(false);
    if (!agents.ok) expect(agents.errors.agents).toBe("invalid");
    if (!locale.ok) expect(locale.errors.locale).toBe("invalid");
  });

  it("keeps lead volume optional and caps it at 40 characters", () => {
    const missing = validateDemoRequest(validBody());
    const blank = validateDemoRequest(validBody({ leadVolume: "   " }));
    const ok = validateDemoRequest(validBody({ leadVolume: " about 40 portal leads " }));
    const long = validateDemoRequest(validBody({ leadVolume: "x".repeat(41) }));
    expect(missing.ok && blank.ok && ok.ok).toBe(true);
    if (missing.ok) expect(missing.value.leadVolume).toBeNull();
    if (blank.ok) expect(blank.value.leadVolume).toBeNull();
    if (ok.ok) expect(ok.value.leadVolume).toBe("about 40 portal leads");
    expect(long.ok).toBe(false);
    if (!long.ok) expect(long.errors.leadVolume).toBe("too_long");
  });

  it("requires page paths to start with / and stay within 200 characters", () => {
    const missing = validateDemoRequest(validBody());
    const ok = validateDemoRequest(validBody({ pagePath: "/ar" }));
    const bad = validateDemoRequest(validBody({ pagePath: "https://example.com" }));
    const long = validateDemoRequest(validBody({ pagePath: `/${"a".repeat(200)}` }));
    expect(missing.ok && ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.pagePath).toBe("/ar");
    expect(bad.ok).toBe(false);
    expect(long.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.pagePath).toBe("invalid");
    if (!long.ok) expect(long.errors.pagePath).toBe("too_long");
  });

  it("keeps only the utm whitelist", () => {
    const ok = validateDemoRequest(
      validBody({ utm: { source: "meta", medium: "cpc", campaign: "pilot", term: "dubai", content: "hero" } }),
    );
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value.utm).toEqual({ source: "meta", medium: "cpc", campaign: "pilot", term: "dubai", content: "hero" });
    }
    const extra = validateDemoRequest(validBody({ utm: { source: "meta", ref: "secret" } }));
    const huge = validateDemoRequest(validBody({ utm: { campaign: "c".repeat(101) } }));
    const array = validateDemoRequest(validBody({ utm: ["meta"] }));
    const numeric = validateDemoRequest(validBody({ utm: { source: 1 } }));
    expect(extra.ok).toBe(false);
    expect(huge.ok).toBe(false);
    expect(array.ok).toBe(false);
    expect(numeric.ok).toBe(false);
    if (!extra.ok) expect(extra.errors.utm).toBe("invalid");
    if (!huge.ok) expect(huge.errors.utm).toBe("too_long");
    if (!array.ok) expect(array.errors.utm).toBe("invalid");
    if (!numeric.ok) expect(numeric.errors.utm).toBe("invalid");
  });

  it("does not treat email or message as fields", () => {
    const result = validateDemoRequest(validBody({ email: "a@b.c", message: "hello" }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).not.toHaveProperty("email");
    expect(result.value).not.toHaveProperty("message");
  });
});

describe("demo request spam controls", () => {
  it("treats a filled honeypot as tripped and blanks as clear", () => {
    expect(honeypotTripped({ website: "http://spam.test" })).toBe(true);
    expect(honeypotTripped({ website: "  " })).toBe(false);
    expect(honeypotTripped({})).toBe(false);
    expect(honeypotTripped({ website: ["http://spam.test"] })).toBe(true);
  });

  it("drops submissions that started less than three seconds ago", () => {
    expect(timeTrapTripped(NOW - 2_999, NOW)).toBe(true);
    expect(timeTrapTripped(NOW - 3_000, NOW)).toBe(false);
    expect(timeTrapTripped(undefined, NOW)).toBe(true);
    expect(timeTrapTripped("not-a-time", NOW)).toBe(true);
    expect(timeTrapTripped(new Date(NOW - 4_000).toISOString(), NOW)).toBe(false);
    expect(timeTrapTripped(String(NOW - 4_000), NOW)).toBe(false);
  });

  it("allows five hits per ten minutes and then blocks until the window slides", () => {
    const limiter = createRateLimiter();
    const start = 1_000_000;
    for (let i = 0; i < 5; i += 1) expect(limiter.allow("ip", "hash", start + i)).toBe(true);
    expect(limiter.allow("ip", "hash", start + 10)).toBe(false);
    expect(limiter.allow("phone", "hash", start + 10)).toBe(true);
    expect(limiter.allow("ip", "hash", start + DEMO_LIMITS.ipWindowMs + 10)).toBe(true);
  });

  it("hashes the client IP and never keeps the raw address", () => {
    expect(clientIp({ realIp: "203.0.113.8", forwardedFor: "198.51.100.1, 10.0.0.1", ip: "127.0.0.1" })).toBe("203.0.113.8");
    expect(clientIp({ forwardedFor: " 198.51.100.1, 10.0.0.1 ", ip: "127.0.0.1" })).toBe("198.51.100.1");
    expect(clientIp({ ip: "127.0.0.1" })).toBe("127.0.0.1");
    expect(clientIp({})).toBe("unknown");
    const hashed = hashIp("203.0.113.8");
    expect(hashed).toHaveLength(32);
    expect(hashed).toBe(createHash("sha256").update("sabbaq-demo:203.0.113.8").digest("hex").slice(0, 32));
    expect(hashed).not.toContain("203.0.113.8");
  });

  it("caps the body at 8 KB", () => {
    expect(bodyTooLarge(String(DEMO_LIMITS.bodyBytes), DEMO_LIMITS.bodyBytes)).toBe(false);
    expect(bodyTooLarge(String(DEMO_LIMITS.bodyBytes + 1), 10)).toBe(true);
    expect(bodyTooLarge("10", DEMO_LIMITS.bodyBytes + 1)).toBe(true);
  });
});

describe("demo request CORS", () => {
  it("allows no cross-origin request when SITE_ORIGINS is unset", () => {
    expect(parseSiteOrigins(undefined)).toEqual([]);
    expect(siteOriginAllowed("https://preview.example", undefined)).toBeNull();
    expect(siteOriginAllowed("https://preview.example", "")).toBeNull();
    expect(siteOriginAllowed(undefined, "https://preview.example")).toBeNull();
    expect(corsHeaders("https://preview.example", undefined)).toEqual({});
  });

  it("allows only origins listed in SITE_ORIGINS", () => {
    const list = "https://site.example, http://localhost:3002/";
    expect(siteOriginAllowed("https://site.example", list)).toBe("https://site.example");
    expect(siteOriginAllowed("http://localhost:3002", list)).toBe("http://localhost:3002");
    expect(siteOriginAllowed("https://evil.example", list)).toBeNull();
    expect(corsHeaders("https://site.example", list)["Access-Control-Allow-Origin"]).toBe("https://site.example");
  });

  it("answers the preflight only for the exact demo-request path", () => {
    const res = mockRes();
    const next = vi.fn();
    process.env.SITE_ORIGINS = "https://site.example";
    demoRequestCorsMiddleware(mockReq("/v1/health", "OPTIONS", "https://site.example"), res, next);
    expect(next).toHaveBeenCalledOnce();
    expect(res.ended).toBe(false);

    const blocked = mockRes();
    const blockedNext = vi.fn();
    delete process.env.SITE_ORIGINS;
    demoRequestCorsMiddleware(mockReq("/v1/public/demo-request", "OPTIONS", "https://site.example"), blocked, blockedNext);
    expect(blockedNext).not.toHaveBeenCalled();
    expect(blocked.statusCode).toBe(204);
    expect(blocked.headers.has("access-control-allow-origin")).toBe(false);

    const allowed = mockRes();
    process.env.SITE_ORIGINS = "https://site.example";
    demoRequestCorsMiddleware(mockReq("/v1/public/demo-request?x=1", "OPTIONS", "https://site.example"), allowed, vi.fn());
    expect(allowed.statusCode).toBe(204);
    expect(allowed.headers.get("access-control-allow-origin")).toBe("https://site.example");
    expect(allowed.headers.get("access-control-allow-methods")).toBe("POST, OPTIONS");
  });

  it("strips a reflected origin on the demo path when the origin is not listed", () => {
    const res = mockRes();
    res.setHeader("Access-Control-Allow-Origin", "https://evil.example");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    const next = vi.fn();
    demoRequestCorsOverride(mockReq("/v1/public/demo-request", "POST", "https://evil.example"), res, next);
    expect(next).toHaveBeenCalledOnce();
    expect(res.headers.has("access-control-allow-origin")).toBe(false);
    expect(res.headers.has("access-control-allow-credentials")).toBe(false);

    const other = mockRes();
    other.setHeader("Access-Control-Allow-Origin", "https://app.example");
    demoRequestCorsOverride(mockReq("/v1/settings", "GET", "https://app.example"), other, vi.fn());
    expect(other.headers.get("access-control-allow-origin")).toBe("https://app.example");
  });
});

describe("demo request handler", () => {
  it("creates one row for a valid submission and logs only id, locale and agents", async () => {
    const db = store();
    const result = await handleDemoRequest(db, http({ userAgent: `Agent/${"u".repeat(250)}` }), { now: NOW });
    expect(result.status).toBe(201);
    expect(result.body).toEqual({ ok: true, saved: true });
    expect(db.demoRequest.create).toHaveBeenCalledOnce();
    const data = db.demoRequest.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      name: "Layla Hassan",
      brokerage: "Palm Crest Properties",
      whatsapp: "+971501234567",
      agents: "1-10",
      locale: "en",
      source: "site",
      status: "new",
    });
    expect(data.ipHash).toBe(hashIp("203.0.113.7"));
    expect(data.ipHash).not.toContain("203.0.113.7");
    expect(data.userAgent).toHaveLength(200);
    expect(data).not.toHaveProperty("email");
    expect(data).not.toHaveProperty("message");
    expect(result.logMessage).toBe("demo-request id=req_1 locale=en agents=1-10");
    expect(result.logMessage).not.toContain("Layla");
    expect(result.logMessage).not.toContain("971");
  });

  it("stores lead volume, page path and whitelisted utm", async () => {
    const db = store();
    const result = await handleDemoRequest(
      db,
      http({
        body: validBody({
          leadVolume: "30-40",
          pagePath: "/en",
          utm: { source: "ig", medium: "paid", other: "no" },
          email: "dropped@example.com",
          message: "please ignore",
        }),
      }),
      { now: NOW },
    );
    expect(result.status).toBe(400);
    const again = await handleDemoRequest(
      db,
      http({
        body: validBody({
          leadVolume: "30-40",
          pagePath: "/en",
          utm: { source: "ig", medium: "paid" },
          email: "dropped@example.com",
          message: "please ignore",
        }),
        realIp: "203.0.113.9",
      }),
      { now: NOW },
    );
    expect(again.status).toBe(201);
    expect(db.demoRequest.create.mock.calls.at(-1)?.[0].data).toMatchObject({
      leadVolume: "30-40",
      pagePath: "/en",
      utm: { source: "ig", medium: "paid" },
      whatsapp: "+971501234567",
    });
  });

  it("flags a honeypot and rejects a fast submission without saving", async () => {
    const db = store();
    const honey = await handleDemoRequest(db, http({ body: validBody({ website: "https://spam.test" }) }), { now: NOW });
    const fast = await handleDemoRequest(
      db,
      http({ body: validBody({ startedAt: NOW - 1000 }), realIp: "203.0.113.10" }),
      { now: NOW },
    );
    const missingClock = await handleDemoRequest(
      db,
      http({ body: validBody({ startedAt: undefined }), realIp: "203.0.113.11" }),
      { now: NOW },
    );
    const neutral = { ok: true, duplicate: false, saved: false };
    expect(honey).toMatchObject({ status: 200, body: neutral, logMessage: "demo-request dropped reason=honeypot" });
    expect(fast).toMatchObject({ status: 200, body: neutral, logMessage: "demo-request dropped reason=too_fast" });
    expect(missingClock).toMatchObject({ status: 200, body: neutral, logMessage: "demo-request dropped reason=too_fast" });
    for (const result of [honey, fast, missingClock]) {
      expect(JSON.stringify(result.body)).not.toMatch(/honeypot|too_fast/);
    }
    expect(db.demoRequest.create).not.toHaveBeenCalled();
  });

  it("returns 400 for an invalid body and 413 for an oversized body", async () => {
    const db = store();
    const invalid = await handleDemoRequest(db, http({ body: validBody({ agents: "500" }) }), { now: NOW });
    const huge = await handleDemoRequest(db, http({ contentLength: "9000", realIp: "203.0.113.12" }), { now: NOW });
    const raw = await handleDemoRequest(
      db,
      http({ contentLength: "10", rawBodyLength: 9000, realIp: "203.0.113.13" }),
      { now: NOW },
    );
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({ ok: false, errors: { agents: "invalid" } });
    expect(huge.status).toBe(413);
    expect(raw.status).toBe(413);
    expect(db.demoRequest.create).not.toHaveBeenCalled();
  });

  it("rate limits by IP hash and by phone", async () => {
    const db = store();
    for (let i = 0; i < 5; i += 1) {
      const result = await handleDemoRequest(db, http({ realIp: "203.0.113.20" }), { now: NOW + i });
      expect(result.status).toBe(201);
    }
    const blockedIp = await handleDemoRequest(
      db,
      http({ body: validBody({ whatsapp: "+971509999999" }), realIp: "203.0.113.20" }),
      { now: NOW + 20 },
    );
    expect(blockedIp.status).toBe(429);
    expect(blockedIp.body).toEqual({ ok: false, error: "rate_limited" });
    expect(blockedIp.headers["Retry-After"]).toMatch(/^[1-9]\d*$/);

    demoRateLimiter.reset();
    for (let i = 0; i < 5; i += 1) {
      const result = await handleDemoRequest(db, http({ realIp: `203.0.113.${30 + i}` }), { now: NOW + 100 + i });
      expect(result.status).toBe(201);
    }
    const blockedPhone = await handleDemoRequest(db, http({ realIp: "203.0.113.40" }), { now: NOW + 200 });
    expect(blockedPhone.status).toBe(429);
    expect(blockedPhone.headers["Retry-After"]).toMatch(/^[1-9]\d*$/);
    expect(db.demoRequest.create).toHaveBeenCalledTimes(10);
  });

  it("keeps the site origin readable on a rate-limited response", async () => {
    const db = store();
    const limiter = createRateLimiter();
    const opts = { now: NOW, siteOrigins: "https://site.example", limiter };
    let result = await handleDemoRequest(db, http({ origin: "https://site.example", realIp: "203.0.113.22" }), opts);
    for (let i = 0; i < 5; i += 1) {
      result = await handleDemoRequest(db, http({ origin: "https://site.example", realIp: "203.0.113.22" }), opts);
    }
    expect(result.status).toBe(429);
    expect(result.headers["Access-Control-Allow-Origin"]).toBe("https://site.example");
    expect(result.headers["Retry-After"]).toMatch(/^[1-9]\d*$/);
  });

  it("rate limits an IP that already stored ten rows in the last hour", async () => {
    const db = store({ count: vi.fn().mockResolvedValue(10) });
    const result = await handleDemoRequest(db, http({ realIp: "203.0.113.50" }), { now: NOW });
    expect(result.status).toBe(429);
    expect(result.headers["Retry-After"]).toBe("3600");
    expect(db.demoRequest.create).not.toHaveBeenCalled();
  });

  it("returns 200 without a duplicate row for the same phone within 24 hours", async () => {
    const db = store({ findFirst: vi.fn().mockResolvedValue({ id: "existing" }) });
    const result = await handleDemoRequest(db, http({ realIp: "203.0.113.60" }), { now: NOW });
    expect(result).toMatchObject({ status: 200, body: { ok: true, duplicate: true } });
    expect(db.demoRequest.create).not.toHaveBeenCalled();
    expect(db.demoRequest.findFirst).toHaveBeenCalledWith({
      where: { whatsapp: "+971501234567", createdAt: { gte: new Date(NOW - DEMO_LIMITS.dedupeMs) } },
      select: { id: true },
    });
  });

  it("returns 500 when the write fails and does not include the payload", async () => {
    const db = store({ create: vi.fn().mockRejectedValue(new Error("db down +971501234567 Layla")) });
    const result = await handleDemoRequest(db, http({ realIp: "203.0.113.70" }), { now: NOW });
    expect(result.status).toBe(500);
    expect(result.body).toEqual({ ok: false });
    expect(JSON.stringify(result)).not.toContain("Layla");
    expect(JSON.stringify(result)).not.toContain("971");
  });

  it("rejects cross-origin posts unless the origin is listed", async () => {
    const db = store();
    const closed = await handleDemoRequest(db, http({ origin: "https://site.example", realIp: "203.0.113.80" }), {
      now: NOW,
      siteOrigins: "",
    });
    expect(closed.status).toBe(403);
    expect(closed.headers).toEqual({});
    expect(db.demoRequest.create).not.toHaveBeenCalled();

    const open = await handleDemoRequest(db, http({ origin: "https://site.example", realIp: "203.0.113.81" }), {
      now: NOW,
      siteOrigins: "https://site.example",
    });
    expect(open.status).toBe(201);
    expect(open.headers["Access-Control-Allow-Origin"]).toBe("https://site.example");
  });

  it("lets the controller create, swallow a honeypot, and refuse a duplicate", async () => {
    const db = store();
    const controller = new PublicDemoController(db as unknown as PrismaService);
    const created = await controller.demoRequest(mockExpress(http()), mockRes());
    expect(created).toEqual({ ok: true, saved: true });

    const honeyRes = mockRes();
    await expect(
      controller.demoRequest(mockExpress(http({ body: validBody({ website: "spam" }), realIp: "203.0.113.90" })), honeyRes),
    ).rejects.toMatchObject({ status: 200, response: { ok: true, duplicate: false, saved: false } });
    expect(honeyRes.headers.get("access-control-allow-origin")).toBeUndefined();

    db.demoRequest.findFirst.mockResolvedValue({ id: "existing" });
    await expect(
      controller.demoRequest(mockExpress(http({ realIp: "203.0.113.91" })), mockRes()),
    ).rejects.toMatchObject({ status: 200, response: { ok: true, duplicate: true } });
    expect(db.demoRequest.create).toHaveBeenCalledOnce();
  });
});

describe("demo request admin list", () => {
  it("returns rows for a superadmin and refuses everyone else", async () => {
    const rows = [{ id: "req_1", whatsapp: "+971501234567" }];
    const db = store({ findMany: vi.fn().mockResolvedValue(rows) } as never);
    const admin = new DemoRequestAdminController(db as unknown as PrismaService);
    expect(() => admin.list(undefined)).toThrow(ForbiddenException);
    expect(() => admin.list("0")).toThrow(ForbiddenException);
    await expect(admin.list("1")).resolves.toEqual(rows);
    expect(db.demoRequest.findMany).toHaveBeenCalledWith({ orderBy: { createdAt: "desc" }, take: 200 });
  });
});

function mockRes() {
  const headers = new Map<string, string>();
  let statusCode = 200;
  let ended = false;
  return {
    headers,
    get statusCode() {
      return statusCode;
    },
    get ended() {
      return ended;
    },
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
      return this;
    },
    removeHeader(name: string) {
      headers.delete(name.toLowerCase());
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    end() {
      ended = true;
      return this;
    },
  };
}

function mockReq(path: string, method: string, origin?: string) {
  return {
    method,
    path,
    url: path,
    headers: origin ? { origin } : {},
  } as unknown as Parameters<typeof demoRequestCorsMiddleware>[0];
}

function mockExpress(input: DemoRequestHttp) {
  return {
    body: input.body,
    rawBody: input.rawBodyLength === undefined ? undefined : Buffer.alloc(input.rawBodyLength),
    ip: input.ip,
    header(name: string) {
      const headers: Record<string, string | undefined> = {
        "content-length": input.contentLength ?? undefined,
        "content-type": input.contentType ?? undefined,
        origin: input.origin ?? undefined,
        "user-agent": input.userAgent ?? undefined,
        "x-real-ip": input.realIp ?? undefined,
        "x-forwarded-for": input.forwardedFor ?? undefined,
      };
      return headers[name];
    },
  } as unknown as Parameters<PublicDemoController["demoRequest"]>[0];
}
