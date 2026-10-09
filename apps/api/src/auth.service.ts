import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { hash } from "bcryptjs";
import { createHash, randomBytes } from "crypto";
import { PrismaService } from "./prisma.service";
import { MAGIC_TTL_MS, VERIFY_TTL_MS, accountError, emailShapeOk, type AccountLocale, type SignupInput } from "./account";
import { isUniqueViolation } from "./prisma-errors";
import {
  appOrigin,
  deliverAuthMail,
  inviteMail,
  magicMail,
  mayRevealLink,
  redactEmail,
  resetMail,
  verifyMail,
  type OutboundMail,
} from "./mailer";
import type { GoogleIdentity } from "./google-auth";
import { MEMBERSHIP_SELECT, defaultMembership, type MembershipRow } from "./membership";
import type { SessionUser } from "./product-auth";
import { withSystemScope, withWorkspace } from "./workspace-scope";

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const RESET_TTL_MS = 60 * 60 * 1000;
export const IMPERSONATE_CODE_TTL_MS = 2 * 60 * 1000;
export const IMPERSONATE_SESSION_SEC = 15 * 60;

export function hashAuthToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

interface TokenRow {
  id: string;
  email: string;
  userId?: string | null;
  workspaceId: string | null;
  role: string | null;
  kind: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
}

interface UserRow {
  id: string;
  email: string;
  role: string;
  superadmin: boolean;
  sessionVersion?: number;
  workspaceId: string | null;
  lastWorkspaceId?: string | null;
  createdAt?: Date;
  passwordHash?: string;
}

type GoogleUserRow = UserRow & { emailVerifiedAt: Date | null; googleSub: string | null };

@Injectable()
export class AuthService {
  private readonly log = new Logger(AuthService.name);
  now: () => Date = () => new Date();
  origin: () => string = () => appOrigin();
  newToken: () => string = () => randomBytes(32).toString("base64url");
  deliver: (message: OutboundMail) => Promise<{ emailed: boolean }> = (message) =>
    deliverAuthMail(message, process.env, (line) => this.log.log(line));

  constructor(private readonly prisma: PrismaService) {}

