import { BadRequestException, ConflictException, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_LIMITS } from "../src/admin-demo";
import { AdminConsoleController } from "../src/admin-console.controller";
import { isWebhookEventId, normalizeSlug, operatorIp, parseCreateWorkspace, parseInvite } from "../src/admin-console";
import { AuditLog, cleanIp, safeAuditMeta } from "../src/audit";
import type { AuthService } from "../src/auth.service";
import { DeskGuard, isAdminConsolePath, isAdminKeyPath } from "../src/desk.guard";
import { DeskService } from "../src/desk.service";
import type { GeminiService } from "../src/gemini";
import type { OnboardingService } from "../src/onboarding";
import type { PrismaService } from "../src/prisma.service";
import { permissionFor } from "../src/product-auth";
import type { WebhookInbox } from "../src/webhook-inbox";
import type { WebhookJobs } from "../src/webhook-jobs";
import type { WhatsAppService } from "../src/whatsapp";

const KEY = "k".repeat(ADMIN_LIMITS.keyMin);
const ACTOR = "Waseem@Example.com";
const previousMode = process.env.PRODUCT_MODE;

function req(headers: Record<string, string> = {}, ip = "10.0.0.5") {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { ip, header: (name: string) => lower[name.toLowerCase()] } as never;
}

function authed(extra: Record<string, string> = {}) {
  return req({ authorization: `Bearer ${KEY}`, "x-admin-actor": ACTOR, ...extra });
}

function setup(options: { existingUser?: boolean; inviteFails?: boolean } = {}) {
  const created = {
    id: "ws_new_1",
    slug: "palm-crest",
    name: "Palm Crest Properties LLC",
    brandName: "Palm Crest",
    shadowMode: true,
    timezone: "Asia/Dubai",
  };
  const desk = {
    listWorkspaces: vi.fn().mockResolvedValue([{ id: "demo", slug: "demo", name: "Demo", brandName: "Demo", connected: false }]),
    createWorkspace: vi.fn().mockResolvedValue(created),
  };
  const auditRows: unknown[] = [];
  const audit = new AuditLog({
    auditEvent: { create: vi.fn(async (args: { data: unknown }) => auditRows.push(args.data)) },
  } as unknown as PrismaService);
  const prisma = {
    user: { findUnique: vi.fn().mockResolvedValue(options.existingUser ? { id: "u1" } : null) },
  };
  const auth = {
    invite: vi.fn(async () => {
      if (options.inviteFails) throw new BadRequestException("That email already has a login");
      return { emailed: false as const, link: "https://app.getsabbaq.com/invite/raw-token" };
    }),
  };
  const inbox = {
    list: vi.fn().mockResolvedValue({ events: [{ id: "evt00000001", status: "dead", attempts: 5 }] }),
    retry: vi.fn().mockResolvedValue("evt00000001"),
  };
  const jobs = { enqueue: vi.fn().mockResolvedValue(undefined) };
  const controller = new AdminConsoleController(
    desk as unknown as DeskService,
    audit,
    prisma as unknown as PrismaService,
    auth as unknown as AuthService,
    inbox as unknown as WebhookInbox,
    jobs as unknown as WebhookJobs,
  );
  return { controller, desk, auditRows, prisma, auth, inbox, jobs };
}

beforeEach(() => {
  process.env.ADMIN_API_KEY = KEY;
  process.env.PRODUCT_MODE = "1";
});

