import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { compare } from "bcryptjs";
import { afterEach, describe, expect, it } from "vitest";
import type { Response } from "express";
import { MemoryFixedWindowStore, PUBLIC_LIMITS, TooManyRequestsException } from "../src/modules/common/rate-limit";
import {
  ACCOUNT_LIMITS,
  DPA_VERSION,
  MAGIC_TTL_MS,
  TERMS_VERSION,
  VERIFY_TTL_MS,
  emailShapeOk,
  parseNewWorkspace,
  parseSignup,
} from "../src/modules/workspace/account";
import { normalizeSlug } from "../src/modules/admin/admin-console";
import type { AuditInput, AuditLog } from "../src/modules/common/audit";
import { AuthService, hashAuthToken } from "../src/modules/auth/auth.service";
import { DeskController } from "../src/modules/desk/desk.controller";
import type { DeskService } from "../src/modules/desk/desk.service";
import { deliverAuthMail, verifyMail, type OutboundMail } from "../src/modules/mail/mailer";
import type { PrismaService } from "../src/modules/common/prisma.service";
import { authorizeProductRequest, permissionFor } from "../src/modules/auth/product-auth";
import { signDeskSession } from "../src/modules/auth/signed-session";
import { SignupAbuse, isDeniedDomain, parseDenyDomains, type SignupAbuseOptions } from "../src/modules/auth/signup-abuse";
import { bookingUrl, readSignupStatus, signupOpen } from "../src/modules/auth/signup-availability";
import { PublicDemoController } from "../src/modules/demo/public-demo.controller";
import { GOOGLE_STATE_TTL_MS, GoogleAuth, googleConfig, readGoogleState, signGoogleState } from "../src/modules/auth/google-auth";
import { createHash } from "crypto";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const envKeys = [
  "PRODUCT_MODE",
  "NODE_ENV",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "TURNSTILE_SECRET_KEY",
  "TURNSTILE_SITE_KEY",
  "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
  "BOOKING_URL",
  "NEXT_PUBLIC_BOOKING_URL",
  "NEXT_PUBLIC_CALENDAR_URL",
] as const;
const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]])) as Record<string, string | undefined>;

afterEach(() => {
  for (const key of envKeys) {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }
});

function code(error: unknown): string | undefined {
  const response = (error as { getResponse?: () => unknown }).getResponse?.();
  return typeof response === "object" && response ? (response as { code?: string }).code : undefined;
}

