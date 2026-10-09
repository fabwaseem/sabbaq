import { BadRequestException, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { compare } from "bcryptjs";
import { signDeskSession } from "../src/signed-session";
import { describe, expect, it } from "vitest";
import { AuthService, INVITE_TTL_MS, RESET_TTL_MS, hashAuthToken } from "../src/auth.service";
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

  it("records only the session that logged out", async () => {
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
    const now = Date.parse("2026-10-09T12:00:00Z");
    service.now = () => new Date(now);
    const exp = now + 86_400_000;
    const claims = { workspaceId: "ws-1", role: "owner", email: "owner@north.example", superadmin: false, sessionVersion: 2 };
    const phone = signDeskSession({ ...claims, sid: "sid-phone" }, secret, exp);
    const laptop = signDeskSession({ ...claims, sid: "sid-laptop" }, secret, exp);
    await expect(service.logoutSession(phone, secret)).resolves.toEqual({ ok: true });
    expect(db.revoked).toEqual([{ sid: "sid-phone", userId: "user-1", expiresAt: new Date(exp) }]);
    await expect(service.logoutSession(phone, secret)).resolves.toEqual({ ok: true });
    expect(db.revoked).toHaveLength(1);
    expect(await service.sessionRevoked("sid-phone")).toBe(true);
    expect(await service.sessionRevoked("sid-laptop")).toBe(false);

    const actor = { token: phone, secret, now: now + 1_000, loadUser: async () => load(db, "owner@north.example"), sessionRevoked: (sid: string) => service.sessionRevoked(sid) };
    await expect(resolveProductActor(actor)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(resolveProductActor({ ...actor, token: laptop })).resolves.toMatchObject({ email: "owner@north.example", userId: "user-1" });

    const legacy = signDeskSession({ ...claims, sid: null }, secret, exp);
    await expect(service.logoutSession(legacy, secret)).resolves.toEqual({ ok: true });
    expect(db.revoked).toHaveLength(1);
    await expect(resolveProductActor({ ...actor, token: legacy })).resolves.toMatchObject({ email: "owner@north.example" });

    await service.revoke("owner@north.example");
    await expect(resolveProductActor({ ...actor, token: laptop })).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.logoutSession("not-a-session", secret)).rejects.toBeInstanceOf(UnauthorizedException);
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
  const workspaces: Array<{ id: string; name: string; brandName: string }> = [];
  const revoked: Array<{ sid: string; userId: string; expiresAt: Date }> = [];
  let seq = 0;
  const api = {
    users,
    tokens,
    workspaces,
    revoked,
    workspace: {
      findUnique: async ({ where }: { where: { id: string } }) => workspaces.find((row) => row.id === where.id) ?? null,
    },
    user: {
      findUnique: async ({ where }: { where: { email?: string; id?: string } }) =>
        users.find((row) => (where.email ? row.email === where.email : row.id === where.id)) ?? null,
      findMany: async ({ where }: { where: { workspaceId: string } }) => users.filter((row) => row.workspaceId === where.workspaceId),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `user-${++seq}`, sessionVersion: 0, superadmin: false, createdAt: new Date(), ...data } as (typeof users)[number];
        users.push(row);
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
    },
    revokedSession: {
      findUnique: async ({ where }: { where: { sid: string } }) => revoked.find((row) => row.sid === where.sid) ?? null,
      create: async ({ data }: { data: { sid: string; userId: string; expiresAt: Date } }) => {
        if (revoked.some((row) => row.sid === data.sid)) {
          const error = new Error("unique") as Error & { code?: string };
          error.code = "P2002";
          throw error;
        }
        revoked.push({ sid: data.sid, userId: data.userId, expiresAt: data.expiresAt });
        return data;
      },
    },
  };
  return api;
}
