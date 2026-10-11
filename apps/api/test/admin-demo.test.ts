import { BadRequestException, ForbiddenException, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADMIN_LIMITS,
  adminAuthorized,
  adminDemoCorsMiddleware,
  adminDemoCorsOverride,
  browserCall,
  configuredAdminKey,
  demoDeskWhere,
  parseListQuery,
  parseUpdateBody,
  phoneNeedles,
  readBearer,
  secretsEqual,
  updateData,
  type DemoDeskRecord,
} from "../src/modules/admin/admin-demo";
import { AdminApiKeyGuard, AdminDemoDeskController, assertAdminCaller } from "../src/modules/admin/admin-demo.controller";
import { DeskGuard } from "../src/modules/desk/desk.guard";
import type { PrismaService } from "../src/modules/common/prisma.service";

const KEY = "a".repeat(ADMIN_LIMITS.keyMin);
const ID = "clh0demo0000000000000001";

function caller(headers: Record<string, string> = {}) {
  return {
    header(name: string) {
      return headers[name.toLowerCase()];
    },
  };
}

function authed(extra: Record<string, string> = {}) {
  return caller({ authorization: `Bearer ${KEY}`, ...extra });
}

function row(overrides: Partial<DemoDeskRecord> = {}): DemoDeskRecord {
  return {
    id: ID,
    createdAt: new Date("2026-10-08T06:00:00.000Z"),
    name: "Layla Hassan",
    brokerage: "Palm Crest Properties",
    whatsapp: "+971501234567",
    agents: "11-30",
    leadVolume: "120",
    locale: "en",
    status: "new",
    notes: null,
    statusUpdatedAt: null,
    updatedAt: new Date("2026-10-08T06:00:00.000Z"),
    updatedBy: null,
    ...overrides,
  };
}

function db(seed?: {
  rows?: DemoDeskRecord[];
  total?: number;
  newCount?: number;
  existing?: DemoDeskRecord | null;
}) {
  const rows = seed?.rows ?? [row()];
  const findMany = vi.fn().mockResolvedValue(rows);
  const count = vi
    .fn()
    .mockResolvedValueOnce(seed?.total ?? rows.length)
    .mockResolvedValueOnce(seed?.newCount ?? 3);
  const findUnique = vi.fn().mockResolvedValue(seed && "existing" in seed ? seed.existing : row());
  const update = vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
    row({
      status: typeof data.status === "string" ? data.status : "new",
      notes: data.notes === undefined ? null : (data.notes as string | null),
      updatedBy: data.updatedBy as string,
      statusUpdatedAt: (data.statusUpdatedAt as Date | undefined) ?? null,
      updatedAt: new Date("2026-10-08T10:00:00.000Z"),
    }),
  );
  return { demoRequest: { findMany, count, findUnique, update } };
}

beforeEach(() => {
  process.env.ADMIN_API_KEY = KEY;
});

afterEach(() => {
  delete process.env.ADMIN_API_KEY;
});