async function rejection(promise: Promise<unknown> | (() => unknown)): Promise<unknown> {
  try {
    if (typeof promise === "function") await promise();
    else await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
}

describe("signup input", () => {
  it("normalises the email and refuses a bad shape", async () => {
    expect(parseSignup({ acceptTerms: true,  email: "  New@Broker.AE ", password: "long-enough" }).email).toBe("new@broker.ae");
    for (const email of ["", "no-at", "a@b", "a@@b.co", "a b@c.co", "a@.co", "a@b.", "a@b..co", `${"x".repeat(200)}@b.co`]) {
      expect(emailShapeOk(email.trim().toLowerCase())).toBe(false);
      expect(code(await rejection(() => parseSignup({ acceptTerms: true,  email, password: "long-enough" })))).toBe("invalid_email");
    }
  });

  it("needs 8 to 200 characters of password", async () => {
    expect(code(await rejection(() => parseSignup({ acceptTerms: true,  email: "a@b.co", password: "short77" })))).toBe("weak_password");
    expect(code(await rejection(() => parseSignup({ acceptTerms: true,  email: "a@b.co", password: "x".repeat(201) })))).toBe("weak_password");
    expect(code(await rejection(() => parseSignup({ acceptTerms: true,  email: "a@b.co", password: 12345678 })))).toBe("weak_password");
    expect(parseSignup({ acceptTerms: true,  email: "a@b.co", password: "x".repeat(ACCOUNT_LIMITS.passwordMin) }).password).toHaveLength(8);
  });

  it("only knows en and ar", async () => {
    expect(parseSignup({ acceptTerms: true,  email: "a@b.co", password: "long-enough", locale: "ar" }).locale).toBe("ar");
    expect(parseSignup({ acceptTerms: true,  email: "a@b.co", password: "long-enough", locale: "fr" }).locale).toBe("en");
    expect(code(await rejection(() => parseSignup({ email: "a@b.co", password: "long-enough" })))).toBe("terms_required");
    expect(code(await rejection(() => parseSignup({ acceptTerms: "true", email: "a@b.co", password: "long-enough" })))).toBe("terms_required");
  });
});

describe("new workspace input", () => {
  it("derives the slug from the name, collapses hyphens, and needs the terms", async () => {
    expect(parseNewWorkspace({ name: "Palm  Homes!!", acceptTerms: true })).toEqual({ name: "Palm  Homes!!", brandName: "Palm  Homes!!", slug: "palm-homes", locale: "en" });
    expect(parseNewWorkspace({ name: "Palm", acceptTerms: true, locale: "ar" }).locale).toBe("ar");
    expect(parseNewWorkspace({ name: "Palm", acceptTerms: true, locale: "fr" }).locale).toBe("en");
    expect(normalizeSlug("--North---Star--")).toBe("north-star");
    expect(code(await rejection(() => parseNewWorkspace({ name: "Palm" })))).toBe("terms_required");
    expect(code(await rejection(() => parseNewWorkspace({ name: "Palm", acceptTerms: "true" })))).toBe("terms_required");
    expect(code(await rejection(() => parseNewWorkspace({ name: "", acceptTerms: true })))).toBe("invalid_name");
    expect(code(await rejection(() => parseNewWorkspace({ name: "P", slug: "!", acceptTerms: true })))).toBe("invalid_slug");
    expect(code(await rejection(() => parseNewWorkspace({ name: "Palm", slug: "x".repeat(49), acceptTerms: true })))).toBe("invalid_slug");
  });
});

describe("signup and verify", () => {
  it("creates an unverified login with no workspace and a hashed 24-hour link in the chosen language", async () => {
    const db = memory();
    const { service, mail } = authOf(db);
    const start = Date.parse("2026-10-09T09:00:00Z");
    service.now = () => new Date(start);
    const result = await service.signup(parseSignup({ acceptTerms: true,  email: "New@Broker.ae", password: "palm-pass-1", locale: "ar" }));
    expect(result.ok).toBe(true);
    const token = result.link?.split("/verify/")[1] ?? "";
    expect(token.length).toBeGreaterThan(10);
    expect(db.users).toHaveLength(1);
    expect(db.users[0]).toMatchObject({ email: "new@broker.ae", emailVerifiedAt: null, workspaceId: null, superadmin: false });
    expect(db.users[0]?.passwordHash).not.toContain("palm-pass-1");
    expect(db.tokens[0]).toMatchObject({ kind: "verify", locale: "ar", tokenHash: hashAuthToken(token) });
    expect(db.tokens[0]?.expiresAt).toEqual(new Date(start + VERIFY_TTL_MS));
    expect(JSON.stringify(db.tokens)).not.toContain(token);
    expect(mail[0]?.subject).toMatch(/[\u0600-\u06FF]/);
    expect(mail[0]?.text).toContain("لم تسجّل؟ تجاهل هذه الرسالة ولن يُنشأ أي حساب.");
    expect(db.memberships).toHaveLength(0);
  });

  it("tells a stranger that ignoring the verify email creates no account", () => {
    const en = verifyMail({ link: "https://app.example/verify/abc", locale: "en" });
    expect(en.text).toContain("Didn't sign up? Ignore this email and no account will be created.");
    const ar = verifyMail({ link: "https://app.example/verify/abc", locale: "ar" });
    expect(ar.text).toContain("لم تسجّل؟ تجاهل هذه الرسالة ولن يُنشأ أي حساب.");
  });

  it("answers a taken email exactly like a new one and sends nothing for a verified login", async () => {
    process.env.NODE_ENV = "production";
    const db = memory();
    db.users.push(user({ id: "u-old", email: "taken@broker.ae", emailVerifiedAt: new Date() }));
    const { service, mail } = authOf(db);
    const fresh = await service.signup(parseSignup({ acceptTerms: true,  email: "fresh@broker.ae", password: "palm-pass-1" }));
    const taken = await service.signup(parseSignup({ acceptTerms: true,  email: "taken@broker.ae", password: "palm-pass-1" }));
    expect(taken).toEqual(fresh);
    expect(taken).toEqual({ ok: true });
    expect(mail.map((row) => row.to)).toEqual(["fresh@broker.ae"]);
    expect(db.tokens.filter((row) => row.email === "taken@broker.ae")).toHaveLength(0);
  });

  it("never returns the link in production or once mail is sent", async () => {
    process.env.NODE_ENV = "production";
    const db = memory();
    expect(await authOf(db).service.signup(parseSignup({ acceptTerms: true,  email: "a@broker.ae", password: "palm-pass-1" }))).toEqual({ ok: true });
    delete process.env.NODE_ENV;
    const emailed = authOf(db, true).service;
    expect(await emailed.signup(parseSignup({ acceptTerms: true,  email: "b@broker.ae", password: "palm-pass-1" }))).toEqual({ ok: true });
  });

  it("verifies once, signs in with no workspace, and refuses an expired link", async () => {
    const db = memory();
    const { service } = authOf(db);
    let clock = Date.parse("2026-10-09T09:00:00Z");
    service.now = () => new Date(clock);
    const token = linkToken(await service.signup(parseSignup({ acceptTerms: true,  email: "new@broker.ae", password: "palm-pass-1" })));
    const claims = await service.verifyEmail(token);
    expect(claims).toEqual({ workspaceId: "", role: "owner", email: "new@broker.ae", superadmin: false, sessionVersion: 1, membershipId: null });
    expect(db.users[0]?.emailVerifiedAt).toEqual(new Date(clock));
    expect(await compare("palm-pass-1", String(db.users[0]?.passwordHash))).toBe(true);
    expect(code(await rejection(service.verifyEmail(token)))).toBe("invalid_token");

    const late = linkToken(await service.signup(parseSignup({ acceptTerms: true,  email: "late@broker.ae", password: "palm-pass-1" })));
    clock += VERIFY_TTL_MS;
    expect(await rejection(service.verifyEmail(late))).toBeInstanceOf(BadRequestException);
    expect(db.users.find((row) => row.email === "late@broker.ae")?.emailVerifiedAt).toBeNull();
  });

  it("lets the inbox owner's own link set the password when someone pre-registered their email", async () => {
    const db = memory();
    const { service } = authOf(db);
    const squatter = linkToken(await service.signup(parseSignup({ acceptTerms: true,  email: "victim@broker.ae", password: "squatter-pass" })));
    const own = linkToken(await service.signup(parseSignup({ acceptTerms: true,  email: "victim@broker.ae", password: "victim-pass-1" })));
    expect(db.users).toHaveLength(1);
    expect(await compare("victim-pass-1", String(db.users[0]?.passwordHash))).toBe(true);
    expect(await compare("squatter-pass", String(db.users[0]?.passwordHash))).toBe(false);
    await service.verifyEmail(own);
    const hashAfter = String(db.users[0]?.passwordHash);
    expect(await compare("victim-pass-1", hashAfter)).toBe(true);
    expect(code(await rejection(service.verifyEmail(squatter)))).toBe("invalid_token");
    expect(db.users[0]?.passwordHash).toBe(hashAfter);
  });

  it("overwrites the pending password and invalidates the earlier verify token on re-register", async () => {
    const db = memory();
    const { service } = authOf(db);
    const first = linkToken(await service.signup(parseSignup({ acceptTerms: true,  email: "owner@broker.ae", password: "first-pass-1" })));
    const firstRow = db.tokens[0];
    const second = linkToken(await service.signup(parseSignup({ acceptTerms: true,  email: "owner@broker.ae", password: "second-pass" })));
    expect(db.users).toHaveLength(1);
    expect(firstRow?.usedAt).toBeTruthy();
    expect(db.tokens.filter((row) => row.usedAt === null)).toHaveLength(1);
    expect(await compare("second-pass", String(db.users[0]?.passwordHash))).toBe(true);
    expect(code(await rejection(service.verifyEmail(first)))).toBe("invalid_token");
    expect(await compare("second-pass", String(db.users[0]?.passwordHash))).toBe(true);
    await service.verifyEmail(second);
    expect(await compare("second-pass", String(db.users[0]?.passwordHash))).toBe(true);
    expect(await compare("first-pass-1", String(db.users[0]?.passwordHash))).toBe(false);
  });

  it("drops a pre-verification password when the owner confirms through resend or magic", async () => {
    const resentDb = memory();
    const resent = authOf(resentDb);
    await resent.service.signup(parseSignup({ acceptTerms: true,  email: "owner@broker.ae", password: "attacker-pass" }));
    const resentLink = await resent.service.resendVerify({ email: "owner@broker.ae", locale: "en" });
    await resent.service.verifyEmail(linkToken(resentLink));
    expect(resentDb.users[0]?.emailVerifiedAt).toBeTruthy();
    expect(await compare("attacker-pass", String(resentDb.users[0]?.passwordHash))).toBe(false);

    const magicDb = memory();
    const magic = authOf(magicDb);
    const attacker = linkToken(await magic.service.signup(parseSignup({ acceptTerms: true,  email: "owner@broker.ae", password: "attacker-pass" })));
    const sent = await magic.service.requestMagic({ email: "owner@broker.ae", locale: "en" });
    expect(sent.link).toContain("/verify/");
    await magic.service.verifyEmail(linkToken(sent));
    expect(await compare("attacker-pass", String(magicDb.users[0]?.passwordHash))).toBe(false);
    expect(code(await rejection(magic.service.verifyEmail(attacker)))).toBe("invalid_token");
  });

  it("resends only to an unverified login and always answers the same", async () => {
    const db = memory();
    db.users.push(user({ id: "u-done", email: "done@broker.ae", emailVerifiedAt: new Date() }));
    const { service } = authOf(db);
    await service.signup(parseSignup({ acceptTerms: true,  email: "wait@broker.ae", password: "palm-pass-1" }));
    const before = db.tokens.length;
    const resent = await service.resendVerify({ email: "Wait@Broker.ae", locale: "en" });
    expect(resent.ok).toBe(true);
    expect(db.tokens).toHaveLength(before + 1);
    expect(db.tokens.at(-1)?.passwordHash).toBeNull();
    expect(await service.resendVerify({ email: "done@broker.ae", locale: "en" })).toEqual({ ok: true });
    expect(await service.resendVerify({ email: "nobody@broker.ae", locale: "en" })).toEqual({ ok: true });
    expect(await service.resendVerify({ email: "not an email", locale: "en" })).toEqual({ ok: true });
    expect(db.tokens).toHaveLength(before + 1);
    await service.verifyEmail(linkToken(resent));
    const verified = db.users.find((row) => row.email === "wait@broker.ae");
    expect(verified?.emailVerifiedAt).toBeTruthy();
    expect(await compare("palm-pass-1", String(verified?.passwordHash))).toBe(false);
  });
});

describe("magic link", () => {
  it("signs a verified user in once inside 15 minutes and leaves the password alone", async () => {
    const db = memory();
    db.users.push(user({ id: "u-1", email: "owner@broker.ae", emailVerifiedAt: new Date(), passwordHash: "kept", sessionVersion: 3 }));
    db.memberships.push({ id: "mb_1", userId: "u-1", workspaceId: "ws-1", role: "owner" });
    const { service, mail } = authOf(db);
    let clock = Date.parse("2026-10-09T09:00:00Z");
    service.now = () => new Date(clock);
    const sent = await service.requestMagic({ email: " Owner@Broker.ae ", locale: "ar" });
    const token = sent.link?.split("/magic/")[1] ?? "";
    expect(db.tokens.at(-1)).toMatchObject({ kind: "magic", locale: "ar", tokenHash: hashAuthToken(token) });
    expect(db.tokens.at(-1)?.expiresAt).toEqual(new Date(clock + MAGIC_TTL_MS));
    expect(mail.at(-1)?.subject).toMatch(/[\u0600-\u06FF]/);
    clock += MAGIC_TTL_MS - 1;
    expect(await service.acceptMagic(token)).toEqual({
      workspaceId: "ws-1",
      role: "owner",
      email: "owner@broker.ae",
      superadmin: false,
      sessionVersion: 3,
      membershipId: "mb_1",
    });
    expect(db.users[0]).toMatchObject({ passwordHash: "kept", sessionVersion: 3 });
    expect(code(await rejection(service.acceptMagic(token)))).toBe("invalid_token");
  });

  it("refuses an expired link", async () => {
    const db = memory();
    db.users.push(user({ id: "u-1", email: "owner@broker.ae", emailVerifiedAt: new Date() }));
    const { service } = authOf(db);
    const start = Date.parse("2026-10-09T09:00:00Z");
    service.now = () => new Date(start);
    const token = (await service.requestMagic({ email: "owner@broker.ae", locale: "en" })).link?.split("/magic/")[1] ?? "";
    service.now = () => new Date(start + MAGIC_TTL_MS);
    expect(code(await rejection(service.acceptMagic(token)))).toBe("invalid_token");
  });

  it("sends an unverified email a verify link, never a session", async () => {
    const db = memory();
    db.users.push(user({ id: "u-1", email: "wait@broker.ae", emailVerifiedAt: null }));
    const { service } = authOf(db);
    const sent = await service.requestMagic({ email: "wait@broker.ae", locale: "en" });
    expect(sent.link).toContain("/verify/");
    expect(db.tokens.map((row) => row.kind)).toEqual(["verify"]);
    expect(code(await rejection(service.acceptMagic(sent.link?.split("/verify/")[1] ?? "")))).toBe("invalid_token");
  });

  it("does not sign in an address that lost its verification after the link went out", async () => {
    const db = memory();
    db.users.push(user({ id: "u-1", email: "owner@broker.ae", emailVerifiedAt: new Date() }));
    const { service } = authOf(db);
    const token = (await service.requestMagic({ email: "owner@broker.ae", locale: "en" })).link?.split("/magic/")[1] ?? "";
    db.users[0]!.emailVerifiedAt = null;
    expect(code(await rejection(service.acceptMagic(token)))).toBe("invalid_token");
  });

  it("answers an unknown email, a superadmin, and junk the same and mails nobody", async () => {
    process.env.NODE_ENV = "production";
    const db = memory();
    db.users.push(user({ id: "root", email: "root@getsabbaq.com", superadmin: true, emailVerifiedAt: new Date() }));
    db.users.push(user({ id: "u-1", email: "owner@broker.ae", emailVerifiedAt: new Date() }));
    const { service, mail } = authOf(db);
    const known = await service.requestMagic({ email: "owner@broker.ae", locale: "en" });
    for (const email of ["nobody@broker.ae", "root@getsabbaq.com", "not an email", ""]) {
      expect(await service.requestMagic({ email, locale: "en" })).toEqual(known);
    }
    expect(mail.map((row) => row.to)).toEqual(["owner@broker.ae"]);
  });

  it("rate-limits like forgot-password: five per email, twenty per IP, with Retry-After", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = memory();
    const { service } = authOf(db);
    const controller = new DeskController({} as DeskService, {} as WhatsAppService, service, undefined, new MemoryFixedWindowStore());
    const headers: Record<string, string> = {};
    const res = { setHeader: (name: string, value: string) => (headers[name] = value) } as unknown as Response;
    for (let i = 0; i < PUBLIC_LIMITS.magicEmail; i++) {
      await controller.requestMagic({ email: "a@broker.ae" }, `198.51.100.${i}`, undefined, res);
    }
    const limited = await rejection(controller.requestMagic({ email: "A@Broker.ae" }, "198.51.100.99", undefined, res));
    expect(limited).toBeInstanceOf(TooManyRequestsException);
    expect(Number(headers["Retry-After"])).toBeGreaterThan(0);
    for (let i = 0; i < PUBLIC_LIMITS.magicIp; i++) {
      await controller.requestMagic({ email: `p${i}@broker.ae` }, "203.0.113.1", undefined, res);
    }
    expect(await rejection(controller.requestMagic({ email: "last@broker.ae" }, "203.0.113.1", undefined, res))).toBeInstanceOf(
      TooManyRequestsException,
    );
    expect(PUBLIC_LIMITS.magicIp).toBe(PUBLIC_LIMITS.forgotIp);
    expect(PUBLIC_LIMITS.magicEmail).toBe(PUBLIC_LIMITS.forgotEmail);
  });

  it("maps both routes as public auth", () => {
    expect(permissionFor("POST", "/v1/auth/magic")).toBe("auth");
    expect(permissionFor("POST", "/v1/auth/magic/accept")).toBe("auth");
  });
});

