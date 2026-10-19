import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";
import { signDeskSession } from "../src/modules/auth/signed-session";
import { afterEach, describe, expect, it } from "vitest";
import type { AuthService } from "../src/modules/auth/auth.service";
import { DeskGuard } from "../src/modules/desk/desk.guard";
import { loadConfig } from "../src/modules/common/config";
import { ProductAuthGuard } from "../src/modules/auth/product-auth.guard";
import { defaultMembership } from "../src/modules/workspace/membership";
import {
  authorizeProductRequest,
  permissionFor,
  roleAllows,
  type SessionUser,
} from "../src/modules/auth/product-auth";

const secret = "product-session-secret-32-characters";
const envKeys = ["PRODUCT_MODE", "SESSION_SECRET"] as const;
const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]])) as Record<string, string | undefined>;

afterEach(() => {
  for (const key of envKeys) {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }
});

const manager: SessionUser = {
  id: "user-manager",
  email: "manager@broker.example",
  role: "manager",
  superadmin: false,
  sessionVersion: 1,
  workspaceId: "ws-own",
};

const owner: SessionUser = { ...manager, id: "user-owner", email: "owner@broker.example", role: "owner" };
const root: SessionUser = {
  id: "user-root",
  email: "root@sabbaq.example",
  role: "owner",
  superadmin: true,
  sessionVersion: 4,
  workspaceId: null,
};

function users(rows: SessionUser[]) {
  return async (email: string) => rows.find((row) => row.email === email) ?? null;
}

function tokenFor(
  user: SessionUser,
  extra?: { workspaceId?: string; role?: string; superadmin?: boolean; sessionVersion?: number; membershipId?: string; sid?: string | null },
) {
  return signDeskSession(
    {
      workspaceId: extra?.workspaceId ?? user.workspaceId ?? "",
      role: extra?.role ?? user.role,
      email: user.email,
      superadmin: extra?.superadmin ?? user.superadmin,
      sessionVersion: extra?.sessionVersion ?? user.sessionVersion,
      membershipId: extra?.membershipId,
      ...(extra && "sid" in extra ? { sid: extra.sid } : {}),
    },
    secret,
    5_000_000,
  );
}

function request(method: string, path: string, headers: Record<string, string> = {}) {
  return { method, path, headers, header: (name: string) => headers[name] };
}