describe("admin api key", () => {
  it("requires a bearer token and a configured key of at least 32 characters", () => {
    expect(configuredAdminKey(undefined)).toBeNull();
    expect(configuredAdminKey("short")).toBeNull();
    expect(configuredAdminKey(`  ${KEY}  `)).toBe(KEY);
    expect(readBearer(undefined)).toBeNull();
    expect(readBearer("Basic abc")).toBeNull();
    expect(readBearer(`Bearer ${KEY}`)).toBe(KEY);
    expect(adminAuthorized(undefined, KEY)).toBe(false);
    expect(adminAuthorized("Bearer wrong-key-wrong-key-wrong-key", KEY)).toBe(false);
    expect(adminAuthorized(`Bearer ${KEY}`, undefined)).toBe(false);
    expect(adminAuthorized(`Bearer ${KEY}`, "too-short")).toBe(false);
    expect(adminAuthorized(`Bearer ${KEY}`, KEY)).toBe(true);
    expect(secretsEqual(KEY, KEY)).toBe(true);
    expect(secretsEqual(KEY, `${KEY}x`)).toBe(false);
  });

  it("rejects missing, wrong, and browser calls", () => {
    const guard = new AdminApiKeyGuard();
    const context = (req: ReturnType<typeof caller>) =>
      ({ switchToHttp: () => ({ getRequest: () => req }) }) as never;
    expect(() => guard.canActivate(context(caller()))).toThrow(UnauthorizedException);
    expect(() => assertAdminCaller(authed({ authorization: "Bearer nope-nope-nope-nope-nope-nope" }))).toThrow(
      UnauthorizedException,
    );
    delete process.env.ADMIN_API_KEY;
    expect(() => assertAdminCaller(authed())).toThrow(UnauthorizedException);
    process.env.ADMIN_API_KEY = KEY;
    expect(browserCall("https://admin.getsabbaq.com", undefined)).toBe(true);
    expect(browserCall(undefined, "cross-site")).toBe(true);
    expect(browserCall(undefined, undefined)).toBe(false);
    expect(() => assertAdminCaller(authed({ origin: "https://admin.getsabbaq.com" }))).toThrow(ForbiddenException);
    expect(() => assertAdminCaller(authed({ "sec-fetch-site": "same-origin" }))).toThrow(ForbiddenException);
    expect(guard.canActivate(context(authed()))).toBe(true);
  });
});

describe("demo desk queries", () => {
  it("filters by status and searches name, brokerage, and phone", () => {
    const parsed = parseListQuery({ status: "contacted", q: "  Layla  ", page: "2", pageSize: "10" });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value).toEqual({ status: "contacted", q: "Layla", page: 2, pageSize: 10 });
    expect(demoDeskWhere(parsed.value)).toEqual({
      status: "contacted",
      OR: [
        { name: { contains: "Layla", mode: "insensitive" } },
        { brokerage: { contains: "Layla", mode: "insensitive" } },
        { whatsapp: { contains: "Layla", mode: "insensitive" } },
      ],
    });
  });

  it("adds UAE needle matches for local phone search", () => {
    expect(phoneNeedles("050 123 4567")).toEqual(["0501234567", "971501234567"]);
    const parsed = parseListQuery({ q: "+971 50 123 4567" });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const where = demoDeskWhere(parsed.value);
    expect(where.OR).toEqual(
      expect.arrayContaining([{ whatsapp: { contains: "971501234567" } }]),
    );
  });

  it("rejects an unknown status, a huge page, and an over-long search", () => {
    expect(parseListQuery({ status: "qualified" })).toMatchObject({ ok: false, errors: { status: "invalid" } });
    expect(parseListQuery({ status: "NEW" })).toMatchObject({ ok: false, errors: { status: "invalid" } });
    expect(parseListQuery({ page: "0" })).toMatchObject({ ok: false, errors: { page: "invalid" } });
    expect(parseListQuery({ pageSize: "500" })).toMatchObject({ ok: false, errors: { pageSize: "invalid" } });
    expect(parseListQuery({ q: "x".repeat(ADMIN_LIMITS.queryMax + 1) })).toMatchObject({
      ok: false,
      errors: { q: "too_long" },
    });
    const open = parseListQuery({});
    expect(open.ok).toBe(true);
    if (!open.ok) return;
    expect(open.value.page).toBe(1);
    expect(open.value.pageSize).toBe(ADMIN_LIMITS.pageSizeDefault);
    expect(demoDeskWhere(open.value)).toEqual({});
  });
});