describe("signup abuse", () => {
  type Sent = { url: string; body: URLSearchParams };
  function turnstile(reply: (token: string) => unknown, options: Partial<SignupAbuseOptions> = {}) {
    const sent: Sent[] = [];
    const abuse = new SignupAbuse({
      secret: "ts-secret",
      fetch: async (url, init) => {
        const body = new URLSearchParams(String(init.body));
        sent.push({ url, body });
        return { ok: true, json: async () => reply(body.get("response") ?? "") };
      },
      ...options,
    });
    return { abuse, sent };
  }
  const human = (token: string) => (token === "good-token" ? { success: true, action: "signup", hostname: "app.getsabbaq.com" } : { success: false });

  function guarded(abuse: SignupAbuse) {
    process.env.PRODUCT_MODE = "1";
    const db = memory();
    const { service, mail } = authOf(db);
    const controller = new DeskController(
      { platformSettings: async () => ({}) } as unknown as DeskService,
      {} as WhatsAppService,
      service,
      undefined,
      new MemoryFixedWindowStore(),
      undefined,
      undefined,
      undefined,
      abuse,
    );
    const headers: Record<string, string> = {};
    const res = { setHeader: (name: string, value: string) => (headers[name] = value) } as unknown as Response;
    return { db, mail, controller, res, headers };
  }

  it("creates no user for a missing, bad, or wrong-action token", async () => {
    const { abuse, sent } = turnstile((token) => (token === "magic-token" ? { success: true, action: "magic" } : human(token)));
    const { db, mail, controller, res } = guarded(abuse);
    for (const [i, turnstileToken] of [undefined, "", "bad-token", "magic-token", "x".repeat(2_049), 42].entries()) {
      const email = `new${i}@broker.ae`;
      const error = await rejection(controller.signup({ acceptTerms: true, email, password: "palm-pass-1", turnstileToken }, "203.0.113.5", undefined, res));
      expect(error).toBeInstanceOf(BadRequestException);
      expect(code(error)).toBe("captcha_failed");
    }
    expect(db.users).toHaveLength(0);
    expect(mail).toHaveLength(0);
    expect(sent.map((row) => row.body.get("response"))).toEqual(["bad-token", "magic-token"]);
    expect(sent[0]?.url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(sent[0]?.body.get("secret")).toBe("ts-secret");
    expect(sent[0]?.body.get("remoteip")).toBe("203.0.113.5");
    await controller.signup({ acceptTerms: true, email: "new@broker.ae", password: "palm-pass-1", turnstileToken: "good-token" }, "203.0.113.5", undefined, res);
    expect(db.users).toHaveLength(1);
  });

  it("returns 503 signup_unavailable in production when mail or Turnstile is missing", async () => {
    process.env.NODE_ENV = "production";
    process.env.RESEND_API_KEY = "re_test";
    process.env.EMAIL_FROM = "Sabbaq <hello@getsabbaq.com>";
    process.env.TURNSTILE_SECRET_KEY = "ts-secret";
    process.env.TURNSTILE_SITE_KEY = "site-key";
    const { abuse } = turnstile(human);
    const open = guarded(abuse);
    const created = await open.controller.signup(
      { acceptTerms: true, email: "new@broker.ae", password: "palm-pass-1", turnstileToken: "good-token" },
      "203.0.113.8",
      undefined,
      open.res,
    );
    expect(created).toEqual({ ok: true });
    expect(open.db.users).toHaveLength(1);
    expect(created).not.toHaveProperty("link");

    delete process.env.EMAIL_FROM;
    const closedMail = guarded(abuse);
    const mailError = await rejection(
      closedMail.controller.signup(
        { email: "new@broker.ae", password: "palm-pass-1", turnstileToken: "good-token" },
        "203.0.113.8",
        undefined,
        closedMail.res,
      ),
    );
    expect(mailError).toBeInstanceOf(ServiceUnavailableException);
    expect((mailError as ServiceUnavailableException).getStatus()).toBe(503);
    expect(code(mailError)).toBe("signup_unavailable");
    expect(closedMail.db.users).toHaveLength(0);

    process.env.EMAIL_FROM = "Sabbaq <hello@getsabbaq.com>";
    delete process.env.RESEND_API_KEY;
    const closedResend = guarded(abuse);
    expect(
      code(
        await rejection(
          closedResend.controller.signup(
            { email: "new@broker.ae", password: "palm-pass-1", turnstileToken: "good-token" },
            "203.0.113.8",
            undefined,
            closedResend.res,
          ),
        ),
      ),
    ).toBe("signup_unavailable");
    expect(closedResend.db.users).toHaveLength(0);

    process.env.RESEND_API_KEY = "re_test";
    delete process.env.TURNSTILE_SECRET_KEY;
    const closedSecret = guarded(new SignupAbuse({ failClosed: true }));
    const secretError = await rejection(
      closedSecret.controller.signup({ acceptTerms: true, email: "new@broker.ae", password: "palm-pass-1" }, "203.0.113.8", undefined, closedSecret.res),
    );
    expect(secretError).toBeInstanceOf(ServiceUnavailableException);
    expect(code(secretError)).toBe("signup_unavailable");
    expect(closedSecret.db.users).toHaveLength(0);

    process.env.TURNSTILE_SECRET_KEY = "ts-secret";
    delete process.env.TURNSTILE_SITE_KEY;
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    const closedSite = guarded(abuse);
    expect(
      code(
        await rejection(
          closedSite.controller.signup(
            { email: "new@broker.ae", password: "palm-pass-1", turnstileToken: "good-token" },
            "203.0.113.9",
            undefined,
            closedSite.res,
          ),
        ),
      ),
    ).toBe("signup_unavailable");
    expect(closedSite.db.users).toHaveLength(0);
  });

  it("publishes signup status without a session and keeps http booking links off", async () => {
    expect(signupOpen({ NODE_ENV: "development" })).toBe(true);
    expect(signupOpen({ NODE_ENV: "production", RESEND_API_KEY: "k", EMAIL_FROM: "a@b.co", TURNSTILE_SECRET_KEY: "s" })).toBe(false);
    expect(
      signupOpen({
        NODE_ENV: "production",
        RESEND_API_KEY: "k",
        EMAIL_FROM: "a@b.co",
        TURNSTILE_SECRET_KEY: "s",
        NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site",
      }),
    ).toBe(true);
    expect(bookingUrl({ BOOKING_URL: "http://calendly.com/sabbaq/demo" })).toBeNull();
    expect(bookingUrl({ NEXT_PUBLIC_CALENDAR_URL: "https://calendly.com/sabbaq/demo" })).toBe("https://calendly.com/sabbaq/demo");
    process.env.NODE_ENV = "production";
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    delete process.env.TURNSTILE_SECRET_KEY;
    process.env.BOOKING_URL = "https://calendly.com/sabbaq/demo";
    const body = await new PublicDemoController({} as never).signupStatus();
    expect(body).toEqual({ open: false, bookingUrl: "https://calendly.com/sabbaq/demo" });
    expect(readSignupStatus({ NODE_ENV: "test" }).open).toBe(true);
    expect(permissionFor("GET", "/v1/public/signup-status")).toBe("public");
    expect(permissionFor("POST", "/v1/public/signup-status")).toBe("deny");
    expect(permissionFor("GET", "/v1/public/signup-status/extra")).toBe("deny");
  });

  it("fails closed when siteverify is down, on the wrong hostname, or unset in production", async () => {
    const down = new SignupAbuse({ secret: "s", fetch: async () => Promise.reject(new Error("timeout")) });
    expect(await down.verify("good-token", "signup")).toBe(false);
    const http = new SignupAbuse({ secret: "s", fetch: async () => ({ ok: false, json: async () => ({ success: true }) }) });
    expect(await http.verify("good-token", "signup")).toBe(false);
    const { abuse } = turnstile(human, { hostnames: ["other.example.com"] });
    expect(await abuse.verify("good-token", "signup")).toBe(false);
    expect(await turnstile(human, { hostnames: ["APP.getsabbaq.com"] }).abuse.verify("good-token", "signup")).toBe(true);
    expect(await SignupAbuse.fromEnv({ NODE_ENV: "production" }).verify("anything", "signup")).toBe(false);
    expect(await SignupAbuse.fromEnv({ NODE_ENV: "development" }).verify(undefined, "signup")).toBe(true);
  });

  it("requires the widget action and hostname, and replays a token Cloudflare has already burned", async () => {
    const { abuse } = turnstile(() => ({ success: true, hostname: "app.getsabbaq.com" }), { hostnames: ["app.getsabbaq.com"] });
    expect(await abuse.verify("bare-token", "signup", "203.0.113.9")).toBe(false);

    let calls = 0;
    const replay = new SignupAbuse({
      secret: "s",
      hostnames: ["app.getsabbaq.com"],
      fetch: async (_url, init) => {
        calls += 1;
        const token = new URLSearchParams(String(init.body)).get("response");
        if (calls === 1 && token === "once") {
          return { ok: true, json: async () => ({ success: true, action: "signup", hostname: "app.getsabbaq.com" }) };
        }
        return { ok: true, json: async () => ({ success: false, "error-codes": ["timeout-or-duplicate"] }) };
      },
    });
    expect(await replay.verify("once", "signup", "203.0.113.9")).toBe(true);
    expect(await replay.verify("once", "signup", "203.0.113.9")).toBe(true);
    expect(calls).toBe(1);
    expect(await replay.verify("once", "magic", "203.0.113.9")).toBe(false);
    await expect(replay.verify("once", "signup")).resolves.toBe(true);

    let release: (value: { ok: boolean; json: () => Promise<unknown> }) => void = () => undefined;
    const gate = new Promise<{ ok: boolean; json: () => Promise<unknown> }>((resolve) => {
      release = resolve;
    });
    let fetches = 0;
    const shared = new SignupAbuse({
      secret: "s",
      fetch: async () => {
        fetches += 1;
        return gate;
      },
    });
    const first = shared.verify("same", "forgot", "192.0.2.8");
    const second = shared.verify("same", "forgot", "192.0.2.8");
    release({ ok: true, json: async () => ({ success: true, action: "forgot", hostname: "app.getsabbaq.com" }) });
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(fetches).toBe(1);
    await expect(replay.verify("once", "signup")).resolves.toBe(true);
  });

  it("answers a disposable or env-denied domain like a real signup and writes nothing", async () => {
    let action = "signup";
    const { abuse } = turnstile(() => ({ success: true, action, hostname: "app.getsabbaq.com" }), { denyDomains: parseDenyDomains(" @Spam.example , .junk.test;bad") });
    const { db, mail, controller, res } = guarded(abuse);
    for (const email of ["x@mailinator.com", "x@eu.Mailinator.com", "x@spam.example", "x@inbox.junk.test", "x@yopmail.fr"]) {
      const result = await controller.signup({ acceptTerms: true, email, password: "palm-pass-1", turnstileToken: "t" }, "198.51.100.2", undefined, res);
      expect(result).toEqual({ ok: true });
    }
    action = "magic";
    expect(await controller.requestMagic({ email: "x@mailinator.com", turnstileToken: "t" }, "198.51.100.3", undefined, res)).toEqual({ ok: true });
    action = "resend";
    expect(await controller.resendVerify({ email: "x@mailinator.com", turnstileToken: "t" }, "198.51.100.3", undefined, res)).toEqual({ ok: true });
    expect(db.users).toHaveLength(0);
    expect(db.tokens).toHaveLength(0);
    expect(mail).toHaveLength(0);
    expect(isDeniedDomain("x@notmailinator.com")).toBe(false);
    expect(isDeniedDomain("x@broker.ae")).toBe(false);
    expect([...parseDenyDomains("bad, ok.test")]).toEqual(["ok.test"]);
  });

  it("refuses the 11th signup from one IP with Retry-After, before calling Cloudflare", async () => {
    const { abuse, sent } = turnstile(() => ({ success: true, action: "signup", hostname: "app.getsabbaq.com" }));
    const { controller, res, headers } = guarded(abuse);
    for (let i = 0; i < PUBLIC_LIMITS.signupIp; i++) {
      await controller.signup({ acceptTerms: true, email: `u${i}@broker.ae`, password: "palm-pass-1", turnstileToken: `t${i}` }, "192.0.2.10", undefined, res);
    }
    const limited = await rejection(
      controller.signup({ acceptTerms: true, email: "u99@broker.ae", password: "palm-pass-1", turnstileToken: "t" }, "192.0.2.10", undefined, res),
    );
    expect(limited).toBeInstanceOf(TooManyRequestsException);
    expect(Number(headers["Retry-After"])).toBeGreaterThan(0);
    expect(sent).toHaveLength(PUBLIC_LIMITS.signupIp);
    expect(PUBLIC_LIMITS.signupIp).toBe(10);
  });

  it("asks for a token on magic, resend, and forgot, but forgot stays open while Turnstile is unset", async () => {
    const { abuse } = turnstile(() => ({ success: false }));
    const { controller, res } = guarded(abuse);
    for (const call of [
      () => controller.requestMagic({ email: "a@broker.ae" }, "192.0.2.20", undefined, res),
      () => controller.resendVerify({ email: "a@broker.ae" }, "192.0.2.20", undefined, res),
      () => controller.forgot({ email: "a@broker.ae" }, "192.0.2.20", undefined, res),
    ]) {
      expect(code(await rejection(call))).toBe("captcha_failed");
    }
    const open = guarded(new SignupAbuse({ failClosed: true }));
    expect(await open.controller.forgot({ email: "a@broker.ae" }, "192.0.2.21", undefined, open.res)).toMatchObject({ ok: true });
    expect(code(await rejection(() => open.controller.requestMagic({ email: "a@broker.ae" }, "192.0.2.21", undefined, open.res)))).toBe(
      "captcha_failed",
    );
  });
});

describe("google sign-in", () => {
  const config = { clientId: "client-1.apps.googleusercontent.com", clientSecret: "g-secret", redirectUri: "https://app.getsabbaq.com/auth/google/callback" };
  const secret = "s".repeat(32);
  const clock = Date.parse("2026-10-09T09:00:00Z");

  function idToken(claims: Record<string, unknown>) {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    return `${part({ alg: "RS256" })}.${part(claims)}.sig`;
  }

  function google(claims: (nonce: string) => Record<string, unknown>, reply: { ok?: boolean } = {}) {
    const exchanges: URLSearchParams[] = [];
    let nonce = "";
    const auth = new GoogleAuth({
      config,
      secret,
      now: () => clock,
      fetch: async (_url, init) => {
        const body = new URLSearchParams(String(init.body));
        exchanges.push(body);
        return { ok: reply.ok ?? true, status: reply.ok === false ? 400 : 200, json: async () => ({ id_token: idToken(claims(nonce)) }) };
      },
    });
    const begin = (input?: { invite?: string }) => {
      const started = auth.start(input);
      const url = new URL(started.url);
      nonce = url.searchParams.get("nonce") ?? "";
      return { ...started, query: url.searchParams };
    };
    return { auth, exchanges, begin };
  }

  const verified = (email: string, sub = "google-sub-1") => (nonce: string) => ({
    iss: "https://accounts.google.com",
    aud: config.clientId,
    exp: clock / 1000 + 3600,
    iat: clock / 1000,
    nonce,
    sub,
    email,
    email_verified: true,
  });

  it("starts a PKCE code flow and needs both the client id and secret", () => {
    const { begin } = google(verified("a@broker.ae"));
    const started = begin();
    expect(started.url.startsWith("https://accounts.google.com/o/oauth2/v2/auth?")).toBe(true);
    expect(started.query.get("client_id")).toBe(config.clientId);
    expect(started.query.get("redirect_uri")).toBe(config.redirectUri);
    expect(started.query.get("response_type")).toBe("code");
    expect(started.query.get("code_challenge_method")).toBe("S256");
    expect(started.query.get("scope")).toBe("openid email profile");
    expect(started.state.startsWith("g1.")).toBe(true);
    expect(started.url).not.toContain("g-secret");
    expect(googleConfig({ GOOGLE_CLIENT_ID: "id" })).toBeNull();
    expect(googleConfig({ GOOGLE_CLIENT_SECRET: "s" })).toBeNull();
    expect(googleConfig({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "s", APP_ORIGIN: "https://app.getsabbaq.com/" })?.redirectUri).toBe(
      "https://app.getsabbaq.com/auth/google/callback",
    );
    expect(new GoogleAuth({ config: null, secret }).enabled).toBe(false);
  });

  it("rejects a state mismatch, a forged or expired state blob, and never swaps the code", async () => {
    const { auth, exchanges, begin } = google(verified("a@broker.ae"));
    const first = begin();
    const second = begin();
    const state = first.query.get("state");
    for (const attempt of [
      { code: "c", state: second.query.get("state"), stateBlob: first.state },
      { code: "c", state: "", stateBlob: first.state },
      { code: "c", state, stateBlob: undefined },
      { code: "c", state, stateBlob: `${first.state.slice(0, -2)}00` },
      { code: "c", state, stateBlob: signGoogleState({ state: String(state), verifier: "v", nonce: "n", exp: clock - 1 }, secret) },
      { code: "c", state, stateBlob: signGoogleState({ state: String(state), verifier: "v", nonce: "n", exp: clock + 1000 }, "other-secret".repeat(3)) },
    ]) {
      expect(code(await rejection(auth.finish(attempt)))).toBe("google_state");
    }
    expect(exchanges).toHaveLength(0);
    expect(readGoogleState(first.state, secret, clock + GOOGLE_STATE_TTL_MS + 1)).toBeNull();
  });

  it("swaps the code with the PKCE verifier and checks issuer, audience, expiry, and nonce", async () => {
    const good = google(verified("a@broker.ae"));
    const started = good.begin();
    const identity = await good.auth.finish({ code: "auth-code", state: started.query.get("state"), stateBlob: started.state });
    expect(identity).toEqual({ sub: "google-sub-1", email: "a@broker.ae", emailVerified: true });
    const sent = good.exchanges[0];
    expect(sent?.get("code")).toBe("auth-code");
    expect(sent?.get("client_secret")).toBe("g-secret");
    expect(sent?.get("grant_type")).toBe("authorization_code");
    const verifier = readGoogleState(started.state, secret, clock)?.verifier ?? "";
    expect(sent?.get("code_verifier")).toBe(verifier);
    expect(createHash("sha256").update(verifier).digest("base64url")).toBe(started.query.get("code_challenge"));

    const invited = google(verified("agent@alpha.test"));
    const invite = "inviteTokenValue0000000000000000";
    const withInvite = invited.begin({ invite });
    const invitedIdentity = await invited.auth.finish({ code: "auth-code", state: withInvite.query.get("state"), stateBlob: withInvite.state });
    expect(invitedIdentity).toEqual({ sub: "google-sub-1", email: "agent@alpha.test", emailVerified: true, invite });

    for (const bad of [
      (nonce: string) => ({ ...verified("a@broker.ae")(nonce), iss: "https://evil.example" }),
      (nonce: string) => ({ ...verified("a@broker.ae")(nonce), aud: "someone-else" }),
      (nonce: string) => ({ ...verified("a@broker.ae")(nonce), exp: clock / 1000 - 3600 }),
      () => ({ ...verified("a@broker.ae")("other-nonce") }),
      (nonce: string) => ({ ...verified("a@broker.ae")(nonce), sub: "" }),
    ]) {
      const flow = google(bad);
      const run = flow.begin();
      expect(code(await rejection(flow.auth.finish({ code: "c", state: run.query.get("state"), stateBlob: run.state })))).toBe("google_failed");
    }
    const refused = google(verified("a@broker.ae"), { ok: false });
    const run = refused.begin();
    expect(code(await rejection(refused.auth.finish({ code: "c", state: run.query.get("state"), stateBlob: run.state })))).toBe("google_failed");
  });

  it("creates a new Google email verified, with a password nobody knows", async () => {
    const db = memory();
    const { service } = authOf(db);
    service.now = () => new Date(clock);
    expect(code(await rejection(service.googleSignIn({ sub: "g-new", email: "New@Broker.ae", emailVerified: true })))).toBe("terms_required");
    expect(db.users).toHaveLength(0);
    const claims = await service.googleSignIn({ sub: "g-new", email: "New@Broker.ae", emailVerified: true }, { termsAccepted: true });
    expect(claims).toEqual({ workspaceId: "", role: "owner", email: "new@broker.ae", superadmin: false, sessionVersion: 0, membershipId: null });
    const row = db.users[0];
    expect(row?.emailVerifiedAt).toEqual(new Date(clock));
    expect(row?.googleSub).toBe("g-new");
    expect(String(row?.passwordHash)).toMatch(/^\$2[aby]\$/);
    expect(row?.termsVersion).toBe("1.0");
    expect(row?.termsAcceptedAt).toEqual(new Date(clock));
    expect(await service.googleSignIn({ sub: "g-new", email: "new@broker.ae", emailVerified: true })).toEqual(claims);
    expect(db.users).toHaveLength(1);
  });

  it("does not create a Google account when production signup is closed, and still signs an existing one in", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    delete process.env.TURNSTILE_SECRET_KEY;
    delete process.env.TURNSTILE_SITE_KEY;
    const db = memory();
    const { service } = authOf(db);
    const error = await rejection(service.googleSignIn({ sub: "g-new", email: "new@broker.ae", emailVerified: true }));
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as ServiceUnavailableException).getStatus()).toBe(503);
    expect(code(error)).toBe("signup_unavailable");
    expect(db.users).toHaveLength(0);
    db.users.push(user({ id: "u-ok", email: "ok@broker.ae", emailVerifiedAt: new Date(clock), googleSub: "g-ok" }));
    const claims = await service.googleSignIn({ sub: "g-ok", email: "ok@broker.ae", emailVerified: true });
    expect(claims.email).toBe("ok@broker.ae");
    expect(db.users).toHaveLength(1);
  });

  it("links a verified local login, but never an unverified one or a different Google account", async () => {
    const db = memory();
    const { service } = authOf(db);
    db.users.push(user({ id: "u-ok", email: "ok@broker.ae", emailVerifiedAt: new Date(clock), passwordHash: "keep" }));
    db.users.push(user({ id: "u-wait", email: "wait@broker.ae", emailVerifiedAt: null }));
    db.users.push(user({ id: "u-root", email: "root@getsabbaq.com", emailVerifiedAt: new Date(clock), superadmin: true }));
    await service.googleSignIn({ sub: "g-ok", email: "ok@broker.ae", emailVerified: true });
    expect(db.users[0]?.googleSub).toBe("g-ok");
    expect(db.users[0]?.passwordHash).toBe("keep");

    expect(code(await rejection(service.googleSignIn({ sub: "g-wait", email: "wait@broker.ae", emailVerified: true })))).toBe("email_unverified");
    expect(db.users[1]?.googleSub).toBeUndefined();
    expect(code(await rejection(service.googleSignIn({ sub: "g-other", email: "ok@broker.ae", emailVerified: true })))).toBe("google_failed");
    expect(code(await rejection(service.googleSignIn({ sub: "g-root", email: "root@getsabbaq.com", emailVerified: true })))).toBe("google_password");
    expect(code(await rejection(service.googleSignIn({ sub: "g-x", email: "x@broker.ae", emailVerified: false })))).toBe("google_unverified");
    expect(db.users).toHaveLength(3);
  });

  it("guards the routes with product mode and the deny list, and does not challenge Google with Turnstile", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = memory();
    const { service } = authOf(db);
    const flow = google(verified("x@mailinator.com"));
    const abuse = new SignupAbuse({ secret: "t", fetch: async (_url, init) => ({ ok: true, json: async () => ({ success: new URLSearchParams(String(init.body)).get("response") === "human" }) }) });
    const store = new MemoryFixedWindowStore();
    const controller = new DeskController({} as DeskService, {} as WhatsAppService, service, undefined, store, undefined, undefined, undefined, abuse, flow.auth);
    const res = { setHeader: () => undefined } as unknown as Response;
    const started = await controller.startGoogle({}, "192.0.2.30", undefined, res);
    const state = new URL(started.url).searchParams.get("state");
    const denied = await rejection(controller.finishGoogle({ code: "c", state, stateBlob: started.state }, "192.0.2.30", undefined, res));
    expect(code(denied)).toBe("google_failed");
    expect(db.users).toHaveLength(0);

    const off = new DeskController({} as DeskService, {} as WhatsAppService, service, undefined, store, undefined, undefined, undefined, abuse, new GoogleAuth({ config: null, secret }));
    expect(await rejection(off.startGoogle({ turnstileToken: "human" }, "192.0.2.31", undefined, res))).toBeInstanceOf(NotFoundException);
    expect(permissionFor("POST", "/v1/auth/google/start")).toBe("auth");
    expect(permissionFor("POST", "/v1/auth/google/callback")).toBe("auth");
    delete process.env.PRODUCT_MODE;
    expect(await rejection(controller.startGoogle({ turnstileToken: "human" }, "192.0.2.32", undefined, res))).toBeInstanceOf(NotFoundException);
  });
});

