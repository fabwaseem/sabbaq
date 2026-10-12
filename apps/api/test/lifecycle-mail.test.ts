import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LifecycleMail, mailDate, trialMailKind } from "../src/modules/mail/lifecycle-mail";
import { goLiveMail, trialEndingMail, welcomeMail, type OutboundMail } from "../src/modules/mail/mailer";
import type { PrismaService } from "../src/modules/common/prisma.service";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-10-20T08:00:00.000Z");

type Ws = {
  id: string;
  brandName: string;
  name: string;
  mailLocale: string;
  timezone: string;
  billingStatus: string | null;
  trialEndsAt: Date | null;
  termsAcceptedAt: Date | null;
  onboardingCompletedAt: Date | null;
};

type Range = { gt?: Date; gte?: Date; lte?: Date };

function inRange(value: Date | null, range: Range): boolean {
  if (!value) return false;
  const at = value.getTime();
  if (range.gt && !(at > range.gt.getTime())) return false;
  if (range.gte && !(at >= range.gte.getTime())) return false;
  if (range.lte && !(at <= range.lte.getTime())) return false;
  return true;
}

function memory(workspaces: Ws[], owners: Record<string, string[]>) {
  const logs: Array<{ id: string; workspaceId: string; kind: string }> = [];
  let next = 1;
  const matches = (row: Ws, where: Record<string, unknown>) => {
    if (where.billingStatus !== undefined && row.billingStatus !== where.billingStatus) return false;
    if (where.trialEndsAt && !inRange(row.trialEndsAt, where.trialEndsAt as Range)) return false;
    if (where.termsAcceptedAt && !inRange(row.termsAcceptedAt, where.termsAcceptedAt as Range)) return false;
    if (where.onboardingCompletedAt && !inRange(row.onboardingCompletedAt, where.onboardingCompletedAt as Range)) return false;
    const none = (where.mailLogs as { none?: { kind: string } } | undefined)?.none;
    if (none && logs.some((log) => log.workspaceId === row.id && log.kind === none.kind)) return false;
    return true;
  };
  const prisma = {
    workspace: {
      findUnique: async ({ where }: { where: { id: string } }) => workspaces.find((row) => row.id === where.id) ?? null,
      findMany: async ({ where }: { where: Record<string, unknown> }) => workspaces.filter((row) => matches(row, where)),
    },
    mailLog: {
      create: async ({ data }: { data: { workspaceId: string; kind: string } }) => {
        if (logs.some((row) => row.workspaceId === data.workspaceId && row.kind === data.kind)) {
          throw Object.assign(new Error("Unique"), { code: "P2002", meta: { target: ["workspaceId", "kind"] } });
        }
        const row = { id: `m${next++}`, ...data };
        logs.push(row);
        return { id: row.id };
      },
      deleteMany: async ({ where }: { where: { id: string } }) => {
        const before = logs.length;
        logs.splice(0, logs.length, ...logs.filter((row) => row.id !== where.id));
        return { count: before - logs.length };
      },
    },
    membership: {
      findMany: async ({ where }: { where: { workspaceId: string } }) =>
        (owners[where.workspaceId] ?? []).map((email) => ({ user: { email } })),
    },
  };
  return { prisma: prisma as unknown as PrismaService, logs };
}

function workspace(patch: Partial<Ws> & { id: string }): Ws {
  return {
    brandName: "Palm Homes",
    name: "Palm Homes",
    mailLocale: "en",
    timezone: "Asia/Dubai",
    billingStatus: null,
    trialEndsAt: null,
    termsAcceptedAt: null,
    onboardingCompletedAt: null,
    ...patch,
  };
}

function outbox(ok = true) {
  const sent: OutboundMail[] = [];
  const deliver = async (message: OutboundMail) => {
    sent.push(message);
    return { emailed: ok };
  };
  return { sent, deliver: deliver as unknown as ConstructorParameters<typeof LifecycleMail>[1] };
}

const env = { ...process.env };
beforeEach(() => {
  process.env.APP_ORIGIN = "https://app.example.test";
  process.env.RESEND_API_KEY = "re_test";
  process.env.EMAIL_FROM = "Sabbaq <hello@example.test>";
});
afterEach(() => {
  process.env = { ...env };
});