describe("header spoofing", () => {
  it("rejects a desk key that also sends a workspace and superadmin header", async () => {
    process.env.PRODUCT_MODE = "1";
    const guard = new DeskGuard();
    const key = loadConfig().internalKey;
    const ctx = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: "GET",
          path: "/v1/settings",
          url: "/v1/settings",
          header: (name: string) => (name === "x-desk-key" ? key : name === "x-superadmin" ? "1" : "victim"),
        }),
      }),
    } as unknown as ExecutionContext;
    expect(guard.canActivate(ctx)).toBe(true);

    const req = request("GET", "/v1/settings", { "x-workspace-id": "victim", "x-superadmin": "1" });
    await expect(authorizeProductRequest(req, { secret, loadUser: users([owner]), now: 1 })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(req.headers["x-workspace-id"]).toBe("victim");
  });

  it("keeps a manager inside their own workspace when the headers say otherwise", async () => {
    process.env.PRODUCT_MODE = "1";
    const req = request("GET", "/v1/costs", {
      "x-workspace-id": "victim",
      "x-superadmin": "1",
      "x-desk-role": "owner",
      "x-desk-session": tokenFor(manager, { workspaceId: "victim", role: "owner", superadmin: true }),
    });
    await expect(authorizeProductRequest(req, { secret, loadUser: users([manager]), now: 1 })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(req.headers["x-workspace-id"]).toBe("ws-own");
    expect(req.headers["x-superadmin"]).toBe("0");
    expect(req.headers["x-desk-role"]).toBe("manager");
  });

  it("uses the database role, not the role written into the signed cookie", async () => {
    process.env.PRODUCT_MODE = "1";
    const req = request("POST", "/v1/whatsapp/signup", {
      "x-workspace-id": "victim",
      "x-desk-session": tokenFor(manager, { role: "owner", superadmin: true, workspaceId: "victim" }),
    });
    await expect(authorizeProductRequest(req, { secret, loadUser: users([manager]), now: 1 })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(req.headers["x-workspace-id"]).toBe("ws-own");
  });

  it("lets a superadmin open the workspace named in the signed session", async () => {
    process.env.PRODUCT_MODE = "1";
    const req = request("GET", "/v1/settings", {
      "x-workspace-id": "victim",
      "x-superadmin": "0",
      "x-desk-session": tokenFor(root, { workspaceId: "ws-north" }),
    });
    await authorizeProductRequest(req, { secret, loadUser: users([root]), now: 1 });
    expect(req.headers["x-workspace-id"]).toBe("ws-north");
    expect(req.headers["x-superadmin"]).toBe("1");
  });

  it("returns 401 when a signed superadmin has not chosen a workspace", async () => {
    process.env.PRODUCT_MODE = "1";
    const req = request("GET", "/v1/conversations", {
      "x-workspace-id": "victim",
      "x-desk-session": tokenFor(root, { workspaceId: "" }),
    });
    await expect(authorizeProductRequest(req, { secret, loadUser: users([root]), now: 1 })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("keeps a superadmin on the claim workspace even when they also have a home workspace", async () => {
    process.env.PRODUCT_MODE = "1";
    const home = { ...root, workspaceId: "ws-home" };
    const req = request("GET", "/v1/agents", {
      "x-workspace-id": "victim",
      "x-desk-session": tokenFor(home, { workspaceId: "ws-north" }),
    });
    await authorizeProductRequest(req, { secret, loadUser: users([home]), now: 1 });
    expect(req.headers["x-workspace-id"]).toBe("ws-north");
    expect(req.headers["x-superadmin"]).toBe("1");
  });

  it("lets a superadmin use their own workspace when the signed claim is blank", async () => {
    process.env.PRODUCT_MODE = "1";
    const home = { ...root, workspaceId: "ws-home" };
    const req = request("GET", "/v1/settings", {
      "x-workspace-id": "victim",
      "x-desk-session": tokenFor(home, { workspaceId: "  " }),
    });
    await authorizeProductRequest(req, { secret, loadUser: users([home]), now: 1 });
    expect(req.headers["x-workspace-id"]).toBe("ws-home");
    expect(req.headers["x-superadmin"]).toBe("1");
  });

  it("still requires a workspace when a superadmin has neither a claim nor a user workspace", async () => {
    process.env.PRODUCT_MODE = "1";
    const blank = { ...root, workspaceId: "   " };
    for (const path of ["/v1/conversations", "/v1/metrics", "/v1/settings", "/v1/agents"]) {
      const req = request("GET", path, { "x-desk-session": tokenFor(blank, { workspaceId: "" }) });
      await expect(authorizeProductRequest(req, { secret, loadUser: users([blank]), now: 1 })).rejects.toThrow(
        "Workspace required",
      );
    }
    const req = request("GET", "/v1/session", { "x-desk-session": tokenFor(root, { workspaceId: "" }) });
    await authorizeProductRequest(req, { secret, loadUser: users([root]), now: 1 });
    expect(req.headers["x-superadmin"]).toBe("1");
    expect(req.headers["x-workspace-id"]).toBe("");
  });

  it("refuses the old workspace admin routes to every session, superadmin included", async () => {
    process.env.PRODUCT_MODE = "1";
    for (const [method, path] of [
      ["GET", "/v1/admin/workspaces"],
      ["POST", "/v1/admin/workspaces"],
      ["POST", "/v1/admin/users"],
      ["POST", "/v1/admin/invites"],
      ["GET", "/v1/admin/superadmin/webhook-events"],
      ["POST", "/v1/admin/superadmin/webhook-events/evt_1/retry"],
    ] as const) {
      for (const token of [tokenFor(root, { workspaceId: "" }), tokenFor(root), tokenFor(owner)]) {
        const req = request(method, path, { "x-superadmin": "1", "x-desk-session": token });
        await expect(authorizeProductRequest(req, { secret, loadUser: users([root, owner]), now: 1 })).rejects.toBeInstanceOf(
          ForbiddenException,
        );
      }
    }
  });

  it("does not let a non-superadmin pick a workspace through the signed claim", async () => {
    process.env.PRODUCT_MODE = "1";
    const req = request("GET", "/v1/conversations", {
      "x-workspace-id": "victim",
      "x-desk-session": tokenFor(manager, { workspaceId: "victim" }),
    });
    await authorizeProductRequest(req, { secret, loadUser: users([manager]), now: 1 });
    expect(req.headers["x-workspace-id"]).toBe("ws-own");
    expect(req.headers["x-superadmin"]).toBe("0");
    expect(req.headers["x-desk-role"]).toBe("manager");
  });

  it("rejects a session after sessionVersion changes", async () => {
    process.env.PRODUCT_MODE = "1";
    const req = request("GET", "/v1/session", { "x-desk-session": tokenFor(owner, { sessionVersion: 0 }) });
    await expect(authorizeProductRequest(req, { secret, loadUser: users([owner]), now: 1 })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("does not apply product checks while PRODUCT_MODE is unset", async () => {
    delete process.env.PRODUCT_MODE;
    const req = request("GET", "/v1/settings", { "x-workspace-id": "demo", "x-superadmin": "1" });
    await authorizeProductRequest(req, { secret, loadUser: async () => null, now: 1 });
    expect(req.headers["x-workspace-id"]).toBe("demo");
    const guard = new ProductAuthGuard({} as AuthService);
    const ctx = { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it("rejects the logged-out session and leaves the other session for that user", async () => {
    process.env.PRODUCT_MODE = "1";
    const revoked = new Set<string>();
    const phone = tokenFor(owner, { sid: "sid-phone" });
    const laptop = tokenFor(owner, { sid: "sid-laptop" });
    const sessionRevoked = async (sid: string) => revoked.has(sid);
    const before = request("GET", "/v1/leads/export", { "x-desk-session": phone });
    await authorizeProductRequest(before, { secret, loadUser: users([owner]), now: 1, sessionRevoked });
    expect(before.headers["x-desk-email"]).toBe(owner.email);

    revoked.add("sid-phone");
    await expect(
      authorizeProductRequest(request("GET", "/v1/leads/export", { "x-desk-session": phone }), {
        secret,
        loadUser: users([owner]),
        now: 1,
        sessionRevoked,
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    const other = request("GET", "/v1/leads/export", { "x-desk-session": laptop });
    await authorizeProductRequest(other, { secret, loadUser: users([owner]), now: 1, sessionRevoked });
    expect(other.headers["x-desk-email"]).toBe(owner.email);
  });

  it("still rejects every old session after sign out everywhere", async () => {
    process.env.PRODUCT_MODE = "1";
    const bumped = { ...owner, sessionVersion: owner.sessionVersion + 1 };
    const sessionRevoked = async () => false;
    for (const sid of ["sid-phone", "sid-laptop"]) {
      await expect(
        authorizeProductRequest(request("GET", "/v1/session", { "x-desk-session": tokenFor(owner, { sid }) }), {
          secret,
          loadUser: users([bumped]),
          now: 1,
          sessionRevoked,
        }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    }
    const fresh = request("GET", "/v1/session", { "x-desk-session": tokenFor(bumped, { sid: "sid-fresh" }) });
    await authorizeProductRequest(fresh, { secret, loadUser: users([bumped]), now: 1, sessionRevoked });
    expect(fresh.headers["x-desk-email"]).toBe(bumped.email);
  });

  it("does not look up a revoked sid while PRODUCT_MODE is unset", async () => {
    delete process.env.PRODUCT_MODE;
    let looked = 0;
    const req = request("GET", "/v1/leads/export", {
      "x-workspace-id": "demo",
      "x-desk-session": tokenFor(owner, { sid: "sid-phone" }),
    });
    await authorizeProductRequest(req, {
      secret,
      loadUser: users([owner]),
      now: 1,
      sessionRevoked: async () => {
        looked += 1;
        return true;
      },
    });
    expect(looked).toBe(0);
    expect(req.headers["x-workspace-id"]).toBe("demo");
    expect(req.headers["x-desk-email"]).toBeUndefined();
  });

  it("keeps a cookie with no session id valid until it expires", async () => {
    process.env.PRODUCT_MODE = "1";
    let looked = 0;
    const req = request("GET", "/v1/leads/export", { "x-desk-session": tokenFor(owner, { sid: null }) });
    await authorizeProductRequest(req, {
      secret,
      loadUser: users([owner]),
      now: 1,
      sessionRevoked: async () => {
        looked += 1;
        return true;
      },
    });
    expect(looked).toBe(0);
    expect(req.headers["x-desk-email"]).toBe(owner.email);
  });
});

describe("role enforcement per endpoint", () => {
  const rows: Array<[string, string, "agent" | "manager" | "owner" | "superadmin", boolean]> = [
    ["GET", "/v1/conversations", "agent", true],
    ["GET", "/v1/conversations/lead-1", "agent", true],
    ["POST", "/v1/conversations/lead-1/reply", "agent", true],
    ["POST", "/v1/conversations/lead-1/approve", "agent", true],
    ["GET", "/v1/settings", "agent", true],
    ["PUT", "/v1/settings", "agent", false],
    ["GET", "/v1/agents", "agent", true],
    ["POST", "/v1/agents", "agent", false],
    ["PATCH", "/v1/agents/agent-1", "agent", false],
    ["POST", "/v1/conversations/lead-1/agent", "agent", true],
    ["GET", "/v1/session/workspaces", "agent", true],
    ["POST", "/v1/session/workspace", "agent", true],
    ["DELETE", "/v1/users/user-1", "agent", false],
    ["POST", "/v1/whatsapp/disconnect", "agent", false],
    ["GET", "/v1/listings", "agent", true],
    ["POST", "/v1/listings", "agent", false],
    ["PATCH", "/v1/listings/lst-1", "agent", false],
    ["GET", "/v1/listings/feed", "agent", false],
    ["GET", "/v1/listings/template", "agent", false],
    ["POST", "/v1/listings/import", "agent", false],
    ["GET", "/v1/metrics", "agent", false],
    ["GET", "/v1/reports/agents", "agent", false],
    ["GET", "/v1/crm/deliveries", "agent", false],
    ["POST", "/v1/crm/test", "agent", false],
    ["POST", "/v1/crm/deliveries/del-1/resend", "agent", false],
    ["GET", "/v1/costs", "agent", false],
    ["POST", "/v1/whatsapp/signup", "agent", false],
    ["GET", "/v1/whatsapp/connection", "agent", false],
    ["GET", "/v1/users", "agent", false],
    ["POST", "/v1/users/invite", "agent", false],
    ["GET", "/v1/session", "agent", true],
    ["GET", "/v1/onboarding", "agent", true],
    ["PUT", "/v1/onboarding", "agent", false],
    ["POST", "/v1/onboarding/profile/complete", "agent", false],
    ["POST", "/v1/onboarding/listings/skip", "agent", false],
    ["GET", "/v1/onboarding", "manager", true],
    ["PUT", "/v1/onboarding", "manager", true],
    ["POST", "/v1/onboarding/team/complete", "manager", true],
    ["PUT", "/v1/onboarding", "owner", true],
    ["GET", "/v1/conversations", "manager", true],
    ["GET", "/v1/conversations/lead-1", "manager", true],
    ["POST", "/v1/conversations/lead-1/reply", "manager", true],
    ["POST", "/v1/conversations/lead-1/approve", "manager", true],
    ["POST", "/v1/conversations/lead-1/agent", "manager", true],
    ["POST", "/v1/conversations/lead-1/handoff", "manager", true],
    ["GET", "/v1/settings", "manager", true],
    ["PUT", "/v1/settings", "manager", true],
    ["GET", "/v1/agents", "manager", true],
    ["POST", "/v1/agents", "manager", true],
    ["PATCH", "/v1/agents/agent-1", "manager", true],
    ["DELETE", "/v1/agents/agent-1", "manager", true],
    ["POST", "/v1/agents/import", "manager", true],
    ["GET", "/v1/listings", "manager", true],
    ["POST", "/v1/listings/import", "manager", true],
    ["POST", "/v1/listings/import-url", "manager", true],
    ["POST", "/v1/playground/turn", "manager", true],
    ["POST", "/v1/playground/turn", "agent", false],
    ["GET", "/v1/playground/turn", "manager", false],
    ["POST", "/v1/knowledge/website", "manager", true],
    ["POST", "/v1/knowledge/website", "agent", false],
    ["GET", "/v1/leads/export", "manager", true],
    ["GET", "/v1/consent/export", "manager", true],
    ["GET", "/v1/metrics", "manager", true],
    ["GET", "/v1/metrics/export", "manager", true],
    ["GET", "/v1/viewings/today", "manager", true],
    ["GET", "/v1/reports/weekly", "manager", true],
    ["GET", "/v1/crm/deliveries", "manager", true],
    ["POST", "/v1/crm/test", "manager", true],
    ["POST", "/v1/crm/deliveries/del-1/resend", "owner", true],
    ["GET", "/v1/reports/weekly", "owner", true],
    ["GET", "/v1/reports/agents", "manager", true],
    ["GET", "/v1/reports/agents", "owner", true],
    ["GET", "/v1/whatsapp/connection", "manager", true],
    ["GET", "/v1/whatsapp/templates", "manager", true],
    ["GET", "/v1/costs", "manager", false],
    ["GET", "/v1/costs", "owner", true],
    ["GET", "/v1/whatsapp/signup", "manager", false],
    ["POST", "/v1/whatsapp/signup", "manager", false],
    ["POST", "/v1/whatsapp/signup", "owner", true],
    ["POST", "/v1/whatsapp/disconnect", "manager", false],
    ["POST", "/v1/whatsapp/disconnect", "owner", true],
    ["POST", "/v1/whatsapp/system-token", "manager", false],
    ["POST", "/v1/whatsapp/templates/sync", "owner", true],
    ["POST", "/v1/whatsapp/templates/submit", "manager", false],
    ["GET", "/v1/users", "manager", false],
    ["GET", "/v1/users", "owner", true],
    ["POST", "/v1/users/invite", "manager", false],
    ["POST", "/v1/users/invite", "owner", true],
    ["DELETE", "/v1/users/user-2", "manager", false],
    ["DELETE", "/v1/users/user-2", "owner", true],
    ["POST", "/v1/users/user-2/reset", "manager", false],
    ["POST", "/v1/users/user-2/reset", "owner", true],
    ["GET", "/v1/admin/workspaces", "owner", false],
    ["GET", "/v1/admin/workspaces", "superadmin", false],
    ["GET", "/v1/admin/superadmin/webhook-events", "owner", false],
    ["GET", "/v1/admin/superadmin/webhook-events", "superadmin", false],
    ["POST", "/v1/admin/superadmin/webhook-events/evt_1/retry", "manager", false],
    ["POST", "/v1/admin/superadmin/webhook-events/evt_1/retry", "superadmin", false],
    ["POST", "/v1/admin/workspaces", "owner", false],
    ["POST", "/v1/admin/workspaces", "superadmin", false],
    ["POST", "/v1/admin/users", "owner", false],
    ["POST", "/v1/admin/users", "superadmin", false],
    ["POST", "/v1/admin/invites", "manager", false],
    ["POST", "/v1/admin/invites", "superadmin", false],
    ["GET", "/v1/admin/console/workspaces", "manager", true],
    ["POST", "/v1/admin/sla-check", "owner", false],
    ["POST", "/v1/admin/sla-check", "superadmin", true],
    ["GET", "/v1/session", "manager", true],
    ["POST", "/v1/auth/revoke", "manager", true],
    ["POST", "/v1/auth/logout", "manager", true],
    ["GET", "/v1/health", "manager", true],
    ["GET", "/api/health", "manager", true],
    ["POST", "/v1/webhooks/whatsapp", "manager", true],
    ["POST", "/v1/public/demo-request", "manager", true],
    ["GET", "/v1/public/signup-status", "manager", true],
    ["GET", "/v1/admin/demo-desk", "manager", true],
  ];

  it.each(rows)("%s %s for %s is %s", (method, path, who, allowed) => {
    const kind = permissionFor(method, path);
    if (kind === "public" || kind === "auth") {
      expect(allowed).toBe(true);
      return;
    }
    if (kind === "deny") {
      expect(allowed).toBe(false);
      return;
    }
    const actor = who === "agent" ? { ...manager, role: "agent" } : who === "manager" ? manager : who === "owner" ? owner : root;
    expect(roleAllows(actor, kind)).toBe(allowed);
  });

  it("blocks an owner from listing workspaces even with a spoofed superadmin header", async () => {
    process.env.PRODUCT_MODE = "1";
    const req = request("GET", "/admin/workspaces", {
      "x-superadmin": "1",
      "x-desk-session": tokenFor(owner),
    });
    await expect(authorizeProductRequest(req, { secret, loadUser: users([owner]), now: 1 })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("allows public auth routes without a session", async () => {
    process.env.PRODUCT_MODE = "1";
    for (const path of ["/v1/auth/login", "/v1/auth/forgot", "/v1/auth/reset", "/v1/auth/accept", "/v1/auth/demo-attempt"]) {
      const req = request("POST", path, { "x-workspace-id": "victim", "x-superadmin": "1" });
      await authorizeProductRequest(req, { secret, loadUser: async () => null, now: 1 });
      expect(req.headers["x-superadmin"]).toBe("1");
    }
  });
});

describe("membership sessions", () => {
  const member: SessionUser = {
    id: "user-two",
    email: "two@broker.example",
    role: "owner",
    superadmin: false,
    sessionVersion: 0,
    workspaceId: "ws-a",
    lastWorkspaceId: "ws-a",
    memberships: [
      { id: "mb_a", workspaceId: "ws-a", role: "owner" },
      { id: "mb_b", workspaceId: "ws-b", role: "agent" },
    ],
  };

  async function actorFor(token: string, user: SessionUser, method = "GET", path = "/v1/conversations") {
    process.env.PRODUCT_MODE = "1";
    const req = request(method, path, { "x-workspace-id": "ws-a", "x-desk-role": "owner", "x-desk-membership": "mb_a", "x-desk-session": token });
    await authorizeProductRequest(req, { secret, loadUser: users([user]), now: 1 });
    return req.headers;
  }

  it("takes workspace and role from the signed membership, not from User.role", async () => {
    const headers = await actorFor(tokenFor(member, { workspaceId: "ws-a", role: "owner", membershipId: "mb_b" }), member);
    expect(headers["x-workspace-id"]).toBe("ws-b");
    expect(headers["x-desk-role"]).toBe("agent");
    expect(headers["x-desk-membership"]).toBe("mb_b");
    expect(headers["x-superadmin"]).toBe("0");
  });

  it("switching memberships changes the workspace and nothing leaks across", async () => {
    const a = await actorFor(tokenFor(member, { membershipId: "mb_a" }), member);
    const b = await actorFor(tokenFor(member, { membershipId: "mb_b" }), member);
    expect(a["x-workspace-id"]).toBe("ws-a");
    expect(b["x-workspace-id"]).toBe("ws-b");
    expect(b["x-desk-role"]).toBe("agent");
  });

  it("refuses an agent membership on PUT /settings and WhatsApp connect", async () => {
    for (const [method, path] of [
      ["PUT", "/v1/settings"],
      ["POST", "/v1/whatsapp/signup"],
      ["POST", "/v1/users/invite"],
    ] as const) {
      await expect(actorFor(tokenFor(member, { membershipId: "mb_b" }), member, method, path)).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it("signs out a session whose membership was removed", async () => {
    const removed = { ...member, memberships: [member.memberships![0]!] };
    await expect(actorFor(tokenFor(member, { membershipId: "mb_b" }), removed)).rejects.toBeInstanceOf(UnauthorizedException);
    const none = { ...member, memberships: [] };
    await expect(actorFor(tokenFor(member, { membershipId: "mb_a" }), none)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("does not accept another person's membership id", async () => {
    const other: SessionUser = { ...manager, memberships: [{ id: "mb_own", workspaceId: "ws-own", role: "manager" }] };
    await expect(actorFor(tokenFor(other, { membershipId: "mb_b" }), other)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("maps a pre-membership cookie to the matching membership, else the default one", async () => {
    const claimed = await actorFor(tokenFor(member, { workspaceId: "ws-b" }), member);
    expect(claimed["x-workspace-id"]).toBe("ws-b");
    expect(claimed["x-desk-role"]).toBe("agent");
    const foreign = await actorFor(tokenFor(member, { workspaceId: "ws-victim" }), member);
    expect(foreign["x-workspace-id"]).toBe("ws-a");
    expect(foreign["x-desk-role"]).toBe("owner");
  });

  it("keeps a user with no membership rows on the legacy columns", async () => {
    const headers = await actorFor(tokenFor(manager, { workspaceId: "ws-victim" }), manager);
    expect(headers["x-workspace-id"]).toBe("ws-own");
    expect(headers["x-desk-role"]).toBe("manager");
    expect(headers["x-desk-membership"]).toBe("");
  });

  it("never turns an owner membership into superadmin", async () => {
    const headers = await actorFor(tokenFor(member, { superadmin: true, membershipId: "mb_a" }), member);
    expect(headers["x-superadmin"]).toBe("0");
  });

  it("a superadmin keeps the flag and takes the membership role where one exists", async () => {
    const rootMember: SessionUser = { ...root, memberships: [{ id: "mb_root", workspaceId: "ws-a", role: "manager" }] };
    const inside = await actorFor(tokenFor(rootMember, { workspaceId: "ws-a" }), rootMember);
    expect(inside["x-superadmin"]).toBe("1");
    expect(inside["x-desk-membership"]).toBe("mb_root");
    const elsewhere = await actorFor(tokenFor(rootMember, { workspaceId: "ws-z" }), rootMember);
    expect(elsewhere["x-workspace-id"]).toBe("ws-z");
    expect(elsewhere["x-desk-membership"]).toBe("");
  });
});

describe("default membership", () => {
  const rows = [
    { id: "m1", workspaceId: "ws-1", role: "owner" },
    { id: "m2", workspaceId: "ws-2", role: "manager" },
  ];

  it("prefers lastWorkspaceId, then the legacy home, then the oldest", () => {
    expect(defaultMembership({ workspaceId: "ws-1", role: "owner", lastWorkspaceId: "ws-2", memberships: rows })?.id).toBe("m2");
    expect(defaultMembership({ workspaceId: "ws-2", role: "owner", lastWorkspaceId: "gone", memberships: rows })?.id).toBe("m2");
    expect(defaultMembership({ workspaceId: null, role: "owner", memberships: rows })?.id).toBe("m1");
    expect(defaultMembership({ workspaceId: "ws-1", role: "owner", memberships: [] })).toBeNull();
    expect(defaultMembership({ workspaceId: "ws-1", role: "owner" })).toBeNull();
  });
});