describe("people and switcher routes", () => {
  function stubbed() {
    process.env.PRODUCT_MODE = "1";
    const calls: Array<[string, unknown]> = [];
    const auth = {
      invite: async (input: unknown) => (calls.push(["invite", input]), { ok: true }),
      switchWorkspace: async (input: unknown) => (calls.push(["switch", input]), { workspaceId: "ws-b" }),
      workspacesFor: async (email: string) => (calls.push(["list", email]), []),
    } as unknown as AuthService;
    return { calls, controller: new DeskController({} as DeskService, {} as WhatsAppService, auth) };
  }

  it("invites Admin (manager) or Agent only, defaulting to manager", async () => {
    const { calls, controller } = stubbed();
    await controller.inviteManager("ws-a", { email: "a@b.co" });
    await controller.inviteManager("ws-a", { email: "a@b.co", role: "agent" });
    expect(calls.map(([, input]) => (input as { role: string }).role)).toEqual(["manager", "agent"]);
    for (const role of ["owner", "superadmin", 1]) {
      expect(await rejection(() => controller.inviteManager("ws-a", { email: "a@b.co", role }))).toBeInstanceOf(BadRequestException);
    }
    expect(calls).toHaveLength(2);
  });

  it("creates the handoff agent before the invite mail, and a bad number sends nothing", async () => {
    process.env.PRODUCT_MODE = "1";
    const calls: Array<[string, unknown]> = [];
    const agents: unknown[] = [];
    const auth = { invite: async (input: unknown) => (calls.push(["invite", input]), { ok: true }) } as unknown as AuthService;
    const desk = {
      ensureHandoffAgent: async (_id: string, input: { phone: string }) => {
        agents.push(input);
        if (input.phone === "bad") throw new BadRequestException({ code: "invalid_phone" });
        return { created: true };
      },
    } as unknown as DeskService;
    const controller = new DeskController(desk, {} as WhatsAppService, auth);
    await expect(controller.inviteManager("ws-a", { email: "agent@alpha.test", role: "agent", phone: "bad" })).rejects.toBeInstanceOf(BadRequestException);
    expect(calls).toHaveLength(0);
    await controller.inviteManager("ws-a", { email: "agent@alpha.test", role: "agent", phone: "+971501234567", name: "Sara" });
    expect(agents.at(-1)).toMatchObject({ phone: "+971501234567", name: "Sara", email: "agent@alpha.test" });
    expect(calls).toHaveLength(1);
    delete process.env.PRODUCT_MODE;
  });

  it("switches a member, and refuses a superadmin, an impersonation, or a blank target", async () => {
    const { calls, controller } = stubbed();
    await controller.switchWorkspace({ workspaceId: " ws-b " }, "a@b.co");
    expect(calls).toEqual([["switch", { email: "a@b.co", workspaceId: "ws-b" }]]);
    expect(await rejection(() => controller.switchWorkspace({ workspaceId: "ws-b" }, "root@x.co", "1"))).toBeInstanceOf(ForbiddenException);
    expect(await rejection(() => controller.switchWorkspace({ workspaceId: "ws-b" }, "root@x.co", undefined, "1"))).toBeInstanceOf(ForbiddenException);
    expect(await rejection(() => controller.switchWorkspace({ workspaceId: "" }, "a@b.co"))).toBeInstanceOf(BadRequestException);
    expect(await rejection(() => controller.switchWorkspace({ workspaceId: "ws-b" }, undefined))).toBeInstanceOf(UnauthorizedException);
    expect(await controller.sessionWorkspaces("root@x.co", "1")).toEqual([]);
    expect(permissionFor("POST", "/v1/session/workspace")).toBe("session");
    expect(permissionFor("GET", "/v1/session/workspaces")).toBe("session");
    delete process.env.PRODUCT_MODE;
    expect(await rejection(() => controller.switchWorkspace({ workspaceId: "ws-b" }, "a@b.co"))).toBeInstanceOf(NotFoundException);
  });
});