describe("trial reminder timing", () => {
  it("picks the 3-day mail inside three days and the 1-day mail inside the last day", () => {
    expect(trialMailKind(new Date(NOW.getTime() + 3 * DAY), NOW)).toBe("trial_3d");
    expect(trialMailKind(new Date(NOW.getTime() + 2.5 * DAY), NOW)).toBe("trial_3d");
    expect(trialMailKind(new Date(NOW.getTime() + DAY), NOW)).toBe("trial_1d");
    expect(trialMailKind(new Date(NOW.getTime() + 3 * DAY + 1), NOW)).toBeNull();
    expect(trialMailKind(new Date(NOW.getTime()), NOW)).toBeNull();
    expect(trialMailKind(null, NOW)).toBeNull();
  });

  it("formats the end date in the workspace timezone with Latin digits", () => {
    const end = new Date("2026-10-22T21:30:00.000Z");
    expect(mailDate(end, "Asia/Dubai", "en")).toBe("23 October 2026");
    expect(mailDate(end, "Asia/Dubai", "ar")).toMatch(/23/);
    expect(mailDate(end, "Not/AZone", "en")).toBe("23 October 2026");
  });
});

describe("lifecycle mail", () => {
  it("sends a trial ending in 3 days exactly one mail, even when the job runs again", async () => {
    const { prisma, logs } = memory(
      [workspace({ id: "ws-1", billingStatus: "trialing", trialEndsAt: new Date(NOW.getTime() + 3 * DAY) })],
      { "ws-1": ["Owner@Palm.ae"] },
    );
    const { sent, deliver } = outbox();
    const mail = new LifecycleMail(prisma, deliver);
    expect(await mail.run(NOW)).toBe(1);
    expect(await mail.run(new Date(NOW.getTime() + 60 * 60 * 1000))).toBe(0);
    expect(await mail.run(NOW)).toBe(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "owner@palm.ae", subject: "Palm Homes: your Sabbaq trial ends in 3 days" });
    expect(sent[0]?.text).toContain("https://app.example.test/billing");
    expect(logs.map((row) => row.kind)).toEqual(["trial_3d"]);
  });

  it("sends the 1-day mail later, once, and skips the 3-day mail for a trial already inside the last day", async () => {
    const { prisma } = memory(
      [
        workspace({ id: "ws-1", billingStatus: "trialing", trialEndsAt: new Date(NOW.getTime() + 3 * DAY) }),
        workspace({ id: "ws-2", billingStatus: "trialing", trialEndsAt: new Date(NOW.getTime() + 12 * 60 * 60 * 1000) }),
      ],
      { "ws-1": ["a@palm.ae"], "ws-2": ["b@palm.ae"] },
    );
    const { sent, deliver } = outbox();
    const mail = new LifecycleMail(prisma, deliver);
    await mail.run(NOW);
    await mail.run(new Date(NOW.getTime() + 2.5 * DAY));
    await mail.run(new Date(NOW.getTime() + 2.6 * DAY));
    expect(sent.map((row) => `${row.to} ${row.subject}`)).toEqual([
      "a@palm.ae Palm Homes: your Sabbaq trial ends in 3 days",
      "b@palm.ae Palm Homes: your Sabbaq trial ends tomorrow",
      "a@palm.ae Palm Homes: your Sabbaq trial ends tomorrow",
    ]);
  });

  it("does not remind a trial that has converted or ended", async () => {
    const ends = new Date(NOW.getTime() + 2 * DAY);
    const { prisma } = memory(
      [
        workspace({ id: "ws-paid", billingStatus: "active", trialEndsAt: ends }),
        workspace({ id: "ws-over", billingStatus: "canceled", trialEndsAt: ends }),
      ],
      { "ws-paid": ["a@palm.ae"], "ws-over": ["b@palm.ae"] },
    );
    const { sent, deliver } = outbox();
    const mail = new LifecycleMail(prisma, deliver);
    expect(await mail.run(NOW)).toBe(0);
    expect(await mail.send("ws-paid", "trial_3d", NOW)).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it("sends the welcome once in the workspace language, and the sweep does not repeat it", async () => {
    const { prisma, logs } = memory([workspace({ id: "ws-1", mailLocale: "ar", termsAcceptedAt: NOW })], { "ws-1": ["owner@palm.ae"] });
    const { sent, deliver } = outbox();
    const mail = new LifecycleMail(prisma, deliver);
    const [first, second] = await Promise.all([mail.send("ws-1", "welcome", NOW), mail.send("ws-1", "welcome", NOW)]);
    expect([first, second].filter(Boolean)).toHaveLength(1);
    expect(await mail.run(NOW)).toBe(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.subject).toMatch(/\p{Script=Arabic}/u);
    expect(sent[0]?.text).toContain("https://app.example.test/onboarding");
    expect(logs).toHaveLength(1);
  });

  it("drops the claim when mail is configured but nothing went out, so the next pass retries", async () => {
    const { prisma, logs } = memory([workspace({ id: "ws-1", onboardingCompletedAt: NOW })], { "ws-1": ["owner@palm.ae"] });
    const failing = outbox(false);
    expect(await new LifecycleMail(prisma, failing.deliver).send("ws-1", "golive", NOW)).toBe(false);
    expect(logs).toHaveLength(0);
    const working = outbox(true);
    const mail = new LifecycleMail(prisma, working.deliver);
    expect(await mail.run(NOW)).toBe(1);
    expect(await mail.run(NOW)).toBe(0);
    expect(working.sent).toHaveLength(1);
    expect(working.sent[0]?.subject).toBe("Palm Homes: shadow mode has started");
  });

  it("keeps the claim when mail is not configured, so dev does not retry forever", async () => {
    delete process.env.RESEND_API_KEY;
    const { prisma, logs } = memory([workspace({ id: "ws-1", termsAcceptedAt: NOW })], { "ws-1": ["owner@palm.ae"] });
    const { deliver } = outbox(false);
    const mail = new LifecycleMail(prisma, deliver);
    expect(await mail.send("ws-1", "welcome", NOW)).toBe(false);
    expect(logs).toHaveLength(1);
  });

  it("does not sweep old welcomes or a go-live that never happened", async () => {
    const { prisma } = memory(
      [
        workspace({ id: "ws-old", termsAcceptedAt: new Date(NOW.getTime() - 5 * DAY) }),
        workspace({ id: "ws-draft", termsAcceptedAt: new Date(NOW.getTime() - 5 * DAY), onboardingCompletedAt: null }),
      ],
      { "ws-old": ["a@palm.ae"], "ws-draft": ["b@palm.ae"] },
    );
    const { sent, deliver } = outbox();
    const mail = new LifecycleMail(prisma, deliver);
    expect(await mail.run(NOW)).toBe(0);
    expect(await mail.send("ws-draft", "golive", NOW)).toBe(false);
    expect(sent).toHaveLength(0);
  });
});

describe("lifecycle templates", () => {
  it("has EN and AR for every mail", () => {
    for (const locale of ["en", "ar"] as const) {
      const all = [
        welcomeMail({ brand: "Palm Homes", link: "https://x.test/onboarding", locale }),
        trialEndingMail({ brand: "Palm Homes", daysLeft: 3, endsOn: "23 October 2026", link: "https://x.test/billing", locale }),
        trialEndingMail({ brand: "Palm Homes", daysLeft: 1, endsOn: "23 October 2026", link: "https://x.test/billing", locale }),
        goLiveMail({ brand: "Palm Homes", link: "https://x.test/", locale }),
      ];
      for (const mail of all) {
        expect(mail.subject).toContain("Palm Homes");
        expect(mail.text).toContain("https://x.test/");
        if (locale === "ar") expect(mail.text).toMatch(/\p{Script=Arabic}/u);
      }
    }
    expect(welcomeMail({ brand: " ", link: "https://x.test", locale: "en" }).subject).toBe("Welcome to Sabbaq, your brokerage");
  });
});