  /** System scope on purpose: Membership is read before any workspace is known. */
  async loadUser(email: string): Promise<SessionUser | null> {
    const user = (await withSystemScope(
      async () =>
        await this.prisma.user.findUnique({
          where: { email: email.trim().toLowerCase() },
          include: { memberships: { select: MEMBERSHIP_SELECT, orderBy: { createdAt: "asc" } } },
        }),
    )) as (UserRow & { memberships?: MembershipRow[] }) | null;
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      superadmin: user.superadmin,
      sessionVersion: user.sessionVersion ?? 0,
      workspaceId: user.workspaceId ?? null,
      lastWorkspaceId: user.lastWorkspaceId ?? null,
      ...(Array.isArray(user.memberships) ? { memberships: user.memberships } : {}),
    };
  }

  async listUsers(workspaceId: string) {
    const rows = await this.prisma.user.findMany({ where: { workspaceId }, orderBy: { createdAt: "asc" } });
    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      role: row.role,
      superadmin: row.superadmin,
      createdAt: row.createdAt,
    }));
  }

  async invite(input: { email: string; role: "owner" | "manager"; workspaceId: string }) {
    const email = normalizeEmail(input.email);
    if (!email.includes("@")) throw new BadRequestException("Enter an email address");
    if (input.role !== "owner" && input.role !== "manager") throw new BadRequestException("Choose a role");
    return withWorkspace(input.workspaceId, async () => await this.inviteInWorkspace(email, input.role, input.workspaceId));
  }

  private async inviteInWorkspace(email: string, role: "owner" | "manager", workspaceId: string) {
    const workspace = await this.prisma.workspace.findUnique({ where: { id: workspaceId } });
    if (!workspace) throw new NotFoundException("Workspace not found");
    const existing = await withSystemScope(async () => await this.prisma.user.findUnique({ where: { email } }));
    if (existing) throw new BadRequestException("That email already has a login");
    const token = this.newToken();
    const now = this.now();
    await this.prisma.authToken.create({
      data: {
        email,
        workspaceId: workspace.id,
        role,
        kind: "invite",
        tokenHash: hashAuthToken(token),
        expiresAt: new Date(now.getTime() + INVITE_TTL_MS),
      },
    });
    return this.sendLink({
      to: email,
      link: `${this.origin()}/invite/${token}`,
      mail: inviteMail({ brokerage: workspace.brandName || workspace.name, link: `${this.origin()}/invite/${token}` }),
    });
  }

  async acceptInvite(input: { token: string; password: string }) {
    return withSystemScope(async () => await this.acceptInviteUnscoped(input));
  }

  private async acceptInviteUnscoped(input: { token: string; password: string }) {
    if ((input.password ?? "").length < 8) throw new BadRequestException("Use at least 8 characters");
    const row = await this.takeToken(input.token, "invite");
    if (!row?.workspaceId || (row.role !== "owner" && row.role !== "manager")) {
      throw new BadRequestException("This link is invalid or expired");
    }
    const existing = await this.prisma.user.findUnique({ where: { email: row.email } });
    if (existing) throw new BadRequestException("This link is invalid or expired");
    const marked = await this.markUsed(row.id);
    if (!marked) throw new BadRequestException("This link is invalid or expired");
    // The emailed link proves the address. Legacy columns are written beside the membership.
    await this.prisma.user.create({
      data: {
        email: row.email,
        passwordHash: await hash(input.password, 10),
        role: row.role,
        superadmin: false,
        sessionVersion: 0,
        workspaceId: row.workspaceId,
        emailVerifiedAt: this.now(),
        lastWorkspaceId: row.workspaceId,
        memberships: { create: { workspaceId: row.workspaceId, role: row.role } },
      },
    });
    return { ok: true as const };
  }

  async requestReset(email: string) {
    return withSystemScope(async () => await this.requestResetUnscoped(email));
  }

  private async requestResetUnscoped(email: string) {
    const normalized = normalizeEmail(email);
    if (normalized.includes("@")) {
      const user = await this.prisma.user.findUnique({ where: { email: normalized } });
      if (user) await this.issueReset(user, false);
    }
    return { ok: true as const };
  }

  async resetPassword(input: { token: string; password: string }) {
    return withSystemScope(async () => await this.resetPasswordUnscoped(input));
  }

  private async resetPasswordUnscoped(input: { token: string; password: string }) {
    if ((input.password ?? "").length < 8) throw new BadRequestException("Use at least 8 characters");
    const row = await this.takeToken(input.token, "reset");
    if (!row) throw new BadRequestException("This link is invalid or expired");
    const user = await this.prisma.user.findUnique({ where: { email: row.email } });
    if (!user) throw new BadRequestException("This link is invalid or expired");
    const marked = await this.markUsed(row.id);
    if (!marked) throw new BadRequestException("This link is invalid or expired");
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await hash(input.password, 10),
        sessionVersion: (user.sessionVersion ?? 0) + 1,
      },
    });
    return { ok: true as const };
  }

  async resetLinkForUser(input: { userId: string; workspaceId: string }) {
    const user = await this.prisma.user.findUnique({ where: { id: input.userId } });
    if (!user || user.workspaceId !== input.workspaceId || user.superadmin) throw new NotFoundException("User not found");
    return this.issueReset(user, true);
  }

  async removeUser(input: { userId: string; workspaceId: string; actorEmail: string }) {
    const user = await this.prisma.user.findUnique({ where: { id: input.userId } });
    if (!user || user.workspaceId !== input.workspaceId) throw new NotFoundException("User not found");
    if (user.email === input.actorEmail.trim().toLowerCase()) throw new ForbiddenException("You can't remove yourself");
    if (user.superadmin) throw new ForbiddenException("You can't remove this user");
    await this.prisma.user.update({
      where: { id: user.id },
      data: { sessionVersion: (user.sessionVersion ?? 0) + 1 },
    });
    await this.prisma.user.delete({ where: { id: user.id } });
    return { ok: true as const };
  }

  async revoke(email: string) {
    return withSystemScope(async () => await this.revokeUnscoped(email));
  }

  private async revokeUnscoped(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user) throw new UnauthorizedException("Sign in required");
    await this.prisma.user.update({
      where: { id: user.id },
      data: { sessionVersion: (user.sessionVersion ?? 0) + 1 },
    });
    return { ok: true as const };
  }

  private async issueReset(user: UserRow, reveal: boolean) {
    const token = this.newToken();
    const now = this.now();
    await this.prisma.authToken.create({
      data: {
        email: user.email,
        userId: user.id,
        workspaceId: user.workspaceId,
        role: user.role,
        kind: "reset",
        tokenHash: hashAuthToken(token),
        expiresAt: new Date(now.getTime() + RESET_TTL_MS),
      },
    });
    const link = `${this.origin()}/reset/${token}`;
    const sent = await this.sendLink({ to: user.email, link, mail: resetMail({ link }) });
    if (!reveal) return { ok: true as const };
    return sent;
  }

  private async sendLink(input: { to: string; link: string; mail: { subject: string; text: string } }) {
    let emailed = false;
    try {
      emailed = (await this.deliver({ to: input.to, subject: input.mail.subject, text: input.mail.text })).emailed;
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`Sabbaq email failed for ${redactEmail(input.to)}: ${message}`);
      emailed = false;
    }
    return emailed ? { emailed: true as const } : { emailed: false as const, link: input.link };
  }

  /**
   * Same `{ ok: true }` for a new, unverified, or verified email, so signup is not an account oracle.
   * The hash runs on every path so timing does not tell them apart either.
   */
  async signup(input: SignupInput): Promise<{ ok: true; link?: string }> {
    const passwordHash = await hash(input.password, 10);
    return withSystemScope(async () => await this.signupUnscoped(input, passwordHash));
  }

  private async signupUnscoped(input: SignupInput, passwordHash: string): Promise<{ ok: true; link?: string }> {
    const existing = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (existing && (existing.superadmin || existing.emailVerifiedAt !== null)) return { ok: true };
    let userId = existing?.id;
    if (!userId) {
      try {
        const created = await this.prisma.user.create({
          data: {
            email: input.email,
            passwordHash,
            role: "owner",
            superadmin: false,
            sessionVersion: 0,
            workspaceId: null,
            emailVerifiedAt: null,
          },
        });
        userId = created.id;
      } catch (error) {
        if (isUniqueViolation(error, "email")) return { ok: true };
        throw error;
      }
    }
    return this.issueVerify({ email: input.email, userId, locale: input.locale, passwordHash });
  }

  /** Always `{ ok: true }`. Only an unverified login gets a new link, and it keeps the stored password. */
  async resendVerify(input: { email: string; locale: AccountLocale }): Promise<{ ok: true; link?: string }> {
    return withSystemScope(async () => {
      const email = normalizeEmail(input.email);
      if (!emailShapeOk(email)) return { ok: true as const };
      const user = await this.prisma.user.findUnique({ where: { email } });
      if (!user || user.superadmin || user.emailVerifiedAt !== null) return { ok: true as const };
      return await this.issueVerify({ email, userId: user.id, locale: input.locale, passwordHash: null });
    });
  }

  /**
   * Marks the address verified and returns the claims for a session.
   * Each signup link carries its own password, so the inbox owner's own link sets their password.
   * A link for an address that is already verified signs in but never changes the password.
   */
  async verifyEmail(token: string) {
    return withSystemScope(async () => await this.verifyEmailUnscoped(token));
  }

  private async verifyEmailUnscoped(token: string) {
    const row = (await this.takeToken(token, "verify")) as (TokenRow & { passwordHash?: string | null }) | null;
    if (!row) throw accountError("invalid_token", "This link is invalid or expired");
    const user = await this.prisma.user.findUnique({ where: { email: row.email } });
    if (!user || user.superadmin) throw accountError("invalid_token", "This link is invalid or expired");
    const marked = await this.markUsed(row.id);
    if (!marked) throw accountError("invalid_token", "This link is invalid or expired");
    if (user.emailVerifiedAt === null) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          emailVerifiedAt: this.now(),
          ...(row.passwordHash ? { passwordHash: row.passwordHash } : {}),
          sessionVersion: (user.sessionVersion ?? 0) + 1,
        },
      });
    }
    return this.sessionFor(user.email);
  }

  /**
   * Always `{ ok: true }`. A verified login gets a 15-minute sign-in link; an unverified one gets
   * a verify link instead. Superadmins sign in with a password only.
   */
  async requestMagic(input: { email: string; locale: AccountLocale }): Promise<{ ok: true; link?: string }> {
    return withSystemScope(async () => {
      const email = normalizeEmail(input.email);
      if (!emailShapeOk(email)) return { ok: true as const };
      const user = await this.prisma.user.findUnique({ where: { email } });
      if (!user || user.superadmin) return { ok: true as const };
      if (user.emailVerifiedAt === null) {
        return await this.issueVerify({ email, userId: user.id, locale: input.locale, passwordHash: null });
      }
      const token = this.newToken();
      await this.prisma.authToken.create({
        data: {
          email,
          userId: user.id,
          kind: "magic",
          tokenHash: hashAuthToken(token),
          locale: input.locale,
          expiresAt: new Date(this.now().getTime() + MAGIC_TTL_MS),
        },
      });
      const link = `${this.origin()}/magic/${token}`;
      const sent = await this.sendLink({ to: email, link, mail: magicMail({ link, locale: input.locale }) });
      return sent.emailed || !mayRevealLink() ? { ok: true as const } : { ok: true as const, link };
    });
  }

  /** Single use. Signs in without touching the password or other sessions. */
  async acceptMagic(token: string) {
    return withSystemScope(async () => {
      const row = await this.takeToken(token, "magic");
      if (!row) throw accountError("invalid_token", "This link is invalid or expired");
      const user = await this.prisma.user.findUnique({ where: { email: row.email } });
      if (!user || user.superadmin || user.emailVerifiedAt === null || (row.userId && row.userId !== user.id)) {
        throw accountError("invalid_token", "This link is invalid or expired");
      }
      const marked = await this.markUsed(row.id);
      if (!marked) throw accountError("invalid_token", "This link is invalid or expired");
      return await this.sessionFor(user.email);
    });
  }

  /**
   * Google sign-in. A linked subject signs in; a verified local login gets linked; an
   * unverified local login is refused so a Google account cannot claim a squatted row;
   * a new address gets a verified login with a password nobody knows.
   */
  async googleSignIn(identity: GoogleIdentity) {
    if (!identity.emailVerified) throw accountError("google_unverified", "Google has not verified this email address");
    const email = normalizeEmail(identity.email);
    if (!emailShapeOk(email)) throw accountError("google_failed", "Google sign-in failed. Try again.");
    const unusable = await hash(randomBytes(32).toString("base64url"), 10);
    return withSystemScope(async () => {
      const linked = (await this.prisma.user.findUnique({ where: { googleSub: identity.sub } })) as GoogleUserRow | null;
      if (linked) {
        if (linked.superadmin) throw accountError("google_failed", "Use your password for this account");
        if (linked.emailVerifiedAt === null) throw accountError("email_unverified", "Confirm your email first");
        return await this.sessionFor(linked.email);
      }
      const existing = (await this.prisma.user.findUnique({ where: { email } })) as GoogleUserRow | null;
      if (existing) {
        if (existing.superadmin) throw accountError("google_failed", "Use your password for this account");
        if (existing.emailVerifiedAt === null) {
          throw accountError("email_unverified", "Finish the link we emailed you, then sign in with Google");
        }
        if (existing.googleSub && existing.googleSub !== identity.sub) {
          throw accountError("google_failed", "This login is linked to a different Google account");
        }
        if (!existing.googleSub) {
          try {
            await this.prisma.user.update({ where: { id: existing.id }, data: { googleSub: identity.sub } });
          } catch (error) {
            if (isUniqueViolation(error, "googleSub")) throw accountError("google_failed", "Google sign-in failed. Try again.");
            throw error;
          }
        }
        return await this.sessionFor(existing.email);
      }
      try {
        await this.prisma.user.create({
          data: {
            email,
            passwordHash: unusable,
            role: "owner",
            superadmin: false,
            sessionVersion: 0,
            workspaceId: null,
            emailVerifiedAt: this.now(),
            googleSub: identity.sub,
          },
        });
      } catch (error) {
        if (isUniqueViolation(error, "email") || isUniqueViolation(error, "googleSub")) {
          throw accountError("google_failed", "Google sign-in failed. Try again.");
        }
        throw error;
      }
      return await this.sessionFor(email);
    });
  }

  /** For `POST /workspaces`. Null when the session's email no longer has a login. */
  async accountFor(email: string) {
    return withSystemScope(async () => {
      const user = (await this.prisma.user.findUnique({
        where: { email: normalizeEmail(email) },
        include: { memberships: { select: MEMBERSHIP_SELECT } },
      })) as (UserRow & { emailVerifiedAt?: Date | null; memberships?: MembershipRow[] }) | null;
      if (!user) return null;
      return {
        id: user.id,
        email: user.email,
        superadmin: user.superadmin,
        emailVerified: user.emailVerifiedAt !== null,
        ownedWorkspaces: (user.memberships ?? []).filter((row) => row.role === "owner").length,
      };
    });
  }

  /** Makes a workspace the one the next session opens, and returns claims for that session. */
  async openWorkspace(input: { userId: string; workspaceId: string }) {
    return withSystemScope(async () => {
      const user = (await this.prisma.user.findUnique({
        where: { id: input.userId },
        include: { memberships: { select: MEMBERSHIP_SELECT } },
      })) as (UserRow & { memberships?: MembershipRow[] }) | null;
      const member = user?.memberships?.find((row) => row.workspaceId === input.workspaceId);
      if (!user || !member) throw new NotFoundException("Workspace not found");
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          lastWorkspaceId: member.workspaceId,
          // Legacy columns stay filled for readers that have not moved to Membership yet.
          ...(user.workspaceId ? {} : { workspaceId: member.workspaceId, role: member.role }),
        },
      });
      return await this.sessionFor(user.email);
    });
  }

  /** Claims the dashboard signs into `awwal_session`. Runs under the caller's system scope. */
  private async sessionFor(email: string) {
    const user = (await this.prisma.user.findUnique({
      where: { email },
      include: { memberships: { select: MEMBERSHIP_SELECT, orderBy: { createdAt: "asc" } } },
    })) as (UserRow & { lastWorkspaceId?: string | null; memberships?: MembershipRow[] }) | null;
    if (!user) throw accountError("invalid_token", "This link is invalid or expired");
    const member = defaultMembership(user);
    return {
      workspaceId: member?.workspaceId ?? "",
      role: member?.role ?? user.role,
      email: user.email,
      superadmin: false as const,
      sessionVersion: user.sessionVersion ?? 0,
      membershipId: member?.id ?? null,
    };
  }

  private async issueVerify(input: { email: string; userId: string; locale: AccountLocale; passwordHash: string | null }) {
    const token = this.newToken();
    await this.prisma.authToken.create({
      data: {
        email: input.email,
        userId: input.userId,
        kind: "verify",
        tokenHash: hashAuthToken(token),
        locale: input.locale,
        passwordHash: input.passwordHash,
        expiresAt: new Date(this.now().getTime() + VERIFY_TTL_MS),
      },
    });
    const link = `${this.origin()}/verify/${token}`;
    const sent = await this.sendLink({ to: input.email, link, mail: verifyMail({ link, locale: input.locale }) });
    return sent.emailed || !mayRevealLink() ? { ok: true as const } : { ok: true as const, link };
  }

  /** One-time code for the admin app's "Open". Only a stored superadmin may mint one. */
  async mintImpersonation(input: { actorEmail: string; workspaceId: string }) {
    return withSystemScope(async () => await this.mintImpersonationUnscoped(input));
  }

  private async mintImpersonationUnscoped(input: { actorEmail: string; workspaceId: string }) {
    const email = normalizeEmail(input.actorEmail);
    const actor = await this.prisma.user.findUnique({ where: { email } });
    if (!actor?.superadmin) throw new ForbiddenException("Your Access email is not a Sabbaq superadmin");
    const workspace = await this.prisma.workspace.findUnique({ where: { id: input.workspaceId.trim() } });
    if (!workspace) throw new NotFoundException("Workspace not found");
    const code = this.newToken();
    const expiresAt = new Date(this.now().getTime() + IMPERSONATE_CODE_TTL_MS);
    await this.prisma.authToken.create({
      data: {
        email,
        userId: actor.id,
        workspaceId: workspace.id,
        role: actor.role,
        kind: "impersonate",
        tokenHash: hashAuthToken(code),
        expiresAt,
      },
    });
    return {
      code,
      expiresAt,
      workspace: { id: workspace.id, slug: workspace.slug, brandName: workspace.brandName || workspace.name },
    };
  }

  /** Single use. The caller turns the claims into a short client session. */
  async redeemImpersonation(code: string) {
    return withSystemScope(async () => await this.redeemImpersonationUnscoped(code));
  }

  private async redeemImpersonationUnscoped(code: string) {
    const row = await this.takeToken(code, "impersonate");
    if (!row?.workspaceId) throw new BadRequestException("This link is invalid or expired");
    const marked = await this.markUsed(row.id);
    if (!marked) throw new BadRequestException("This link is invalid or expired");
    const user = await this.prisma.user.findUnique({ where: { email: row.email } });
    if (!user?.superadmin) throw new BadRequestException("This link is invalid or expired");
    const workspace = await this.prisma.workspace.findUnique({ where: { id: row.workspaceId } });
    if (!workspace) throw new BadRequestException("This link is invalid or expired");
    return {
      workspaceId: workspace.id,
      role: user.role,
      email: user.email,
      superadmin: true as const,
      sessionVersion: user.sessionVersion ?? 0,
      impersonating: true as const,
      maxAgeSec: IMPERSONATE_SESSION_SEC,
    };
  }

  private async takeToken(raw: string, kind: "invite" | "reset" | "impersonate" | "verify" | "magic"): Promise<TokenRow | null> {
    const token = raw.trim();
    if (!token) return null;
    const row = (await this.prisma.authToken.findUnique({ where: { tokenHash: hashAuthToken(token) } })) as TokenRow | null;
    if (!row || row.kind !== kind || row.usedAt) return null;
    if (row.expiresAt.getTime() <= this.now().getTime()) return null;
    return row;
  }

  /** Conditional update, so two concurrent redemptions of one token cannot both succeed. */
  private async markUsed(id: string): Promise<boolean> {
    const result = await this.prisma.authToken.updateMany({ where: { id, usedAt: null }, data: { usedAt: this.now() } });
    return result.count === 1;
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