describe("routes", () => {
  it("maps signup, verify, and resend as public auth and POST /workspaces as session-only", () => {
    expect(permissionFor("POST", "/v1/auth/signup")).toBe("auth");
    expect(permissionFor("POST", "/v1/auth/verify")).toBe("auth");
    expect(permissionFor("POST", "/v1/auth/verify/resend")).toBe("auth");
    expect(permissionFor("POST", "/v1/workspaces")).toBe("session");
    expect(permissionFor("GET", "/v1/workspaces")).toBe("deny");
  });

  it("lets a workspace-less session create a workspace and nothing else", async () => {
    process.env.PRODUCT_MODE = "1";
    const secret = "product-session-secret-32-characters";
    const person = { id: "u-new", email: "new@broker.ae", role: "owner", superadmin: false, sessionVersion: 1, workspaceId: null, memberships: [] };
    const token = signDeskSession({ workspaceId: "", role: "owner", email: person.email, superadmin: false, sessionVersion: 1 }, secret, 5_000_000);
    const create = { method: "POST", path: "/v1/workspaces", headers: { "x-desk-session": token, "x-workspace-id": "victim" } as Record<string, string> };
    await authorizeProductRequest(create, { secret, loadUser: async () => person, now: 1 });
    expect(create.headers["x-workspace-id"]).toBe("");
    expect(create.headers["x-desk-email"]).toBe("new@broker.ae");
    const inbox = { method: "GET", path: "/v1/conversations", headers: { "x-desk-session": token } };
    await expect(authorizeProductRequest(inbox, { secret, loadUser: async () => person, now: 1 })).rejects.toThrow("Workspace required");
  });

  it("refuses password login for an unverified signup with a stable code", async () => {
    process.env.PRODUCT_MODE = "1";
    const desk = {
      loginUser: async () => ({ workspaceId: "", role: "owner", email: "a@b.co", superadmin: false, sessionVersion: 0, membershipId: null, emailVerified: false }),
    } as unknown as DeskService;
    const controller = new DeskController(desk, {} as WhatsAppService);
    const error = await rejection(controller.login({ email: "a@b.co", password: "palm-pass-1" }));
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect(code(error)).toBe("email_unverified");

    const verified = {
      loginUser: async () => ({ workspaceId: "ws", role: "owner", email: "a@b.co", superadmin: false, sessionVersion: 0, membershipId: "mb_1", emailVerified: true }),
    } as unknown as DeskService;
    const session = await new DeskController(verified, {} as WhatsAppService).login({ email: "a@b.co", password: "palm-pass-1" });
    expect(session).toEqual({ workspaceId: "ws", role: "owner", email: "a@b.co", superadmin: false, sessionVersion: 0, membershipId: "mb_1" });
  });
});

