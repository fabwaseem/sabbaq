import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { compare } from "bcryptjs";
import { signDeskSession } from "../src/signed-session";
import { describe, expect, it } from "vitest";
import {
  AuthService,
  IMPERSONATE_CODE_TTL_MS,
  IMPERSONATE_SESSION_SEC,
  INVITE_TTL_MS,
  RESET_TTL_MS,
  hashAuthToken,
} from "../src/auth.service";
import { deliverAuthMail } from "../src/mailer";
import { resolveProductActor } from "../src/product-auth";
import type { PrismaService } from "../src/prisma.service";

const secret = "product-session-secret-32-characters";

describe("invite and reset tokens", () => {
  it("stores only a hash, expires, and works once", async () => {
    const db = memory();
    db.workspaces.push({ id: "ws-1", name: "North", brandName: "North Brand" });
    const { service, lines } = mailerService(db);
    let clock = Date.parse("2026-10-08T09:00:00Z");
    service.now = () => new Date(clock);
    const issued = await service.invite({ email: "Owner@North.example", role: "owner", workspaceId: "ws-1" });
    expect(issued.emailed).toBe(false);
    expect(issued.link).toContain("/invite/");
    const token = issued.link?.split("/invite/")[1] ?? "";
    expect(token.length).toBeGreaterThan(20);
    expect(JSON.stringify(db.tokens)).not.toContain(token);
    expect(db.tokens[0]?.tokenHash).toBe(hashAuthToken(token));
    expect(db.tokens[0]?.expiresAt).toEqual(new Date(clock + INVITE_TTL_MS));
    expect(lines.join("\n")).not.toContain(token);
    expect(lines.join("\n")).not.toContain("owner@north.example");
    expect(lines.join("\n")).toContain("o***@north.example");

    clock = clock + INVITE_TTL_MS - 1;
    await service.acceptInvite({ token, password: "north-pass" });
    expect(db.tokens[0]?.usedAt).toBeInstanceOf(Date);
    const user = db.users[0];
    expect(user).toMatchObject({ email: "owner@north.example", role: "owner", superadmin: false, workspaceId: "ws-1", sessionVersion: 0 });
    expect(user?.emailVerifiedAt).toEqual(new Date(clock));
    expect(user?.lastWorkspaceId).toBe("ws-1");
    expect(db.memberships).toEqual([{ id: expect.any(String), userId: user?.id, workspaceId: "ws-1", role: "owner" }]);
    const loaded = await service.loadUser("owner@north.example");
    expect(loaded?.memberships).toEqual([{ id: db.memberships[0]?.id, workspaceId: "ws-1", role: "owner" }]);
    expect(loaded?.lastWorkspaceId).toBe("ws-1");
    expect(user?.passwordHash).not.toBe("north-pass");
    expect(await compare("north-pass", user?.passwordHash ?? "")).toBe(true);
    await expect(service.acceptInvite({ token, password: "north-pass" })).rejects.toBeInstanceOf(BadRequestException);

    const again = mailerService(db).service;
    again.now = () => new Date(clock);
    await expect(again.invite({ email: "owner@north.example", role: "manager", workspaceId: "ws-1" })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("refuses an invite on or after the seventh day", async () => {
    const db = memory();
    db.workspaces.push({ id: "ws-1", name: "North", brandName: "North" });
    const { service } = mailerService(db);
    const start = Date.parse("2026-10-08T09:00:00Z");
    service.now = () => new Date(start);
    const issued = await service.invite({ email: "a@b.co", role: "manager", workspaceId: "ws-1" });
    const token = issued.link?.split("/invite/")[1] ?? "";
    service.now = () => new Date(start + INVITE_TTL_MS);
    await expect(service.acceptInvite({ token, password: "long-enough" })).rejects.toBeInstanceOf(BadRequestException);
    expect(db.tokens[0]?.usedAt).toBeNull();
    expect(db.users).toHaveLength(0);
  });

  it("resets a password once inside an hour and revokes older sessions", async () => {
    const db = memory();
    db.users.push({
      id: "user-1",
      email: "owner@north.example",
      passwordHash: "old",
      role: "owner",
      superadmin: false,
      sessionVersion: 2,
      workspaceId: "ws-1",
      createdAt: new Date(),
    });
    const { service } = mailerService(db);
    const start = Date.parse("2026-10-08T09:00:00Z");
    service.now = () => new Date(start);
    const hidden = await service.requestReset("owner@north.example");
    expect(hidden).toEqual({ ok: true });
    expect(JSON.stringify(hidden)).not.toContain("/reset/");
    const ownerLink = await service.resetLinkForUser({ userId: "user-1", workspaceId: "ws-1" });
    const token = ownerLink.link?.split("/reset/")[1] ?? "";
    expect(db.tokens.at(-1)?.expiresAt).toEqual(new Date(start + RESET_TTL_MS));
    expect(db.tokens.at(-1)?.tokenHash).toBe(hashAuthToken(token));

    const stale = signDeskSession(
      { workspaceId: "ws-1", role: "owner", email: "owner@north.example", superadmin: false, sessionVersion: 2 },
      secret,
      start + 60_000,
    );
    service.now = () => new Date(start + RESET_TTL_MS - 1);
    await service.resetPassword({ token, password: "newer-pass" });
    expect(db.users[0]?.sessionVersion).toBe(3);
    expect(await compare("newer-pass", db.users[0]?.passwordHash ?? "")).toBe(true);
    await expect(service.resetPassword({ token, password: "newer-pass" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      resolveProductActor({ token: stale, secret, now: start + 1_000, loadUser: async () => load(db, "owner@north.example") }),
    ).rejects.toMatchObject({ message: "Sign in required" });

    const late = mailerService(db).service;
    late.now = () => new Date(start);
    const second = await late.resetLinkForUser({ userId: "user-1", workspaceId: "ws-1" });
    const lateToken = second.link?.split("/reset/")[1] ?? "";
    late.now = () => new Date(start + RESET_TTL_MS);
    await expect(late.resetPassword({ token: lateToken, password: "another-pass" })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("refuses a reset token on the invite endpoint", async () => {
    const db = memory();
    db.users.push({
      id: "user-1",
      email: "owner@north.example",
      passwordHash: "old",
      role: "owner",
      superadmin: false,
      sessionVersion: 0,
      workspaceId: "ws-1",
      createdAt: new Date(),
    });
    const { service } = mailerService(db);
    service.now = () => new Date("2026-10-08T09:00:00Z");
    const issued = await service.resetLinkForUser({ userId: "user-1", workspaceId: "ws-1" });
    const token = issued.link?.split("/reset/")[1] ?? "";
    await expect(service.acceptInvite({ token, password: "long-enough" })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("bumps sessionVersion before a user is removed and on sign out everywhere", async () => {
    const db = memory();
    db.users.push(
      {
        id: "owner",
        email: "owner@north.example",
        role: "owner",
        superadmin: false,
        sessionVersion: 1,
        workspaceId: "ws-1",
        passwordHash: "x",
        createdAt: new Date(),
      },
      {
        id: "manager",
        email: "manager@north.example",
        role: "manager",
        superadmin: false,
        sessionVersion: 0,
        workspaceId: "ws-1",
        passwordHash: "x",
        createdAt: new Date(),
      },
    );
    const seen: number[] = [];
    const original = db.user.update;
    db.user.update = async (args: { where: { id?: string }; data: { sessionVersion?: number } }) => {
      if (typeof args.data.sessionVersion === "number") seen.push(args.data.sessionVersion);
      return original(args);
    };
    const { service } = mailerService(db);
    await service.removeUser({ userId: "manager", workspaceId: "ws-1", actorEmail: "owner@north.example" });
    expect(seen).toEqual([1]);
    expect(db.users.map((row) => row.id)).toEqual(["owner"]);
    await expect(service.removeUser({ userId: "owner", workspaceId: "ws-1", actorEmail: "owner@north.example" })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await service.revoke("owner@north.example");
    expect(db.users[0]?.sessionVersion).toBe(2);
  });

  it("hides the reset link from the public forgot response when mail is configured", async () => {
    const db = memory();
    db.users.push({
      id: "user-1",
      email: "owner@north.example",
      passwordHash: "old",
      role: "owner",
      superadmin: false,
      sessionVersion: 0,
      workspaceId: "ws-1",
      createdAt: new Date(),
    });
    const { service } = mailerService(db);
    service.deliver = async () => ({ emailed: true });
    await expect(service.requestReset("owner@north.example")).resolves.toEqual({ ok: true });
    await expect(service.resetLinkForUser({ userId: "user-1", workspaceId: "ws-1" })).resolves.toEqual({ emailed: true });
  });

  it("logs a redacted Resend skip and posts when the key is set", async () => {
    const lines: string[] = [];
    const skipped = await deliverAuthMail(
      { to: "owner@north.example", subject: "You're invited to Sabbaq", text: "Set your password: http://127.0.0.1:3000/invite/secret-token" },
      {},
      (line) => lines.push(line),
    );
    expect(skipped).toEqual({ emailed: false });
    expect(lines[0]).not.toContain("secret-token");
    expect(lines[0]).not.toContain("owner@");

    let body = "";
    const sent = await deliverAuthMail(
      { to: "owner@north.example", subject: "Reset your Sabbaq password", text: "Reset your Sabbaq password: https://app.getsabbaq.com/reset/secret-token" },
      { RESEND_API_KEY: "re_test", EMAIL_FROM: "Sabbaq <desk@getsabbaq.com>" },
      (line) => lines.push(line),
      async (_url, init) => {
        body = String(init?.body ?? "");
        return new Response("{}", { status: 200 });
      },
    );
    expect(sent).toEqual({ emailed: true });
    expect(body).toContain("desk@getsabbaq.com");
    expect(body).toContain("secret-token");
    expect(lines.join("\n")).not.toContain("secret-token");
  });
});

describe("impersonation codes", () => {
  function seeded() {
    const db = memory();
    db.workspaces.push({ id: "ws-1", name: "North LLC", brandName: "North", slug: "north" });
    db.users.push({
      id: "admin-1",
      email: "waseem@getsabbaq.com",
      role: "owner",
      superadmin: true,
      sessionVersion: 3,
      workspaceId: null,
    });
    db.users.push({ id: "owner-1", email: "owner@north.example", role: "owner", superadmin: false, sessionVersion: 0, workspaceId: "ws-1" });
    const { service } = mailerService(db);
    return { db, service };
  }

  it("stores a hashed 2-minute code for a superadmin and redeems it once", async () => {
    const { db, service } = seeded();
    const start = Date.parse("2026-10-10T09:00:00Z");
    service.now = () => new Date(start);
    const minted = await service.mintImpersonation({ actorEmail: "Waseem@GetSabbaq.com", workspaceId: "ws-1" });
    expect(minted.workspace).toEqual({ id: "ws-1", slug: "north", brandName: "North" });
    expect(minted.expiresAt).toEqual(new Date(start + IMPERSONATE_CODE_TTL_MS));
    expect(JSON.stringify(db.tokens)).not.toContain(minted.code);
    expect(db.tokens[0]).toMatchObject({ kind: "impersonate", email: "waseem@getsabbaq.com", workspaceId: "ws-1", userId: "admin-1" });

    service.now = () => new Date(start + 60_000);
    const claims = await service.redeemImpersonation(minted.code);
    expect(claims).toEqual({
      workspaceId: "ws-1",
      role: "owner",
      email: "waseem@getsabbaq.com",
      superadmin: true,
      sessionVersion: 3,
      impersonating: true,
      maxAgeSec: IMPERSONATE_SESSION_SEC,
    });
    await expect(service.redeemImpersonation(minted.code)).rejects.toBeInstanceOf(BadRequestException);
  });

  it("refuses an expired code and a code of another kind", async () => {
    const { service } = seeded();
    const start = Date.parse("2026-10-10T09:00:00Z");
    service.now = () => new Date(start);
    const minted = await service.mintImpersonation({ actorEmail: "waseem@getsabbaq.com", workspaceId: "ws-1" });
    service.now = () => new Date(start + IMPERSONATE_CODE_TTL_MS);
    await expect(service.redeemImpersonation(minted.code)).rejects.toBeInstanceOf(BadRequestException);

    service.now = () => new Date(start);
    const reset = await service.resetLinkForUser({ userId: "owner-1", workspaceId: "ws-1" });
    const resetToken = (reset as { link?: string }).link?.split("/reset/")[1] ?? "";
    await expect(service.redeemImpersonation(resetToken)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.redeemImpersonation("")).rejects.toBeInstanceOf(BadRequestException);
  });

  it("does not let a non-superadmin mint, and 404s an unknown workspace", async () => {
    const { db, service } = seeded();
    await expect(service.mintImpersonation({ actorEmail: "owner@north.example", workspaceId: "ws-1" })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.mintImpersonation({ actorEmail: "stranger@example.com", workspaceId: "ws-1" })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.mintImpersonation({ actorEmail: "waseem@getsabbaq.com", workspaceId: "missing" })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(db.tokens).toHaveLength(0);
  });

  it("fails redemption when the actor lost superadmin after minting", async () => {
    const { db, service } = seeded();
    const minted = await service.mintImpersonation({ actorEmail: "waseem@getsabbaq.com", workspaceId: "ws-1" });
    const admin = db.users.find((row) => row.id === "admin-1");
    if (admin) admin.superadmin = false;
    await expect(service.redeemImpersonation(minted.code)).rejects.toBeInstanceOf(BadRequestException);
  });

  it("produces a session the product guard reads as an impersonating superadmin, and exit kills it", async () => {
    const { db, service } = seeded();
    const minted = await service.mintImpersonation({ actorEmail: "waseem@getsabbaq.com", workspaceId: "ws-1" });
    const claims = await service.redeemImpersonation(minted.code);
    const token = signDeskSession(claims, secret, Date.now() + claims.maxAgeSec * 1000);
    const actor = await resolveProductActor({ token, secret, loadUser: async (email) => load(db, email) });
    expect(actor).toMatchObject({ workspaceId: "ws-1", superadmin: true, impersonating: true });

    await service.revoke("waseem@getsabbaq.com");
    await expect(resolveProductActor({ token, secret, loadUser: async (email) => load(db, email) })).rejects.toThrow(
      "Sign in required",
    );
  });

  it("drops the impersonating flag from a non-superadmin session", async () => {
    const { db } = seeded();
    const token = signDeskSession(
      { workspaceId: "ws-1", role: "owner", email: "owner@north.example", superadmin: false, impersonating: true },
      secret,
      Date.now() + 60_000,
    );
    const actor = await resolveProductActor({ token, secret, loadUser: async (email) => load(db, email) });
    expect(actor.impersonating).toBe(false);
  });
});

function load(db: ReturnType<typeof memory>, email: string) {
  const user = db.users.find((row) => row.email === email);
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    superadmin: user.superadmin,
    sessionVersion: user.sessionVersion ?? 0,
    workspaceId: user.workspaceId,
  };
}

function mailerService(db: ReturnType<typeof memory>) {
  const lines: string[] = [];
  const service = new AuthService(db as unknown as PrismaService);
  let n = 0;
  service.newToken = () => `raw-token-${++n}-not-stored`;
  service.origin = () => "http://127.0.0.1:3000";
  service.deliver = (message) => deliverAuthMail(message, {}, (line) => lines.push(line));
  return { service, lines };
}

function memory() {
  const users: Array<Record<string, unknown> & { id: string; email: string; workspaceId: string | null; sessionVersion?: number; passwordHash?: string }> = [];
  const tokens: Array<Record<string, unknown> & { id: string; tokenHash: string; usedAt: Date | null }> = [];
  const workspaces: Array<{ id: string; name: string; brandName: string; slug?: string }> = [];
  const memberships: Array<{ id: string; userId: string; workspaceId: string; role: string }> = [];
  let seq = 0;
  const withMemberships = (row: (typeof users)[number] | undefined, include?: { memberships?: unknown }) => {
    if (!row) return null;
    if (!include?.memberships) return row;
    return {
      ...row,
      memberships: memberships
        .filter((item) => item.userId === row.id)
        .map(({ id, workspaceId, role }) => ({ id, workspaceId, role })),
    };
  };
  const api = {
    users,
    tokens,
    workspaces,
    memberships,
    workspace: {
      findUnique: async ({ where }: { where: { id: string } }) => workspaces.find((row) => row.id === where.id) ?? null,
    },
    user: {
      findUnique: async ({ where, include }: { where: { email?: string; id?: string }; include?: { memberships?: unknown } }) =>
        withMemberships(
          users.find((row) => (where.email ? row.email === where.email : row.id === where.id)),
          include,
        ),
      findMany: async ({ where }: { where: { workspaceId: string } }) => users.filter((row) => row.workspaceId === where.workspaceId),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const { memberships: nested, ...fields } = data as { memberships?: { create: { workspaceId: string; role: string } } };
        const row = { id: `user-${++seq}`, sessionVersion: 0, superadmin: false, createdAt: new Date(), ...fields } as (typeof users)[number];
        users.push(row);
        if (nested?.create) memberships.push({ id: `mb-${++seq}`, userId: row.id, ...nested.create });
        return row;
      },
      update: async ({ where, data }: { where: { id?: string; email?: string }; data: Record<string, unknown> }) => {
        const row = users.find((item) => (where.id ? item.id === where.id : item.email === where.email));
        if (!row) throw new Error("missing user");
        Object.assign(row, data);
        return row;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const index = users.findIndex((item) => item.id === where.id);
        if (index < 0) throw new Error("missing user");
        for (let i = memberships.length - 1; i >= 0; i--) if (memberships[i]?.userId === where.id) memberships.splice(i, 1);
        return users.splice(index, 1)[0];
      },
    },
    authToken: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `tok-${++seq}`, usedAt: null, createdAt: new Date(), ...data } as (typeof tokens)[number];
        tokens.push(row);
        return row;
      },
      findUnique: async ({ where }: { where: { tokenHash?: string; id?: string } }) =>
        tokens.find((row) => (where.tokenHash ? row.tokenHash === where.tokenHash : row.id === where.id)) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = tokens.find((item) => item.id === where.id);
        if (!row) throw new Error("missing token");
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }: { where: { id: string; usedAt?: null }; data: Record<string, unknown> }) => {
        const rows = tokens.filter((item) => item.id === where.id && (where.usedAt !== null || item.usedAt === null));
        for (const row of rows) Object.assign(row, data);
        return { count: rows.length };
      },
    },
  };
  return api;
}