describe("demo desk updates", () => {
  it("accepts the five statuses and notes, and rejects anything else", () => {
    expect(parseUpdateBody({ status: "booked", notes: "  Called\nback  " })).toEqual({
      ok: true,
      value: { status: "booked", notes: "Called\nback" },
    });
    for (const status of ["new", "contacted", "booked", "won", "lost"]) {
      expect(parseUpdateBody({ status }).ok).toBe(true);
    }
    expect(parseUpdateBody({ status: "pending" })).toMatchObject({ ok: false, errors: { status: "invalid" } });
    expect(parseUpdateBody({ status: "" })).toMatchObject({ ok: false, errors: { status: "invalid" } });
    expect(parseUpdateBody({})).toMatchObject({ ok: false, errors: { body: "required" } });
    expect(parseUpdateBody({ name: "nope" })).toMatchObject({ ok: false, errors: { name: "invalid" } });
    expect(parseUpdateBody({ notes: "x".repeat(ADMIN_LIMITS.notesMax + 1) })).toMatchObject({
      ok: false,
      errors: { notes: "too_long" },
    });
    expect(parseUpdateBody([])).toMatchObject({ ok: false, errors: { body: "invalid" } });
    const cleared = parseUpdateBody({ notes: "   " });
    expect(cleared).toEqual({ ok: true, value: { notes: "" } });
  });

  it("stamps the actor and status time only when status changes", () => {
    const now = new Date("2026-10-08T10:04:00.000Z");
    expect(updateData({ status: "won", notes: "Closed" }, "waseem@example.com", now)).toEqual({
      updatedBy: "waseem@example.com",
      status: "won",
      statusUpdatedAt: now,
      notes: "Closed",
    });
    expect(updateData({ notes: "" }, "waseem@example.com", now)).toEqual({
      updatedBy: "waseem@example.com",
      notes: null,
    });
  });
});

describe("demo desk controller", () => {
  it("lists newest first with the filter and the new-request count", async () => {
    const store = db({ rows: [row({ name: "محمد العلي" })], total: 1, newCount: 4 });
    const controller = new AdminDemoDeskController(store as unknown as PrismaService);
    const result = await controller.list(authed() as never, "new", "محمد", "1", "25");
    expect(result.newCount).toBe(4);
    expect(result.total).toBe(1);
    expect(result.items[0]?.name).toBe("محمد العلي");
    expect(result.items[0]?.createdAt).toBe("2026-10-08T06:00:00.000Z");
    expect(store.demoRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: { createdAt: "desc" },
        skip: 0,
        take: 25,
        where: demoDeskWhere({ status: "new", q: "محمد", page: 1, pageSize: 25 }),
      }),
    );
    const select = store.demoRequest.findMany.mock.calls[0]?.[0].select;
    expect(select.ipHash).toBeUndefined();
    expect(select.userAgent).toBeUndefined();
    expect(select.notes).toBe(true);
  });

  it("requires auth on list and update, and validates status", async () => {
    const store = db();
    const controller = new AdminDemoDeskController(store as unknown as PrismaService);
    await expect(controller.list(caller() as never, undefined, undefined, undefined, undefined)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(controller.update(ID, { status: "qualified" }, authed() as never)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(controller.update("nope", { status: "new" }, authed() as never)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(controller.update(ID, { status: "won" }, authed() as never)).rejects.toBeInstanceOf(BadRequestException);
    expect(store.demoRequest.update).not.toHaveBeenCalled();
  });

  it("updates status and notes for a known row and records who", async () => {
    const store = db();
    const controller = new AdminDemoDeskController(store as unknown as PrismaService);
    const saved = await controller.update(
      ID,
      { status: "contacted", notes: "واتساب غداً" },
      authed({ "x-admin-actor": "waseem@example.com" }) as never,
    );
    expect(saved.item.status).toBe("contacted");
    expect(saved.item.notes).toBe("واتساب غداً");
    expect(saved.item.updatedBy).toBe("waseem@example.com");
    expect(store.demoRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: ID },
        data: expect.objectContaining({
          status: "contacted",
          notes: "واتساب غداً",
          updatedBy: "waseem@example.com",
          statusUpdatedAt: expect.any(Date),
        }),
      }),
    );
  });

  it("returns 404 when the row is gone", async () => {
    const store = db({ existing: null });
    const controller = new AdminDemoDeskController(store as unknown as PrismaService);
    await expect(
      controller.update(ID, { notes: "hello" }, authed({ "x-admin-actor": "waseem@example.com" }) as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(store.demoRequest.update).not.toHaveBeenCalled();
  });
});