afterEach(() => {
  delete process.env.ADMIN_API_KEY;
  if (previousMode === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previousMode;
});

describe("admin console routing", () => {
  it("treats console paths as admin-key routes, not desk or session routes", () => {
    expect(isAdminConsolePath("/v1/admin/console/workspaces")).toBe(true);
    expect(isAdminConsolePath("/admin/console/webhook-events/evt00000001/retry")).toBe(true);
    expect(isAdminConsolePath("/v1/admin/console")).toBe(false);
    expect(isAdminConsolePath("/v1/admin/console/../workspaces")).toBe(false);
    expect(isAdminConsolePath("/v1/admin/workspaces")).toBe(false);
    expect(isAdminKeyPath("/v1/admin/demo-desk")).toBe(true);
    expect(permissionFor("GET", "/v1/admin/console/workspaces")).toBe("public");
    expect(permissionFor("POST", "/v1/admin/console/invites")).toBe("public");
    expect(permissionFor("GET", "/v1/admin/workspaces")).toBe("workspaces");
  });

  it("lets the console past the desk-key guard so the controller's admin key check applies", () => {
    const guard = new DeskGuard();
    const context = (path: string) =>
      ({ switchToHttp: () => ({ getRequest: () => ({ method: "GET", path, url: path, header: () => undefined }) }) }) as never;
    expect(guard.canActivate(context("/v1/admin/console/workspaces"))).toBe(true);
    expect(() => guard.canActivate(context("/v1/admin/workspaces"))).toThrow(UnauthorizedException);
  });
});

describe("admin console auth", () => {
  it("requires the admin key on every route", async () => {
    const { controller, desk, inbox } = setup();
    const anon = req({ "x-admin-actor": ACTOR });
    await expect(controller.workspaces(anon)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(controller.createWorkspace(anon, { name: "A", slug: "aa" })).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(controller.invite(anon, { workspaceId: "demo", email: "a@b.co" })).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(controller.webhookEvents(anon)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(controller.retryWebhookEvent(anon, "evt00000001")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(desk.listWorkspaces).not.toHaveBeenCalled();
    expect(desk.createWorkspace).not.toHaveBeenCalled();
    expect(inbox.retry).not.toHaveBeenCalled();
  });

  it("rejects a missing or malformed actor email", async () => {
    const { controller, desk } = setup();
    const noActor = req({ authorization: `Bearer ${KEY}` });
    await expect(controller.workspaces(noActor)).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.createWorkspace(noActor, { name: "A", slug: "aa" })).rejects.toBeInstanceOf(BadRequestException);
    const bad = req({ authorization: `Bearer ${KEY}`, "x-admin-actor": "not an email" });
    await expect(controller.workspaces(bad)).rejects.toBeInstanceOf(BadRequestException);
    expect(desk.createWorkspace).not.toHaveBeenCalled();
  });

  it("refuses a browser-originated call even with the key", async () => {
    const { controller } = setup();
    await expect(controller.workspaces(authed({ origin: "https://admin.getsabbaq.com" }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});

describe("admin console workspaces", () => {
  it("lists workspaces", async () => {
    const { controller } = setup();
    const result = await controller.workspaces(authed());
    expect(result.ok).toBe(true);
    expect(result.workspaces[0]?.slug).toBe("demo");
  });

  it("creates a workspace, audits it with the actor and operator ip, and invites the owner", async () => {
    const { controller, desk, auditRows, auth } = setup();
    const result = await controller.createWorkspace(authed({ "x-admin-client-ip": "203.0.113.9" }), {
      name: " Palm Crest Properties LLC ",
      brandName: "Palm Crest",
      slug: "Palm Crest",
      ownerEmail: "Owner@PalmCrest.ae",
    });
    expect(desk.createWorkspace).toHaveBeenCalledWith({
      name: "Palm Crest Properties LLC",
      brandName: "Palm Crest",
      slug: "palm-crest",
      ownerEmail: "owner@palmcrest.ae",
    });
    expect(auth.invite).toHaveBeenCalledWith({ email: "owner@palmcrest.ae", role: "owner", workspaceId: "ws_new_1" });
    expect(result.workspace).toMatchObject({ id: "ws_new_1", shadowMode: true, timezone: "Asia/Dubai" });
    expect(result.invite).toEqual({ emailed: false, link: "https://app.getsabbaq.com/invite/raw-token" });
    expect(auditRows).toEqual([
      expect.objectContaining({
        actorEmail: "waseem@example.com",
        action: "workspace.create",
        workspaceId: "ws_new_1",
        ip: "203.0.113.9",
        meta: { slug: "palm-crest", ownerInvited: true },
      }),
      expect.objectContaining({
        actorEmail: "waseem@example.com",
        action: "invite.owner",
        workspaceId: "ws_new_1",
        meta: { invitee: "owner@palmcrest.ae", emailed: false },
      }),
    ]);
    expect(JSON.stringify(auditRows)).not.toContain("raw-token");
  });

  it("validates the body before touching the database", async () => {
    const { controller, desk } = setup();
    await expect(controller.createWorkspace(authed(), { name: "", slug: "" })).rejects.toMatchObject({
      response: { ok: false, errors: { name: "required", slug: "required" } },
    });
    await expect(controller.createWorkspace(authed(), { name: "A", slug: "a" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.createWorkspace(authed(), { name: "A", slug: "ab", ownerEmail: "nope" })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(desk.createWorkspace).not.toHaveBeenCalled();
  });

  it("refuses an owner email that already has a login before creating anything", async () => {
    const { controller, desk, auditRows } = setup({ existingUser: true });
    await expect(
      controller.createWorkspace(authed(), { name: "A", slug: "ab", ownerEmail: "taken@example.com" }),
    ).rejects.toMatchObject({ response: { errors: { ownerEmail: "taken" } } });
    expect(desk.createWorkspace).not.toHaveBeenCalled();
    expect(auditRows).toHaveLength(0);
  });

  it("keeps the workspace and reports the invite error when the invite fails afterwards", async () => {
    const { controller, auditRows } = setup({ inviteFails: true });
    const result = await controller.createWorkspace(authed(), { name: "A", slug: "ab", ownerEmail: "o@example.com" });
    expect(result.workspace.id).toBe("ws_new_1");
    expect(result.invite).toBeNull();
    expect(result.inviteError).toBe("That email already has a login");
    expect(auditRows).toHaveLength(1);
  });

  it("does not invite outside product mode", async () => {
    delete process.env.PRODUCT_MODE;
    const { controller, auth } = setup();
    const result = await controller.createWorkspace(authed(), { name: "A", slug: "ab", ownerEmail: "o@example.com" });
    expect(auth.invite).not.toHaveBeenCalled();
    expect(result.inviteSkipped).toBe("demo_mode");
  });
});

describe("admin console invites", () => {
  it("invites an owner and writes an audit row", async () => {
    const { controller, auth, auditRows } = setup();
    const result = await controller.invite(authed(), { workspaceId: "ws_new_1", email: "Owner@Example.com" });
    expect(auth.invite).toHaveBeenCalledWith({ email: "owner@example.com", role: "owner", workspaceId: "ws_new_1" });
    expect(result.invite.emailed).toBe(false);
    expect(auditRows).toEqual([expect.objectContaining({ action: "invite.owner", workspaceId: "ws_new_1" })]);
  });

  it("rejects a bad body and does not audit a failed invite", async () => {
    const { controller, auth, auditRows } = setup({ inviteFails: true });
    await expect(controller.invite(authed(), { workspaceId: "bad id!", email: "x" })).rejects.toMatchObject({
      response: { errors: { workspaceId: "invalid", email: "invalid" } },
    });
    expect(auth.invite).not.toHaveBeenCalled();
    await expect(controller.invite(authed(), { workspaceId: "demo", email: "o@example.com" })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(auditRows).toHaveLength(0);
  });
});

describe("admin console webhook inbox", () => {
  it("lists unresolved rows", async () => {
    const { controller } = setup();
    const result = await controller.webhookEvents(authed());
    expect(result.events).toHaveLength(1);
  });

  it("retries one row, audits it, then enqueues it", async () => {
    const { controller, inbox, jobs, auditRows } = setup();
    const result = await controller.retryWebhookEvent(authed(), "evt00000001");
    expect(result).toEqual({ ok: true, id: "evt00000001", status: "pending" });
    expect(inbox.retry).toHaveBeenCalledWith("evt00000001");
    expect(jobs.enqueue).toHaveBeenCalledWith(["evt00000001"]);
    expect(auditRows).toEqual([expect.objectContaining({ action: "webhook.retry", targetId: "evt00000001" })]);
  });

  it("rejects a malformed id without calling the inbox", async () => {
    const { controller, inbox } = setup();
    await expect(controller.retryWebhookEvent(authed(), "../../x")).rejects.toBeInstanceOf(BadRequestException);
    expect(inbox.retry).not.toHaveBeenCalled();
  });
});

describe("console parsing and audit hygiene", () => {
  it("normalises slugs and validates ids", () => {
    expect(normalizeSlug("  Palm   Crest!! ")).toBe("palm-crest");
    expect(normalizeSlug("---")).toBe("");
    expect(isWebhookEventId("clh0abcd1234")).toBe(true);
    expect(isWebhookEventId("short")).toBe(false);
    expect(parseCreateWorkspace({ name: "A", slug: "x".repeat(49) })).toMatchObject({ errors: { slug: "too_long" } });
    expect(parseCreateWorkspace({ name: "A", slug: "ab" })).toEqual({
      ok: true,
      value: { name: "A", brandName: "A", slug: "ab", ownerEmail: null },
    });
    expect(parseInvite([])).toMatchObject({ ok: false, errors: { body: "invalid" } });
  });

  it("strips credential-like meta keys and keeps only ip literals", () => {
    expect(safeAuditMeta({ slug: "a", token: "t", password: "p", leadPhone: "+971", inviteLink: "x", code: "c" })).toEqual({
      slug: "a",
    });
    expect(safeAuditMeta({ token: "t" })).toBeUndefined();
    expect(cleanIp("203.0.113.9")).toBe("203.0.113.9");
    expect(cleanIp("2001:db8::1")).toBe("2001:db8::1");
    expect(cleanIp("<script>")).toBeNull();
    expect(operatorIp(req({ "x-admin-client-ip": "bad value" }, "::1"))).toBe("::1");
  });
});

describe("DeskService.createWorkspace defaults", () => {
  function deskWith(create: (args: { data: Record<string, unknown> }) => Promise<unknown>) {
    const prisma = { workspace: { findUnique: vi.fn(), create: vi.fn(create) } };
    return {
      prisma,
      desk: new DeskService(
        prisma as unknown as PrismaService,
        {} as WhatsAppService,
        {} as GeminiService,
        {} as OnboardingService,
      ),
    };
  }

  it("creates in shadow mode on Dubai time with both languages", async () => {
    const { desk, prisma } = deskWith(async ({ data }) => ({ id: "ws1", ...data }));
    await desk.createWorkspace({ name: "Palm Crest", slug: "palm-crest", brandName: "" });
    const data = prisma.workspace.create.mock.calls[0]?.[0].data;
    expect(data).toMatchObject({
      slug: "palm-crest",
      brandName: "Palm Crest",
      shadowMode: true,
      timezone: "Asia/Dubai",
      languages: ["en", "ar"],
      simulatorEnabled: false,
    });
  });

  it("turns a slug collision into a 409", async () => {
    const { desk } = deskWith(async () => {
      throw Object.assign(new Error("Unique constraint failed"), { code: "P2002", meta: { target: ["slug"] } });
    });
    await expect(desk.createWorkspace({ name: "A", slug: "taken", brandName: "A" })).rejects.toBeInstanceOf(ConflictException);
  });
});
