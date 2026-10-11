import { Logger } from "@nestjs/common";
import { appOrigin, deliverAuthMail, goLiveMail, mailConfigured, mailLocale, trialEndingMail, welcomeMail, type MailLocale } from "./mailer";
import { isUniqueViolation } from "../common/prisma-errors";
import type { PrismaService } from "../common/prisma.service";
import { withSystemScope, withWorkspace } from "../workspace/workspace-scope";

export type LifecycleKind = "welcome" | "trial_3d" | "trial_1d" | "golive";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The sweep retries a welcome or go-live note this long after the event, then lets it go. */
const WELCOME_WINDOW_MS = 2 * DAY_MS;
const GOLIVE_WINDOW_MS = 7 * DAY_MS;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type MailWorkspace = {
  id: string;
  brandName: string;
  name: string;
  mailLocale: string | null;
  timezone: string | null;
  billingStatus: string | null;
  trialEndsAt: Date | null;
  onboardingCompletedAt: Date | null;
};

const WORKSPACE_SELECT = {
  id: true,
  brandName: true,
  name: true,
  mailLocale: true,
  timezone: true,
  billingStatus: true,
  trialEndsAt: true,
  onboardingCompletedAt: true,
} as const;

/** Which trial reminder is due. A trial that starts inside the last day gets only the 1-day mail. */
export function trialMailKind(trialEndsAt: Date | null, now: Date): "trial_3d" | "trial_1d" | null {
  if (!trialEndsAt) return null;
  const left = trialEndsAt.getTime() - now.getTime();
  if (left <= 0) return null;
  if (left <= DAY_MS) return "trial_1d";
  if (left <= 3 * DAY_MS) return "trial_3d";
  return null;
}

/** "14 October 2026" in the workspace timezone, with Latin digits in both languages. */
export function mailDate(value: Date, timeZone: string | null, locale: MailLocale): string {
  const options: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric", timeZone: timeZone || "Asia/Dubai" };
  try {
    return new Intl.DateTimeFormat(locale === "ar" ? "ar-AE-u-nu-latn" : "en-GB", options).format(value);
  } catch {
    return new Intl.DateTimeFormat(locale === "ar" ? "ar-AE-u-nu-latn" : "en-GB", { ...options, timeZone: "Asia/Dubai" }).format(value);
  }
}

/**
 * Welcome, trial ending (3 days, 1 day), and the go-live note. Each is claimed by inserting a
 * MailLog row unique on workspace and kind, so a retried job or a double click sends once. When
 * mail is configured and nothing went out, the claim is dropped and the next sweep retries.
 */
export class LifecycleMail {
  private readonly log = new Logger(LifecycleMail.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly deliver: typeof deliverAuthMail = deliverAuthMail,
  ) {}

  private available(): boolean {
    const client = this.prisma as unknown as Record<string, { findMany?: unknown; create?: unknown } | undefined>;
    return typeof client.mailLog?.create === "function" && typeof client.workspace?.findMany === "function";
  }

  /** Sends `kind` to the owners once. Returns true when at least one owner got it. */
  async send(workspaceId: string, kind: LifecycleKind, now = new Date()): Promise<boolean> {
    if (!this.available()) return false;
    const workspace = (await withSystemScope(
      async () => await this.prisma.workspace.findUnique({ where: { id: workspaceId }, select: WORKSPACE_SELECT }),
    )) as MailWorkspace | null;
    if (!workspace || !this.stillDue(workspace, kind, now)) return false;
    const claimed = await withWorkspace(workspaceId, async () => {
      try {
        return await this.prisma.mailLog.create({ data: { workspaceId, kind }, select: { id: true } });
      } catch (error) {
        if (isUniqueViolation(error, "kind") || isUniqueViolation(error, "workspaceId")) return null;
        throw error;
      }
    });
    if (!claimed) return false;
    let delivered = 0;
    let recipients: string[] = [];
    try {
      recipients = await this.ownerEmails(workspaceId);
      const mail = this.compose(workspace, kind);
      for (const to of recipients) {
        if ((await this.deliver({ to, ...mail }, process.env, (line) => this.log.warn(line))).emailed) delivered++;
      }
    } catch (error) {
      this.log.warn(`Lifecycle mail ${kind} failed for workspace ${workspaceId}: ${error instanceof Error ? error.message.slice(0, 200) : "error"}`);
    }
    if (delivered === 0 && mailConfigured() && recipients.length > 0) {
      await withWorkspace(workspaceId, async () => await this.prisma.mailLog.deleteMany({ where: { id: claimed.id } }));
    }
    return delivered > 0;
  }

