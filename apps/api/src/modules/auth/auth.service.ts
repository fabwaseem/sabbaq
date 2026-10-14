import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { signupOpen, signupUnavailable } from "./signup-availability";
import { readSettingMap } from "../admin/platform-defaults";
import { hash } from "bcryptjs";
import { createHash, randomBytes } from "crypto";
import { secretsEqual } from "../admin/admin-demo";
import { PrismaService } from "../common/prisma.service";
import { MAGIC_TTL_MS, USER_TERMS_VERSION, VERIFY_TTL_MS, accountError, emailShapeOk, type AccountLocale, type SignupInput } from "../workspace/account";
import { isUniqueViolation } from "../common/prisma-errors";
import {
  addedMail,
  appOrigin,
  deliverAuthMail,
  inviteMail,
  magicMail,
  mayRevealLink,
  redactEmail,
  resetMail,
  verifyMail,
  type OutboundMail,
} from "../mail/mailer";
import type { GoogleIdentity } from "./google-auth";
import { MEMBERSHIP_SELECT, defaultMembership, type MembershipRow } from "../workspace/membership";
import type { SessionUser } from "./product-auth";
import { readDeskSession } from "./signed-session";
import { withSystemScope, withWorkspace } from "../workspace/workspace-scope";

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
  disabledAt?: Date | null;
}

type GoogleUserRow = UserRow & { emailVerifiedAt: Date | null; googleSub: string | null };

