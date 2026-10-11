import { BadRequestException, ForbiddenException, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { compare } from "bcryptjs";
import { signDeskSession } from "../src/modules/auth/signed-session";
import { describe, expect, it } from "vitest";
import {
  AuthService,
  IMPERSONATE_CODE_TTL_MS,
  IMPERSONATE_SESSION_SEC,
  INVITE_TTL_MS,
  RESET_TTL_MS,
  hashAuthToken,
} from "../src/modules/auth/auth.service";
import { deliverAuthMail } from "../src/modules/mail/mailer";
import { resolveProductActor } from "../src/modules/auth/product-auth";
import type { PrismaService } from "../src/modules/common/prisma.service";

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
    expect(loaded?.memberships).toEqual([{ id: db.memberships[0]?.id, workspaceId: "ws-1", role: "owner", deleted: false }]);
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

describe("people and workspace switching", () => {
  const verifiedAt = new Date("2026-10-01T00:00:00Z");
  function team() {
    const db = memory();
    db.workspaces.push({ id: "ws-a", name: "Alpha LLC", brandName: "Alpha", slug: "alpha" });
    db.workspaces.push({ id: "ws-b", name: "Beta LLC", brandName: "Beta", slug: "beta" });
    db.users.push(
      { id: "owner-a", email: "owner@alpha.test", role: "owner", superadmin: false, sessionVersion: 0, workspaceId: "ws-a", emailVerifiedAt: verifiedAt },
      { id: "owner-b", email: "owner@beta.test", role: "owner", superadmin: false, sessionVersion: 0, workspaceId: "ws-b", emailVerifiedAt: verifiedAt },
      { id: "fresh", email: "fresh@broker.test", role: "owner", superadmin: false, sessionVersion: 0, workspaceId: null, emailVerifiedAt: verifiedAt },
      { id: "squat", email: "squat@broker.test", role: "owner", superadmin: false, sessionVersion: 0, workspaceId: null, emailVerifiedAt: null },
      { id: "root", email: "root@getsabbaq.com", role: "owner", superadmin: true, sessionVersion: 0, workspaceId: null, emailVerifiedAt: verifiedAt },
    );
    db.memberships.push(
      { id: "mb-oa", userId: "owner-a", workspaceId: "ws-a", role: "owner" },
      { id: "mb-ob", userId: "owner-b", workspaceId: "ws-b", role: "owner" },
    );
    const sent: string[] = [];
    const { service } = mailerService(db);
    service.deliver = async (message) => {
      sent.push(`${message.to}|${message.subject}`);
      return { emailed: true };
    };
    return { db, service, sent };
  }

  it("adds an existing verified login to the workspace instead of refusing it", async () => {
    const { db, service, sent } = team();
    const result = await service.invite({ email: "Owner@Beta.test", role: "agent", workspaceId: "ws-a" });
    expect(result).toEqual({ added: true, emailed: true });
    expect(db.memberships.find((row) => row.userId === "owner-b" && row.workspaceId === "ws-a")?.role).toBe("agent");
    expect(db.users.find((row) => row.id === "owner-b")?.workspaceId).toBe("ws-b");
    expect(sent).toEqual(["owner@beta.test|You've been added to Alpha on Sabbaq"]);
    expect(db.tokens).toHaveLength(0);

    await service.invite({ email: "fresh@broker.test", role: "manager", workspaceId: "ws-a" });
    expect(db.users.find((row) => row.id === "fresh")).toMatchObject({ workspaceId: "ws-a", role: "manager", lastWorkspaceId: "ws-a" });
  });

  it("400s an unverified login, a superadmin, and someone already in the workspace", async () => {
    const { db, service } = team();
    const codeOf = async (promise: Promise<unknown>) => {
      const error = await promise.then(() => null, (caught: unknown) => caught);
      expect(error).toBeInstanceOf(BadRequestException);
      return ((error as BadRequestException).getResponse() as { code?: string }).code;
    };
    expect(await codeOf(service.invite({ email: "squat@broker.test", role: "manager", workspaceId: "ws-a" }))).toBe("invite_unverified");
    expect(await codeOf(service.invite({ email: "root@getsabbaq.com", role: "manager", workspaceId: "ws-a" }))).toBe("invite_unavailable");
    expect(await codeOf(service.invite({ email: "owner@alpha.test", role: "manager", workspaceId: "ws-a" }))).toBe("already_member");
    await expect(service.invite({ email: "x@y.test", role: "boss" as "manager", workspaceId: "ws-a" })).rejects.toBeInstanceOf(BadRequestException);
    expect(db.memberships).toHaveLength(2);
  });

  it("Google accept of an agent invite keeps that role and leaves a mismatched email usable", async () => {
    const { db, service } = team();
    service.deliver = (message) => deliverAuthMail(message, {}, () => undefined);
    const issued = await service.invite({ email: "agent@alpha.test", role: "agent", workspaceId: "ws-a" });
    const token = (issued as { link?: string }).link?.split("/invite/")[1] ?? "";
    const mismatch = await service.googleSignIn({ sub: "sub-other", email: "other@alpha.test", emailVerified: true }, { invite: token }).then(
      () => null,
      (error: unknown) => error,
    );
    expect(mismatch).toBeInstanceOf(BadRequestException);
    expect((mismatch as BadRequestException).getResponse()).toMatchObject({ code: "invalid_token" });
    expect(db.tokens.find((row) => row.email === "agent@alpha.test")?.usedAt).toBeNull();
    const claims = await service.googleSignIn({ sub: "sub-agent", email: "agent@alpha.test", emailVerified: true }, { invite: token });
    expect(claims).toMatchObject({ workspaceId: "ws-a", role: "agent", email: "agent@alpha.test", superadmin: false });
  });

  it("invites a new agent by link and the accepted login is an agent here", async () => {
    const { db, service } = team();
    service.deliver = (message) => deliverAuthMail(message, {}, () => undefined);
    const issued = await service.invite({ email: "agent@alpha.test", role: "agent", workspaceId: "ws-a" });
    const token = (issued as { link?: string }).link?.split("/invite/")[1] ?? "";
    await service.acceptInvite({ token, password: "agent-pass-1" });
    const agent = db.users.find((row) => row.email === "agent@alpha.test");
    expect(db.memberships.find((row) => row.userId === agent?.id)).toMatchObject({ workspaceId: "ws-a", role: "agent" });
    const again = await service.invite({ email: "agent2@alpha.test", role: "agent", workspaceId: "ws-a" });
    const againToken = (again as { link?: string }).link?.split("/invite/")[1] ?? "";
    const session = await service.acceptInvite({ token: againToken, password: "agent-pass-1" });
    expect(session).toMatchObject({ workspaceId: "ws-a", role: "agent", email: "agent2@alpha.test", superadmin: false });
    const listed = await service.listUsers("ws-a");
    expect(listed.map((row) => [row.email, row.role])).toEqual([
      ["owner@alpha.test", "owner"],
      ["agent@alpha.test", "agent"],
      ["agent2@alpha.test", "agent"],
    ]);
  });

  it("removes only the membership while another workspace remains, and the login with the last one", async () => {
    const { db, service } = team();
    await service.invite({ email: "owner@beta.test", role: "manager", workspaceId: "ws-a" });
    const beta = db.users.find((row) => row.id === "owner-b");
    if (beta) beta.lastWorkspaceId = "ws-a";
    expect((await service.listUsers("ws-a")).map((row) => row.email)).toEqual(["owner@alpha.test", "owner@beta.test"]);
    expect(await service.removeUser({ userId: "owner-b", workspaceId: "ws-a", actorEmail: "owner@alpha.test" })).toEqual({ ok: true, deleted: false });
    expect(db.users.find((row) => row.id === "owner-b")).toMatchObject({ workspaceId: "ws-b", lastWorkspaceId: "ws-b", sessionVersion: 1 });
    expect(db.memberships.filter((row) => row.userId === "owner-b").map((row) => row.workspaceId)).toEqual(["ws-b"]);
    await expect(service.removeUser({ userId: "owner-b", workspaceId: "ws-a", actorEmail: "owner@alpha.test" })).rejects.toBeInstanceOf(
      NotFoundException,
    );

    await service.invite({ email: "fresh@broker.test", role: "manager", workspaceId: "ws-a" });
    expect(await service.removeUser({ userId: "fresh", workspaceId: "ws-a", actorEmail: "owner@alpha.test" })).toEqual({ ok: true, deleted: true });
    expect(db.users.some((row) => row.id === "fresh")).toBe(false);
    expect(db.memberships.some((row) => row.userId === "fresh")).toBe(false);
  });

  it("never deletes a superadmin and never removes the last owner", async () => {
    const { db, service } = team();
    db.memberships.push({ id: "mb-root", userId: "root", workspaceId: "ws-a", role: "manager" });
    await expect(service.removeUser({ userId: "root", workspaceId: "ws-a", actorEmail: "owner@alpha.test" })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(db.users.some((row) => row.id === "root")).toBe(true);
    await expect(service.removeUser({ userId: "owner-a", workspaceId: "ws-a", actorEmail: "root@getsabbaq.com" })).rejects.toThrow(
      "A workspace needs at least one owner",
    );
    expect(db.users.some((row) => row.id === "owner-a")).toBe(true);
  });

  it("emails rather than shows a reset link for someone another workspace also relies on", async () => {
    const { service } = team();
    service.deliver = (message) => deliverAuthMail(message, {}, () => undefined);
    const solo = await service.resetLinkForUser({ userId: "owner-b", workspaceId: "ws-b" });
    expect((solo as { link?: string }).link).toContain("/reset/");
    await service.invite({ email: "owner@beta.test", role: "manager", workspaceId: "ws-a" });
    expect(await service.resetLinkForUser({ userId: "owner-b", workspaceId: "ws-a" })).toEqual({ emailed: false });
    expect(await service.resetLinkForUser({ userId: "owner-b", workspaceId: "ws-b" })).toEqual({ emailed: false });
    await expect(service.resetLinkForUser({ userId: "owner-a", workspaceId: "ws-b" })).rejects.toBeInstanceOf(NotFoundException);
  });

  it("switches only into a workspace the login belongs to, and the session follows", async () => {
    const { db, service } = team();
    await service.invite({ email: "owner@beta.test", role: "agent", workspaceId: "ws-a" });
    expect(await service.workspacesFor("owner@beta.test")).toEqual([
      { id: "ws-b", name: "ws-b", slug: null, role: "owner" },
      { id: "ws-a", name: "ws-a", slug: null, role: "agent" },
    ]);
    const claims = await service.switchWorkspace({ email: "owner@beta.test", workspaceId: "ws-a" });
    const membership = db.memberships.find((row) => row.userId === "owner-b" && row.workspaceId === "ws-a");
    expect(claims).toEqual({ workspaceId: "ws-a", role: "agent", email: "owner@beta.test", superadmin: false, sessionVersion: 0, membershipId: membership?.id });
    expect(db.users.find((row) => row.id === "owner-b")?.lastWorkspaceId).toBe("ws-a");

    const token = signDeskSession(claims, secret, Date.now() + 60_000);
    const loadMember = async (email: string) => service.loadUser(email);
    const actor = await resolveProductActor({ token, secret, loadUser: loadMember });
    expect(actor).toMatchObject({ workspaceId: "ws-a", role: "agent", membershipId: membership?.id });

    await expect(service.switchWorkspace({ email: "owner@alpha.test", workspaceId: "ws-b" })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.switchWorkspace({ email: "root@getsabbaq.com", workspaceId: "ws-a" })).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.users.find((row) => row.id === "owner-a")?.lastWorkspaceId).toBeUndefined();

    await service.removeUser({ userId: "owner-b", workspaceId: "ws-a", actorEmail: "owner@alpha.test" });
    await expect(resolveProductActor({ token, secret, loadUser: loadMember })).rejects.toThrow("Sign in required");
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
      viewOnly: true,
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
  const revoked: Array<{ sid: string; userId: string; expiresAt: Date }> = [];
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
    revoked,
    workspace: {
      findUnique: async ({ where }: { where: { id: string } }) => workspaces.find((row) => row.id === where.id) ?? null,
    },
    user: {
      findUnique: async ({ where, include }: { where: { email?: string; id?: string }; include?: { memberships?: unknown } }) =>
        withMemberships(
          users.find((row) => (where.email ? row.email === where.email : row.id === where.id)),
          include,
        ),
      findMany: async ({ where }: { where: { workspaceId: string; memberships?: { none?: object } } }) =>
        users.filter(
          (row) => row.workspaceId === where.workspaceId && (!where.memberships?.none || !memberships.some((item) => item.userId === row.id)),
        ),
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
    membership: {
      findUnique: async ({ where }: { where: { userId_workspaceId: { userId: string; workspaceId: string } } }) =>
        memberships.find(
          (row) => row.userId === where.userId_workspaceId.userId && row.workspaceId === where.userId_workspaceId.workspaceId,
        ) ?? null,
      findMany: async ({ where, include }: { where: { userId?: string; workspaceId?: string }; include?: { user?: unknown } }) =>
        memberships
          .filter((row) => (where.userId === undefined || row.userId === where.userId) && (where.workspaceId === undefined || row.workspaceId === where.workspaceId))
          .map((row) => (include?.user ? { ...row, user: users.find((item) => item.id === row.userId) ?? null } : { ...row })),
      count: async ({ where }: { where: { workspaceId: string; role?: string } }) =>
        memberships.filter((row) => row.workspaceId === where.workspaceId && (where.role === undefined || row.role === where.role)).length,
      create: async ({ data }: { data: { userId: string; workspaceId: string; role: string } }) => {
        if (memberships.some((row) => row.userId === data.userId && row.workspaceId === data.workspaceId)) {
          throw Object.assign(new Error("dup"), { code: "P2002", meta: { target: ["userId", "workspaceId"] } });
        }
        const row = { id: `mb-${++seq}`, ...data };
        memberships.push(row);
        return row;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const index = memberships.findIndex((row) => row.id === where.id);
        if (index < 0) throw new Error("missing membership");
        return memberships.splice(index, 1)[0];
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
      updateMany: async ({ where, data }: { where: { id?: string; email?: string; kind?: string; usedAt?: null }; data: Record<string, unknown> }) => {
        const rows = tokens.filter((item) => {
          if (where.id !== undefined && item.id !== where.id) return false;
          if (where.email !== undefined && item.email !== where.email) return false;
          if (where.kind !== undefined && item.kind !== where.kind) return false;
          return where.usedAt !== null || item.usedAt === null;
        });
        for (const row of rows) Object.assign(row, data);
        return { count: rows.length };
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
