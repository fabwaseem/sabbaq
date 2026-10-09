import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { hash } from "bcryptjs";
import { createHash, randomBytes } from "crypto";
import { PrismaService } from "./prisma.service";
import { appOrigin, deliverAuthMail, inviteMail, redactEmail, resetMail, type OutboundMail } from "./mailer";
import { MEMBERSHIP_SELECT, type MembershipRow } from "./membership";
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

  private async takeToken(raw: string, kind: "invite" | "reset" | "impersonate"): Promise<TokenRow | null> {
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