describe("POST /workspaces", () => {
  function setup(options: { verified?: boolean; superadmin?: boolean; owned?: number; slugTaken?: boolean; auditFails?: boolean } = {}) {
    process.env.PRODUCT_MODE = "1";
    const db = memory();
    db.users.push(
      user({
        id: "u-1",
        email: "owner@broker.ae",
        emailVerifiedAt: options.verified === false ? null : new Date(),
        superadmin: options.superadmin ?? false,
      }),
    );
    for (let i = 0; i < (options.owned ?? 0); i++) db.memberships.push({ id: `mb-old-${i}`, userId: "u-1", workspaceId: `ws-old-${i}`, role: "owner" });
    const created: Array<{ input: unknown; owner: unknown }> = [];
    const mails: Array<{ workspaceId: string; kind: string }> = [];
    const desk = {
      sendLifecycleMail: (workspaceId: string, kind: string) => {
        mails.push({ workspaceId, kind });
      },
      createWorkspace: async (input: { name: string; slug: string; brandName: string }, owner?: { userId: string }) => {
        if (options.slugTaken) throw new ConflictException("That slug is already taken");
        created.push({ input, owner });
        const row = { id: `ws-${created.length}`, slug: input.slug, name: input.name, brandName: input.brandName };
        if (owner) db.memberships.push({ id: `mb-new-${created.length}`, userId: owner.userId, workspaceId: row.id, role: "owner" });
        return row;
      },
    } as unknown as DeskService;
    const audits: AuditInput[] = [];
    const audit = {
      record: async (input: AuditInput) => {
        if (options.auditFails) throw new Error("db down");
        audits.push(input);
      },
    } as unknown as AuditLog;
    const { service } = authOf(db);
    const controller = new DeskController(desk, {} as WhatsAppService, service, undefined, undefined, undefined, undefined, audit);
    const call = (body: unknown, headers: { email?: string; superadmin?: string } = {}) =>
      controller.createOwnWorkspace(body, headers.email ?? "owner@broker.ae", headers.superadmin, "203.0.113.9");
    return { db, created, audits, mails, call };
  }

  const body = { name: "Palm Homes", slug: "palm", acceptTerms: true, termsVersion: "client-made-this-up" };

  it("creates the workspace with server-stamped terms, makes the creator owner, and moves the session", async () => {
    const { db, created, audits, mails, call } = setup();
    const result = await call({ ...body, locale: "ar" });
    expect(created).toHaveLength(1);
    expect(created[0]?.input).toEqual({ name: "Palm Homes", brandName: "Palm Homes", slug: "palm", locale: "ar" });
    expect(mails).toEqual([{ workspaceId: "ws-1", kind: "welcome" }]);
    expect(created[0]?.owner).toEqual({ userId: "u-1", termsVersion: TERMS_VERSION, dpaVersion: DPA_VERSION, acceptedAt: expect.any(Date) });
    expect(result.workspace).toEqual({ id: "ws-1", slug: "palm", brandName: "Palm Homes" });
    expect(result.session).toEqual({
      workspaceId: "ws-1",
      role: "owner",
      email: "owner@broker.ae",
      superadmin: false,
      sessionVersion: 0,
      membershipId: "mb-new-1",
    });
    expect(db.users[0]).toMatchObject({ lastWorkspaceId: "ws-1", workspaceId: "ws-1", role: "owner" });
    expect(audits).toEqual([
      {
        actorEmail: "owner@broker.ae",
        action: "legal.accept",
        workspaceId: "ws-1",
        targetId: "u-1",
        ip: "203.0.113.9",
        meta: { termsVersion: TERMS_VERSION, dpaVersion: DPA_VERSION },
      },
    ]);
  });

  it("keeps the legacy home workspace when the person creates a second one", async () => {
    const { db, call } = setup();
    await call(body);
    const second = await call({ ...body, slug: "palm-two" });
    expect(second.session.workspaceId).toBe("ws-2");
    expect(db.users[0]).toMatchObject({ workspaceId: "ws-1", lastWorkspaceId: "ws-2" });
  });

  it("refuses an unverified email before creating anything", async () => {
    const { created, call } = setup({ verified: false });
    const error = await rejection(call(body));
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(code(error)).toBe("email_unverified");
    expect(created).toHaveLength(0);
  });

  it("caps trial workspaces per owner", async () => {
    const { created, call } = setup({ owned: ACCOUNT_LIMITS.ownedWorkspaces });
    expect(code(await rejection(call(body)))).toBe("workspace_limit");
    expect(created).toHaveLength(0);
  });

  it("returns slug_taken on a collision", async () => {
    const { call } = setup({ slugTaken: true });
    const error = await rejection(call(body));
    expect(error).toBeInstanceOf(ConflictException);
    expect(code(error)).toBe("slug_taken");
  });

  it("needs the terms box", async () => {
    const { created, call } = setup();
    expect(code(await rejection(call({ name: "Palm" })))).toBe("terms_required");
    expect(created).toHaveLength(0);
  });

  it("keeps a superadmin on the admin app", async () => {
    expect(await rejection(setup().call(body, { superadmin: "1" }))).toBeInstanceOf(ForbiddenException);
    expect(await rejection(setup({ superadmin: true }).call(body))).toBeInstanceOf(ForbiddenException);
  });

  it("still opens the workspace when only the audit write fails", async () => {
    const { call } = setup({ auditFails: true });
    expect((await call(body)).session.workspaceId).toBe("ws-1");
  });

  it("refuses a session whose login is gone", async () => {
    expect(await rejection(setup().call(body, { email: "ghost@broker.ae" }))).toBeInstanceOf(UnauthorizedException);
  });
});

