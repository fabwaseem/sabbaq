import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { hash } from "bcryptjs";
import { createHash, randomBytes } from "crypto";
import { secretsEqual } from "./admin-demo";
import { PrismaService } from "./prisma.service";
import { appOrigin, deliverAuthMail, inviteMail, redactEmail, resetMail, type OutboundMail } from "./mailer";
import { readDeskSession } from "./signed-session";
import { withSystemScope, withWorkspace } from "./workspace-scope";

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const RESET_TTL_MS = 60 * 60 * 1000;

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

  async loadUser(email: string) {
    const user = await withSystemScope(async () => await this.prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } }));
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      superadmin: user.superadmin,
      sessionVersion: user.sessionVersion ?? 0,
      workspaceId: user.workspaceId ?? null,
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
    await this.prisma.user.create({
      data: {
        email: row.email,
        passwordHash: await hash(input.password, 10),
        role: row.role,
        superadmin: false,
        sessionVersion: 0,
        workspaceId: row.workspaceId,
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

  private async takeToken(raw: string, kind: "invite" | "reset"): Promise<TokenRow | null> {
    const token = raw.trim();
    if (!token) return null;
    const row = (await this.prisma.authToken.findUnique({ where: { tokenHash: hashAuthToken(token) } })) as TokenRow | null;
    if (!row || row.kind !== kind || row.usedAt) return null;
    if (row.expiresAt.getTime() <= this.now().getTime()) return null;
    return row;
  }

  private async markUsed(id: string): Promise<boolean> {
    const row = (await this.prisma.authToken.findUnique({ where: { id } })) as TokenRow | null;
    if (!row || row.usedAt) return false;
    await this.prisma.authToken.update({ where: { id }, data: { usedAt: this.now() } });
    return true;
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isUniqueConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "P2002";
}