/** Owners come from signup or the admin console; the People page invites managers and agents. */
export type InviteRole = "owner" | "manager" | "agent";
const INVITE_ROLES: ReadonlySet<string> = new Set<InviteRole>(["owner", "manager", "agent"]);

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
          include: { memberships: { select: { ...MEMBERSHIP_SELECT, workspace: { select: { deletedAt: true } } }, orderBy: { createdAt: "asc" } } },
        }),
    )) as (UserRow & { memberships?: Array<MembershipRow & { workspace?: { deletedAt: Date | null } }> }) | null;
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      superadmin: user.superadmin,
      sessionVersion: user.sessionVersion ?? 0,
      workspaceId: user.workspaceId ?? null,
      lastWorkspaceId: user.lastWorkspaceId ?? null,
      disabledAt: user.disabledAt ?? null,
      ...(Array.isArray(user.memberships)
        ? {
            memberships: user.memberships.map((row) => ({
              id: row.id,
              workspaceId: row.workspaceId,
              role: row.role,
              deleted: Boolean(row.workspace?.deletedAt),
            })),
          }
        : {}),
    };
  }

  /** Everyone with a Membership here, plus pre-membership logins whose home is this workspace. */
  async listUsers(workspaceId: string) {
    return withSystemScope(async () => {
      const members = (await this.prisma.membership.findMany({
        where: { workspaceId },
        include: { user: { select: { id: true, email: true, superadmin: true, createdAt: true } } },
        orderBy: { createdAt: "asc" },
      })) as Array<{ role: string; user: { id: string; email: string; superadmin: boolean; createdAt: Date } | null }>;
      const seen = new Set<string>();
      const out: Array<{ id: string; email: string; role: string; superadmin: boolean; createdAt: Date }> = [];
      for (const row of members) {
        if (!row.user || seen.has(row.user.id)) continue;
        seen.add(row.user.id);
        out.push({ id: row.user.id, email: row.user.email, role: row.role, superadmin: row.user.superadmin, createdAt: row.user.createdAt });
      }
      const legacy = await this.prisma.user.findMany({ where: { workspaceId, memberships: { none: {} } }, orderBy: { createdAt: "asc" } });
      for (const row of legacy) {
        if (seen.has(row.id) || row.workspaceId !== workspaceId) continue;
        seen.add(row.id);
        out.push({ id: row.id, email: row.email, role: row.role, superadmin: row.superadmin, createdAt: row.createdAt });
      }
      return out;
    });
  }

  async invite(input: { email: string; role: InviteRole; workspaceId: string }) {
    const email = normalizeEmail(input.email);
    if (!emailShapeOk(email)) throw new BadRequestException("Enter an email address");
    if (!INVITE_ROLES.has(input.role)) throw new BadRequestException("Choose a role");
    return withWorkspace(input.workspaceId, async () => await this.inviteInWorkspace(email, input.role, input.workspaceId));
  }

  private async inviteInWorkspace(email: string, role: InviteRole, workspaceId: string) {
    const workspace = await this.prisma.workspace.findUnique({ where: { id: workspaceId } });
    if (!workspace) throw new NotFoundException("Workspace not found");
    const existing = await withSystemScope(async () => await this.prisma.user.findUnique({ where: { email } }));
    if (existing) return await this.addExisting(existing as GoogleUserRow, role, workspace);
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

  /**
   * A verified login joins this workspace straight away and gets a heads-up mail.
   * An unverified row may be a squatter's signup, so it is refused rather than attached.
   */
  private async addExisting(user: GoogleUserRow, role: InviteRole, workspace: { id: string; name: string; brandName: string | null }) {
    return withSystemScope(async () => {
      if (user.superadmin) throw accountError("invite_unavailable", "That email can't be added to a workspace");
      if (user.emailVerifiedAt === null) {
        throw accountError("invite_unverified", "That person hasn't confirmed their email yet. Ask them to finish signing up first.");
      }
      if (await this.memberIn(user, workspace.id)) throw accountError("already_member", "That person is already in this workspace");
      try {
        await this.prisma.membership.create({ data: { userId: user.id, workspaceId: workspace.id, role } });
      } catch (error) {
        if (isUniqueViolation(error, "userId") || isUniqueViolation(error, "workspaceId")) {
          throw accountError("already_member", "That person is already in this workspace");
        }
        throw error;
      }
      if (!user.workspaceId) {
        await this.prisma.user.update({
          where: { id: user.id },
          data: { workspaceId: workspace.id, role, ...(user.lastWorkspaceId ? {} : { lastWorkspaceId: workspace.id }) },
        });
      }
      const link = `${this.origin()}/login`;
      const sent = await this.sendLink({ to: user.email, link, mail: addedMail({ brokerage: workspace.brandName || workspace.name, link }) });
      return { added: true as const, emailed: sent.emailed };
    });
  }

  /** The caller's membership in a workspace, or the legacy home column for a login that has no rows yet. */
  private async memberIn(
    user: { id: string; workspaceId: string | null; role: string },
    workspaceId: string,
  ): Promise<{ id: string | null; role: string } | null> {
    const row = (await this.prisma.membership.findUnique({
      where: { userId_workspaceId: { userId: user.id, workspaceId } },
    })) as { id: string; role: string } | null;
    if (row) return { id: row.id, role: row.role };
    const any = await this.prisma.membership.findMany({ where: { userId: user.id }, select: { id: true } });
    if (any.length === 0 && user.workspaceId === workspaceId) return { id: null, role: user.role };
    return null;
  }

  async acceptInvite(input: { token: string; password: string }) {
    return withSystemScope(async () => await this.acceptInviteUnscoped(input));
  }

  private async acceptInviteUnscoped(input: { token: string; password: string }) {
    if ((input.password ?? "").length < 8) throw new BadRequestException("Use at least 8 characters");
    const row = await this.takeToken(input.token, "invite");
    if (!row?.workspaceId || !row.role || !INVITE_ROLES.has(row.role as InviteRole)) {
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
    return await this.sessionFor(row.email);
  }

  async requestReset(email: string) {
    return withSystemScope(async () => await this.requestResetUnscoped(email));
  }

  /** Admin reset. The link stays inside mail delivery and never comes back to the caller. */
  async adminReset(userId: string) {
    return withSystemScope(async () => {
      const user = (await this.prisma.user.findUnique({ where: { id: userId } })) as UserRow | null;
      if (!user) throw new NotFoundException("User not found");
      const sent = (await this.issueReset(user, false)) as { emailed: boolean; link?: string };
      return { emailed: sent.emailed };
    });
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

  /**
   * The owner sees the link only for someone who belongs to this workspace alone. A person who is
   * also in another workspace gets it by email, so one owner cannot take over a login another
   * workspace depends on.
   */
  async resetLinkForUser(input: { userId: string; workspaceId: string }) {
    return withSystemScope(async () => {
      const user = await this.prisma.user.findUnique({ where: { id: input.userId } });
      if (!user || user.superadmin || !(await this.memberIn(user, input.workspaceId))) throw new NotFoundException("User not found");
      const rows = (await this.prisma.membership.findMany({ where: { userId: user.id }, select: { workspaceId: true } })) as Array<{
        workspaceId: string;
      }>;
      const shared = rows.some((row) => row.workspaceId !== input.workspaceId);
      const sent = (await this.issueReset(user, true)) as { emailed: boolean; link?: string };
      return shared ? { emailed: sent.emailed } : sent;
    });
  }

  /**
   * Removes the membership. The login itself goes only with its last membership.
   * A superadmin is never removed and a workspace keeps at least one owner.
   */
  async removeUser(input: { userId: string; workspaceId: string; actorEmail: string }) {
    return withSystemScope(async () => {
      const user = (await this.prisma.user.findUnique({ where: { id: input.userId } })) as UserRow | null;
      const member = user ? await this.memberIn(user, input.workspaceId) : null;
      if (!user || !member) throw new NotFoundException("User not found");
      if (user.email === input.actorEmail.trim().toLowerCase()) throw new ForbiddenException("You can't remove yourself");
      if (user.superadmin) throw new ForbiddenException("You can't remove this user");
      if (member.id && member.role === "owner") {
        const owners = await this.prisma.membership.count({ where: { workspaceId: input.workspaceId, role: "owner" } });
        if (owners <= 1) throw new ForbiddenException("A workspace needs at least one owner");
      }
      const rows = (await this.prisma.membership.findMany({
        where: { userId: user.id },
        select: { id: true, workspaceId: true, role: true },
        orderBy: { createdAt: "asc" },
      })) as MembershipRow[];
      const rest = rows.filter((row) => row.workspaceId !== input.workspaceId);
      const bumped = (user.sessionVersion ?? 0) + 1;
      if (rest.length === 0) {
        await this.prisma.user.update({ where: { id: user.id }, data: { sessionVersion: bumped } });
        await this.prisma.user.delete({ where: { id: user.id } });
        return { ok: true as const, deleted: true };
      }
      if (member.id) await this.prisma.membership.delete({ where: { id: member.id } });
      const next = rest[0] as MembershipRow;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          sessionVersion: bumped,
          ...(user.workspaceId === input.workspaceId ? { workspaceId: next.workspaceId, role: next.role } : {}),
          ...(user.lastWorkspaceId === input.workspaceId ? { lastWorkspaceId: next.workspaceId } : {}),
        },
      });
      return { ok: true as const, deleted: false };
    });
  }

  /** Workspaces the switcher lists for this login. */
  async workspacesFor(email: string) {
    return withSystemScope(async () => {
      const user = (await this.prisma.user.findUnique({
        where: { email: normalizeEmail(email) },
        include: {
          memberships: {
            select: { ...MEMBERSHIP_SELECT, workspace: { select: { id: true, name: true, brandName: true, slug: true } } },
            orderBy: { createdAt: "asc" },
          },
        },
      })) as (UserRow & { memberships?: Array<MembershipRow & { workspace?: { name: string; brandName: string | null; slug: string } | null }> }) | null;
      if (!user) throw new UnauthorizedException("Sign in required");
      return (user.memberships ?? []).map((row) => ({
        id: row.workspaceId,
        name: row.workspace?.brandName?.trim() || row.workspace?.name || row.workspaceId,
        slug: row.workspace?.slug ?? null,
        role: row.role,
      }));
    });
  }

  /** `POST /v1/session/workspace`. 403 unless the login is a member of the target. */
  async switchWorkspace(input: { email: string; workspaceId: string }) {
    return withSystemScope(async () => {
      const user = (await this.prisma.user.findUnique({
        where: { email: normalizeEmail(input.email) },
        include: { memberships: { select: MEMBERSHIP_SELECT } },
      })) as (UserRow & { memberships?: MembershipRow[] }) | null;
      if (!user) throw new UnauthorizedException("Sign in required");
      if (user.superadmin) throw new ForbiddenException("Superadmins open workspaces from the admin app");
      const member = user.memberships?.find((row) => row.workspaceId === input.workspaceId);
      if (!member) throw new ForbiddenException("You are not a member of that workspace");
      return await this.enterWorkspace(user, member);
    });
  }

  async revoke(email: string) {
    return withSystemScope(async () => await this.revokeUnscoped(email));
  }

  /** Records this cookie's sid. A different sid for the same user keeps working. */
  async logoutSession(token: string | undefined, secret: string) {
    return withSystemScope(async () => await this.logoutSessionUnscoped(token, secret));
  }

  async sessionRevoked(sid: string): Promise<boolean> {
    const row = await this.prisma.revokedSession.findUnique({ where: { sid }, select: { sid: true } });
    return row != null;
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

  private async logoutSessionUnscoped(token: string | undefined, secret: string) {
    const claims = readDeskSession(token, secret, this.now().getTime());
    if (!claims) throw new UnauthorizedException("Sign in required");
    const user = await this.prisma.user.findUnique({ where: { email: claims.email.trim().toLowerCase() } });
    if (!user) throw new UnauthorizedException("Sign in required");
    if (!secretsEqual(String(claims.sessionVersion ?? 0), String(user.sessionVersion ?? 0))) {
      throw new UnauthorizedException("Sign in required");
    }
    if (!claims.sid) return { ok: true as const };
    const existing = await this.prisma.revokedSession.findUnique({ where: { sid: claims.sid }, select: { sid: true } });
    if (existing) return { ok: true as const };
    try {
      await this.prisma.revokedSession.create({
        data: { sid: claims.sid, userId: user.id, expiresAt: new Date(claims.exp) },
      });
    } catch (error) {
      if (isUniqueConflict(error)) return { ok: true as const };
      throw error;
    }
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
            termsAcceptedAt: this.now(),
            termsVersion: USER_TERMS_VERSION,
          },
        });
        userId = created.id;
      } catch (error) {
        if (isUniqueViolation(error, "email")) return { ok: true };
        throw error;
      }
    } else {
      // A second signup for an unverified address replaces the pending password. The new link is the only one that can apply it.
      await this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash, termsAcceptedAt: this.now(), termsVersion: USER_TERMS_VERSION },
      });
    }
    return this.issueVerify({ email: input.email, userId, locale: input.locale, passwordHash });
  }

  /** Always `{ ok: true }`. Only an unverified login gets a new link. That link does not carry a password. */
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
   * A signup link carries the password from that signup. A resend or magic link does not, so
   * verification through one of those replaces the stored hash with one nobody knows.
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
      const passwordHash = row.passwordHash || (await hash(randomBytes(32).toString("base64url"), 10));
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          emailVerifiedAt: this.now(),
          passwordHash,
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
  async googleSignIn(identity: GoogleIdentity, options?: { termsAccepted?: boolean; invite?: string }) {
    if (!identity.emailVerified) throw accountError("google_unverified", "Google has not verified this email address");
    const email = normalizeEmail(identity.email);
    if (!emailShapeOk(email)) throw accountError("google_failed", "Google sign-in failed. Try again.");
    const unusable = await hash(randomBytes(32).toString("base64url"), 10);
    return withSystemScope(async () => {
      if (options?.invite) return await this.acceptGoogleInvite(identity, email, options.invite, unusable);
      const linked = (await this.prisma.user.findUnique({ where: { googleSub: identity.sub } })) as GoogleUserRow | null;
      if (linked) {
        if (linked.superadmin) throw accountError("google_password", "Use your password for this account");
        if (linked.emailVerifiedAt === null) throw accountError("email_unverified", "Confirm your email first");
        return await this.sessionFor(linked.email);
      }
      const existing = (await this.prisma.user.findUnique({ where: { email } })) as GoogleUserRow | null;
      if (existing) {
        if (existing.superadmin) throw accountError("google_password", "Use your password for this account");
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
      const saved = await readSettingMap(this.prisma);
      if (!signupOpen(process.env, { open: saved["signup.open"] })) throw signupUnavailable();
      if (options?.termsAccepted !== true) {
        throw accountError("terms_required", "Accept the Terms and Privacy Policy to continue");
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
            termsAcceptedAt: this.now(),
            termsVersion: USER_TERMS_VERSION,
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

  /**
   * Spends an invite only when the Google email matches it.
   * A mismatch leaves the link usable and does not create an owner.
   */
  private async acceptGoogleInvite(identity: GoogleIdentity, email: string, token: string, passwordHash: string) {
    const row = await this.takeToken(token, "invite");
    if (!row?.workspaceId || !row.role || !INVITE_ROLES.has(row.role as InviteRole)) {
      throw accountError("invalid_token", "This link is invalid or expired");
    }
    if (normalizeEmail(row.email) !== email) throw accountError("invalid_token", "This link is invalid or expired");
    const bySub = (await this.prisma.user.findUnique({ where: { googleSub: identity.sub } })) as GoogleUserRow | null;
    const byEmail = (await this.prisma.user.findUnique({ where: { email } })) as GoogleUserRow | null;
    if (bySub && byEmail && bySub.id !== byEmail.id) throw accountError("google_failed", "Google sign-in failed. Try again.");
    const user = byEmail ?? bySub;
    if (user && normalizeEmail(user.email) !== email) throw accountError("invalid_token", "This link is invalid or expired");
    if (user?.superadmin) throw accountError("google_password", "Use your password for this account");
    const marked = await this.markUsed(row.id);
    if (!marked) throw accountError("invalid_token", "This link is invalid or expired");
    if (user) {
      if (!(await this.memberIn(user, row.workspaceId))) {
        await this.prisma.membership.create({ data: { userId: user.id, workspaceId: row.workspaceId, role: row.role } });
      }
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          ...(user.googleSub ? {} : { googleSub: identity.sub }),
          ...(user.emailVerifiedAt ? {} : { emailVerifiedAt: this.now() }),
          ...(user.workspaceId ? {} : { workspaceId: row.workspaceId, role: row.role, lastWorkspaceId: row.workspaceId }),
        },
      });
      return await this.sessionFor(user.email);
    }
    await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        role: row.role,
        superadmin: false,
        sessionVersion: 0,
        workspaceId: row.workspaceId,
        emailVerifiedAt: this.now(),
        lastWorkspaceId: row.workspaceId,
        googleSub: identity.sub,
        memberships: { create: { workspaceId: row.workspaceId, role: row.role } },
      },
    });
    return await this.sessionFor(email);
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
      return await this.enterWorkspace(user, member);
    });
  }

  private async enterWorkspace(user: UserRow, member: MembershipRow) {
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        lastWorkspaceId: member.workspaceId,
        // Legacy columns stay filled for readers that have not moved to Membership yet.
        ...(user.workspaceId ? {} : { workspaceId: member.workspaceId, role: member.role }),
      },
    });
    return await this.sessionFor(user.email);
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
    await this.prisma.authToken.updateMany({
      where: { email: input.email, kind: "verify", usedAt: null },
      data: { usedAt: this.now() },
    });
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
      viewOnly: true as const,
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

function isUniqueConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "P2002";
}