describe("demo desk and PRODUCT_MODE", () => {
  const previousMode = process.env.PRODUCT_MODE;

  afterEach(() => {
    if (previousMode === undefined) delete process.env.PRODUCT_MODE;
    else process.env.PRODUCT_MODE = previousMode;
  });

  it("lists, updates, and guards the same routes with PRODUCT_MODE on or off", async () => {
    delete process.env.PRODUCT_MODE;
    const off = await exerciseDesk();
    process.env.PRODUCT_MODE = "1";
    const on = await exerciseDesk();
    expect(on).toEqual(off);
  });
});

describe("demo desk cors", () => {
  it("does not answer preflight and strips any reflected allow-origin", () => {
    const preflight = mockRes();
    adminDemoCorsMiddleware(mockReq("/v1/admin/demo-desk", "OPTIONS", "https://evil.example"), preflight, () => {
      throw new Error("preflight should stop");
    });
    expect(preflight.statusCode).toBe(404);
    expect(preflight.ended).toBe(true);
    expect(preflight.headers.get("access-control-allow-origin")).toBeUndefined();

    const passed = mockRes();
    let continued = false;
    adminDemoCorsMiddleware(mockReq("/v1/public/demo-request", "OPTIONS"), passed, () => {
      continued = true;
    });
    expect(continued).toBe(true);

    const stripped = mockRes();
    stripped.setHeader("Access-Control-Allow-Origin", "https://evil.example");
    stripped.setHeader("Access-Control-Allow-Credentials", "true");
    adminDemoCorsOverride(mockReq("/v1/admin/demo-desk/clh0demo0000000000000001", "PATCH"), stripped, () => undefined);
    expect(stripped.headers.get("access-control-allow-origin")).toBeUndefined();
    expect(stripped.headers.get("access-control-allow-credentials")).toBeUndefined();

    const kept = mockRes();
    kept.setHeader("Access-Control-Allow-Origin", "https://getsabbaq.com");
    adminDemoCorsOverride(mockReq("/v1/public/demo-request", "POST"), kept, () => undefined);
    expect(kept.headers.get("access-control-allow-origin")).toBe("https://getsabbaq.com");
  });
});

async function exerciseDesk() {
  const store = db({ rows: [row({ name: "محمد العلي" })], total: 1, newCount: 2 });
  const controller = new AdminDemoDeskController(store as unknown as PrismaService);
  const listed = await controller.list(authed() as never, "contacted", "محمد", "1", "25");
  const saved = await controller.update(
    ID,
    { status: "booked", notes: "واتساب غداً" },
    authed({ "x-admin-actor": "waseem@example.com" }) as never,
  );
  const guard = new DeskGuard();
  let legacy: string;
  try {
    guard.canActivate(guardContext("/v1/admin/demo-requests", "GET"));
    legacy = "allowed";
  } catch (err) {
    legacy = err instanceof UnauthorizedException ? "unauthorized" : "other";
  }
  return {
    listed: withoutStamp(listed),
    saved: withoutStamp(saved),
    update: withoutStamp(store.demoRequest.update.mock.calls),
    deskAllowed: guard.canActivate(guardContext("/v1/admin/demo-desk", "GET")) === true,
    patchAllowed: guard.canActivate(guardContext("/v1/admin/demo-desk/clh0demo0000000000000001", "PATCH")) === true,
    publicPost: guard.canActivate(guardContext("/v1/public/demo-request", "POST")) === true,
    legacyList: legacy,
  };
}

function withoutStamp(value: unknown): unknown {
  if (value instanceof Date) return "date";
  if (Array.isArray(value)) return value.map(withoutStamp);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, key === "statusUpdatedAt" && typeof entry === "string" ? "date" : withoutStamp(entry)]),
    );
  }
  return value;
}

function guardContext(path: string, method: string) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        method,
        path,
        url: path,
        header: () => undefined,
      }),
    }),
  } as never;
}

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
  } as unknown as Parameters<typeof adminDemoCorsMiddleware>[0];
}
