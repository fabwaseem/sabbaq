import { createHmac, timingSafeEqual } from "crypto";
import { compare, hash } from "bcryptjs";
import { ForbiddenException, Injectable, Logger, type OnModuleInit, UnauthorizedException } from "@nestjs/common";
import { resolveSessionSecret } from "@sabbaq/core";
import { loadConfig } from "../common/config";
import { CryptoService } from "../crypto/crypto.service";
import { isUniqueViolation } from "../common/prisma-errors";
import { PrismaService } from "../common/prisma.service";
import { acceptSecondFactor, totpGate, type TotpStore, type TotpUser } from "./admin-totp";
import { createAdminSession, type AdminSessionStore } from "./admin-session";
import { newSessionId } from "../auth/signed-session";

export const ADMIN_ROLES = ["owner", "ops", "support", "finance", "readonly"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ADMIN_COOKIE = "sabbaq_admin";
export const ADMIN_PURPOSE = "sabbaq-admin-v1";
const ADMIN_SESSION_MS = 12 * 60 * 60 * 1000;
const BCRYPT_COST = 10;

/** Same dummy as brokerage login, so a missing admin still spends a compare. */
export const DUMMY_PASSWORD_HASH = "$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi";

export interface AdminUserRow {
  id: string;
  email: string;
  passwordHash: string;
  role: string;
  sessionVersion: number;
  totpSecretEnc?: string | null;
  totpConfirmedAt?: Date | null;
  createdAt?: Date;
  disabledAt: Date | null;
}

export interface AdminUserStore {
  adminUser?: {
    count: () => Promise<number>;
    findUnique: (args: { where: { email: string } }) => Promise<AdminUserRow | null>;
    create: (args: { data: { email: string; passwordHash: string; role: string } }) => Promise<AdminUserRow>;
    update: (args: { where: { id: string }; data: { lastLoginAt: Date } }) => Promise<unknown>;
  };
}

export interface AdminSessionClaims {
  purpose: typeof ADMIN_PURPOSE;
  adminUserId: string;
  email: string;
  role: AdminRole;
  sessionVersion: number;
  sid: string;
  exp: number;
}

export function isAdminRole(value: string): value is AdminRole {
  return (ADMIN_ROLES as readonly string[]).includes(value);
}

export async function bootstrapAdminOwner(input: {
  store: AdminUserStore;
  email: string;
  password: string;
  superadminEmail: string;
  info?: (message: string) => void;
}): Promise<"created" | "skipped"> {
  const email = input.email.trim().toLowerCase();
  const superadminEmail = input.superadminEmail.trim().toLowerCase();
  const users = input.store.adminUser;
  if (!email || !input.password || !superadminEmail || email !== superadminEmail || !users?.count || !users.create) {
    return "skipped";
  }
  const existing = await users.count();
  if (existing > 0) return "skipped";
  const passwordHash = await hash(input.password, BCRYPT_COST);
  try {
    await users.create({ data: { email, passwordHash, role: "owner" } });
  } catch (error) {
    if (isUniqueViolation(error, "email") || isP2002(error)) return "skipped";
    throw error;
  }
  input.info?.(`admin bootstrap owner ${email}`);
  return "created";
}

export async function authenticateAdmin(input: {
  store: AdminUserStore;
  email: string;
  password: string;
  comparePassword?: (password: string, passwordHash: string) => Promise<boolean>;
  now?: Date;
}): Promise<{ ok: true; user: AdminUserRow } | { ok: false; error: "invalid" | "disabled" }> {
  const email = input.email.trim().toLowerCase();
  const users = input.store.adminUser;
  const user = users?.findUnique ? await users.findUnique({ where: { email } }) : null;
  const check = input.comparePassword ?? compare;
  let matches = false;
  try {
    matches = await check(input.password, user?.passwordHash || DUMMY_PASSWORD_HASH);
  } catch {
    matches = false;
  }
  if (!user || !matches || !isAdminRole(user.role)) return { ok: false, error: "invalid" };
  if (user.disabledAt) return { ok: false, error: "disabled" };
  if (users?.update) {
    try {
      await users.update({ where: { id: user.id }, data: { lastLoginAt: input.now ?? new Date() } });
    } catch {
      // A missed timestamp must not block the session.
    }
  }
  return { ok: true, user };
}

export function signAdminSession(
  user: Pick<AdminUserRow, "id" | "email" | "role" | "sessionVersion">,
  secret: string,
  options: { sid: string; exp?: number },
): string {
  if (!isAdminRole(user.role)) throw new Error("invalid admin role");
  const sid = options.sid.trim();
  if (!sid) throw new Error("admin session id is required");
  const claims: AdminSessionClaims = {
    purpose: ADMIN_PURPOSE,
    adminUserId: user.id,
    email: user.email,
    role: user.role,
    sessionVersion: user.sessionVersion,
    sid,
    exp: options.exp ?? Date.now() + ADMIN_SESSION_MS,
  };
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const sig = createHmac("sha256", secret).update(`${ADMIN_PURPOSE}.${body}`).digest("hex");
  return `v1.${body}.${sig}`;
}

export function readAdminSession(token: string | undefined, secret: string, now = Date.now()): AdminSessionClaims | null {
  if (!token?.startsWith("v1.")) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const body = parts[1] ?? "";
  const sig = parts[2] ?? "";
  const expected = createHmac("sha256", secret).update(`${ADMIN_PURPOSE}.${body}`).digest("hex");
  if (!fixedEqual(expected, sig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<AdminSessionClaims>;
    if (parsed.purpose !== ADMIN_PURPOSE) return null;
    if (typeof parsed.exp !== "number" || parsed.exp < now) return null;
    if (typeof parsed.adminUserId !== "string" || typeof parsed.email !== "string") return null;
    if (typeof parsed.role !== "string" || !isAdminRole(parsed.role)) return null;
    if (typeof parsed.sessionVersion !== "number") return null;
    if (typeof parsed.sid !== "string" || !parsed.sid.trim()) return null;
    return {
      purpose: ADMIN_PURPOSE,
      adminUserId: parsed.adminUserId,
      email: parsed.email,
      role: parsed.role,
      sessionVersion: parsed.sessionVersion,
      sid: parsed.sid.trim(),
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function adminCookieOptions(originIsHttps: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: originIsHttps,
    path: "/",
    maxAge: ADMIN_SESSION_MS,
  };
}

export function writeAdminCookie(res: { setHeader(name: string, value: string): void }, token: string, secure: boolean) {
  const options = adminCookieOptions(secure);
  const parts = [`${ADMIN_COOKIE}=${token}`, "HttpOnly", "Path=/", `Max-Age=${Math.floor(options.maxAge / 1000)}`, "SameSite=Lax"];
  if (options.secure) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function clearAdminCookie(res: { setHeader(name: string, value: string): void }, secure: boolean) {
  const parts = [`${ADMIN_COOKIE}=`, "HttpOnly", "Path=/", "Max-Age=0", "SameSite=Lax"];
  if (secure) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

function isP2002(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "P2002";
}

function fixedEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

@Injectable()
export class AdminUsers implements OnModuleInit {
  private readonly log = new Logger(AdminUsers.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
  ) {}

  async onModuleInit(): Promise<void> {
    const config = loadConfig();
    await bootstrapAdminOwner({
      store: this.prisma,
      email: config.adminBootstrapEmail,
      password: config.adminBootstrapPassword,
      superadminEmail: config.superadminEmail,
      info: (message) => this.log.log(message),
    });
  }

  async openSession(email: string, password: string, code?: string, meta?: { ip?: string | null; userAgent?: string | null }): Promise<string> {
    const result = await authenticateAdmin({ store: this.prisma, email, password });
    if (!result.ok) throw new UnauthorizedException({ ok: false, error: result.error });
    const gate = totpGate(result.user);
    if (gate === "totp_required") throw new ForbiddenException({ ok: false, error: "totp_required" });
    if (gate === "code") {
      const accepted = await acceptSecondFactor({
        store: this.prisma as unknown as TotpStore,
        user: result.user as TotpUser,
        code,
        decrypt: (payload) => this.crypto.decrypt(payload),
      });
      if (!accepted) throw new UnauthorizedException({ ok: false, error: "invalid" });
    }
    const secret = resolveSessionSecret(process.env);
    const exp = Date.now() + ADMIN_SESSION_MS;
    const sid = newSessionId();
    await createAdminSession({
      store: this.prisma as unknown as AdminSessionStore,
      sid,
      adminUserId: result.user.id,
      expiresAt: new Date(exp),
      ip: meta?.ip,
      userAgent: meta?.userAgent,
    });
    return signAdminSession(result.user, secret, { sid, exp });
  }
}