function linkToken(result: { link?: string }): string {
  const token = result.link?.split("/verify/")[1];
  if (!token) throw new Error("no link");
  return token;
}

type UserRow = Record<string, unknown> & { id: string; email: string };

function user(fields: Partial<UserRow> & { id: string; email: string }): UserRow {
  return {
    passwordHash: "x",
    role: "owner",
    superadmin: false,
    sessionVersion: 0,
    workspaceId: null,
    lastWorkspaceId: null,
    emailVerifiedAt: null,
    createdAt: new Date(),
    ...fields,
  };
}

function authOf(db: ReturnType<typeof memory>, emailed = false) {
  const mail: OutboundMail[] = [];
  const service = new AuthService(db as unknown as PrismaService);
  let n = 0;
  service.newToken = () => `verify-token-${++n}-raw`;
  service.origin = () => "https://app.getsabbaq.com";
  service.deliver = async (message) => {
    mail.push(message);
    if (emailed) return { emailed: true };
    return deliverAuthMail(message, {}, () => undefined);
  };
  return { service, mail };
}

function memory() {
  const users: UserRow[] = [];
  const tokens: Array<Record<string, unknown> & { id: string; email: string; tokenHash: string; usedAt: Date | null }> = [];
  const memberships: Array<{ id: string; userId: string; workspaceId: string; role: string }> = [];
  let seq = 0;
  const find = (where: { email?: string; id?: string; googleSub?: string }) =>
    users.find((row) => {
      if (where.googleSub !== undefined) return (row as UserRow & { googleSub?: string | null }).googleSub === where.googleSub;
      return where.email !== undefined ? row.email === where.email : row.id === where.id;
    });
  const shaped = (row: UserRow | undefined, include?: { memberships?: unknown }) => {
    if (!row) return null;
    if (!include?.memberships) return row;
    return {
      ...row,
      memberships: memberships.filter((item) => item.userId === row.id).map(({ id, workspaceId, role }) => ({ id, workspaceId, role })),
    };
  };
  return {
    users,
    tokens,
    memberships,
    user: {
      findUnique: async ({ where, include }: { where: { email?: string; id?: string; googleSub?: string }; include?: { memberships?: unknown } }) =>
        shaped(find(where), include),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (users.some((row) => row.email === data.email)) throw Object.assign(new Error("dup"), { code: "P2002", meta: { target: ["email"] } });
        if (data.googleSub && users.some((row) => row.googleSub === data.googleSub)) {
          throw Object.assign(new Error("dup"), { code: "P2002", meta: { target: ["googleSub"] } });
        }
        const row = user({ id: `user-${++seq}`, email: String(data.email), ...data });
        users.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id?: string; email?: string }; data: Record<string, unknown> }) => {
        const row = find(where);
        if (!row) throw new Error("missing user");
        Object.assign(row, data);
        return row;
      },
    },
    authToken: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `tok-${++seq}`, usedAt: null, createdAt: new Date(), passwordHash: null, ...data } as (typeof tokens)[number];
        tokens.push(row);
        return row;
      },
      findUnique: async ({ where }: { where: { tokenHash: string } }) => tokens.find((row) => row.tokenHash === where.tokenHash) ?? null,
      updateMany: async ({ where, data }: { where: { id?: string; email?: string; kind?: string; usedAt?: null }; data: Record<string, unknown> }) => {
        const rows = tokens.filter((item) => {
          if (where.id !== undefined && item.id !== where.id) return false;
          if (where.email !== undefined && item.email !== where.email) return false;
          if (where.kind !== undefined && item.kind !== where.kind) return false;
          return item.usedAt === null;
        });
        for (const row of rows) Object.assign(row, data);
        return { count: rows.length };
      },
    },
  };
}