  /** The sweep: trial reminders that fell due, plus welcome and go-live notes a failed send left behind. */
  async run(now = new Date()): Promise<number> {
    if (!this.available()) return 0;
    const due = await withSystemScope(async () => {
      const trials = (await this.prisma.workspace.findMany({
        where: { billingStatus: "trialing", trialEndsAt: { gt: now, lte: new Date(now.getTime() + 3 * DAY_MS) } },
        select: { id: true, trialEndsAt: true },
      })) as Array<{ id: string; trialEndsAt: Date | null }>;
      const welcomes = (await this.prisma.workspace.findMany({
        where: { termsAcceptedAt: { gte: new Date(now.getTime() - WELCOME_WINDOW_MS) }, mailLogs: { none: { kind: "welcome" } } },
        select: { id: true },
      })) as Array<{ id: string }>;
      const goLives = (await this.prisma.workspace.findMany({
        where: { onboardingCompletedAt: { gte: new Date(now.getTime() - GOLIVE_WINDOW_MS) }, mailLogs: { none: { kind: "golive" } } },
        select: { id: true },
      })) as Array<{ id: string }>;
      return [
        ...trials.flatMap((row) => {
          const kind = trialMailKind(row.trialEndsAt, now);
          return kind ? [{ id: row.id, kind }] : [];
        }),
        ...welcomes.map((row) => ({ id: row.id, kind: "welcome" as const })),
        ...goLives.map((row) => ({ id: row.id, kind: "golive" as const })),
      ];
    });
    let sent = 0;
    for (const item of due) {
      try {
        if (await this.send(item.id, item.kind, now)) sent++;
      } catch (error) {
        this.log.warn(`Lifecycle mail ${item.kind} failed for workspace ${item.id}: ${error instanceof Error ? error.message.slice(0, 200) : "error"}`);
      }
    }
    return sent;
  }

  /** Re-checked at send time, so a trial that converted meanwhile gets no "ends tomorrow" mail. */
  private stillDue(workspace: MailWorkspace, kind: LifecycleKind, now: Date): boolean {
    if (kind === "trial_3d" || kind === "trial_1d") {
      return workspace.billingStatus === "trialing" && trialMailKind(workspace.trialEndsAt, now) === kind;
    }
    if (kind === "golive") return workspace.onboardingCompletedAt != null;
    return true;
  }

  private compose(workspace: MailWorkspace, kind: LifecycleKind): { subject: string; text: string } {
    const locale = mailLocale(workspace.mailLocale);
    const brand = workspace.brandName || workspace.name;
    const origin = appOrigin();
    if (kind === "welcome") return welcomeMail({ brand, link: `${origin}/onboarding`, locale });
    if (kind === "golive") return goLiveMail({ brand, link: `${origin}/`, locale });
    return trialEndingMail({
      brand,
      daysLeft: kind === "trial_1d" ? 1 : 3,
      endsOn: mailDate(workspace.trialEndsAt ?? new Date(), workspace.timezone, locale),
      link: `${origin}/billing`,
      locale,
    });
  }

  private async ownerEmails(workspaceId: string): Promise<string[]> {
    const memberships = (this.prisma as unknown as { membership?: { findMany?: unknown } }).membership;
    if (typeof memberships?.findMany !== "function") return [];
    const rows = (await withSystemScope(
      async () =>
        await this.prisma.membership.findMany({
          where: { workspaceId, role: "owner" },
          select: { user: { select: { email: true } } },
        }),
    )) as Array<{ user: { email: string } | null }>;
    const emails = rows.map((row) => (row.user?.email ?? "").trim().toLowerCase()).filter((email) => EMAIL.test(email));
    return [...new Set(emails)];
  }
}
