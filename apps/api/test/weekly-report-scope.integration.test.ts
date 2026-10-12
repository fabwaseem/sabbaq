import { randomUUID } from "crypto";
import { emptyState, WEEKLY_REPORT_ACTOR } from "@sabbaq/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import type { OnboardingService } from "../src/modules/onboarding/onboarding";
import { PrismaService } from "../src/modules/common/prisma.service";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";
import { currentWorkspaceScope, withSystemScope } from "../src/modules/workspace/workspace-scope";

const enabled = Boolean(process.env.DATABASE_URL && process.env.SABBAQ_SCOPE_INTEGRATION === "1");
const monday = new Date("2026-10-12T05:00:00.000Z");
const inWeek = new Date("2026-10-07T08:00:00.000Z");

describe.skipIf(!enabled)("weekly report sender against postgres", () => {
  const stamp = randomUUID().slice(0, 8);
  const previous = {
    mode: process.env.PRODUCT_MODE,
    key: process.env.RESEND_API_KEY,
    from: process.env.EMAIL_FROM,
  };
  const originalFetch = globalThis.fetch;
  let prisma: PrismaService;
  let oneId = "";
  let threeId = "";
  let phoneId = "";

  beforeAll(async () => {
    process.env.PRODUCT_MODE = "1";
    process.env.RESEND_API_KEY = "re_integration";
    process.env.EMAIL_FROM = "reports@getsabbaq.com";
    prisma = new PrismaService();
    await prisma.$connect();
    const one = await withSystemScope(
      async () => await prisma.workspace.create({ data: workspaceData(`wk-one-${stamp}`, "ada@getsabbaq.com") }),
    );
    const three = await withSystemScope(
      async () => await prisma.workspace.create({ data: workspaceData(`wk-three-${stamp}`, "bo@getsabbaq.com") }),
    );
    const phone = await withSystemScope(
      async () => await prisma.workspace.create({ data: workspaceData(`wk-phone-${stamp}`, "0500000000") }),
    );
    oneId = one.id;
    threeId = three.id;
    phoneId = phone.id;
    await withSystemScope(async () => {
      await lead(prisma, oneId, stamp, "1", "whatsapp");
      await lead(prisma, oneId, stamp, "s", "simulator");
      await lead(prisma, threeId, stamp, "3", "whatsapp");
      await lead(prisma, threeId, stamp, "4", "whatsapp");
      await lead(prisma, threeId, stamp, "5", "whatsapp");
      await lead(prisma, phoneId, stamp, "p", "whatsapp");
      await lead(prisma, phoneId, stamp, "q", "whatsapp");
    });
  });

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    if (prisma) {
      const ids = [oneId, threeId, phoneId].filter(Boolean);
      await withSystemScope(async () => {
        await prisma.reportSend.deleteMany({ where: { workspaceId: { in: ids } } });
        await prisma.workspace.deleteMany({ where: { id: { in: ids } } });
      });
      await prisma.$disconnect();
    }
    restore("PRODUCT_MODE", previous.mode);
    restore("RESEND_API_KEY", previous.key);
    restore("EMAIL_FROM", previous.from);
  });

  it("sends each workspace inside its own scope and claims the week once", async () => {
    const mailed: Array<{ workspaceId: string; text: string }> = [];
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      const scope = currentWorkspaceScope();
      const payload = JSON.parse(String(init?.body ?? "{}")) as { text?: string };
      mailed.push({
        workspaceId: scope?.kind === "workspace" ? scope.workspaceId : "",
        text: payload.text ?? "",
      });
      return new Response("{}", { status: 200 });
    }) as typeof fetch;

    const desk = new DeskService(prisma, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    const first = await desk.sendDueWeeklyReports(monday);
    expect(first).toEqual({ sent: 2, week: "2026-W41" });
    expect(mailed.map((row) => row.workspaceId).sort()).toEqual([oneId, threeId].sort());
    expect(mailed.map((row) => row.text).sort()).toEqual(
      expect.arrayContaining([expect.stringContaining("Leads: 1"), expect.stringContaining("Leads: 3")]),
    );
    expect(mailed.some((row) => /Leads: [245]/.test(row.text))).toBe(false);

    const claims = await withSystemScope(
      async () =>
        await prisma.reportSend.findMany({
          where: { week: "2026-W41", actorEmail: WEEKLY_REPORT_ACTOR, workspaceId: { in: [oneId, threeId, phoneId] } },
        }),
    );
    expect(claims.map((row) => row.workspaceId).sort()).toEqual([oneId, threeId].sort());

    const second = await desk.sendDueWeeklyReports(monday);
    expect(second).toEqual({ sent: 0, week: "2026-W41" });
    expect(mailed).toHaveLength(2);
  });

  it("keeps the scheduler claim unique per workspace-week", async () => {
    await expect(
      withSystemScope(
        async () =>
          await prisma.reportSend.create({
            data: { workspaceId: oneId, week: "2026-W41", actorEmail: WEEKLY_REPORT_ACTOR, recipient: "ada@getsabbaq.com" },
          }),
      ),
    ).rejects.toMatchObject({ code: "P2002" });

    const manual = await withSystemScope(
      async () =>
        await prisma.reportSend.create({
          data: { workspaceId: oneId, week: "2026-W41", actorEmail: "owner@getsabbaq.com" },
        }),
    );
    expect(manual.actorEmail).toBe("owner@getsabbaq.com");
    const other = await withSystemScope(
      async () =>
        await prisma.reportSend.create({
          data: { workspaceId: oneId, week: "2026-W41", actorEmail: WEEKLY_REPORT_ACTOR, recipient: "other@getsabbaq.com" },
        }),
    );
    expect(other.recipient).toBe("other@getsabbaq.com");
  });

  it("mails the owner once the first full week after go-live has ended", async () => {
    const ownerEmail = `owner-${stamp}@getsabbaq.com`;
    const ready = await withSystemScope(
      async () =>
        await prisma.workspace.create({
          data: {
            ...workspaceData(`wk-ready-${stamp}`, "0500000091"),
            reportRecipients: [],
            liveSince: new Date("2026-10-01T00:00:00.000Z"),
            reportOwnerFallback: true,
          },
        }),
    );
    const partial = await withSystemScope(
      async () =>
        await prisma.workspace.create({
          data: {
            ...workspaceData(`wk-partial-${stamp}`, "0500000092"),
            reportRecipients: [],
            liveSince: new Date("2026-10-07T08:00:00.000Z"),
            reportOwnerFallback: true,
          },
        }),
    );
    const off = await withSystemScope(
      async () =>
        await prisma.workspace.create({
          data: {
            ...workspaceData(`wk-off-${stamp}`, "0500000093"),
            reportRecipients: [],
            liveSince: new Date("2026-10-01T00:00:00.000Z"),
            reportOwnerFallback: false,
          },
        }),
    );
    const user = await withSystemScope(
      async () =>
        await prisma.user.create({
          data: { email: ownerEmail, passwordHash: "x", role: "owner" },
        }),
    );
    const ids = [ready.id, partial.id, off.id];
    await withSystemScope(async () => {
      for (const workspaceId of ids) {
        await prisma.membership.create({ data: { userId: user.id, workspaceId, role: "owner" } });
      }
    });
    const tos: string[] = [];
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { to?: string[] };
      tos.push(body.to?.[0] ?? "");
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    try {
      const desk = new DeskService(prisma, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
      const result = await desk.sendDueWeeklyReports(monday);
      expect(result.sent).toBe(1);
      expect(tos).toEqual([ownerEmail]);
      const claims = await withSystemScope(
        async () =>
          await prisma.reportSend.findMany({
            where: { actorEmail: WEEKLY_REPORT_ACTOR, workspaceId: { in: ids } },
          }),
      );
      expect(claims.map((row) => ({ workspaceId: row.workspaceId, recipient: row.recipient }))).toEqual([
        { workspaceId: ready.id, recipient: ownerEmail },
      ]);
    } finally {
      await withSystemScope(async () => {
        await prisma.reportSend.deleteMany({ where: { workspaceId: { in: ids } } });
        await prisma.membership.deleteMany({ where: { workspaceId: { in: ids } } });
        await prisma.user.delete({ where: { id: user.id } });
        await prisma.workspace.deleteMany({ where: { id: { in: ids } } });
      });
    }
  });

  it("refuses a conversation read that has no workspace scope", async () => {
    await expect(prisma.conversation.findMany({ where: { workspaceId: oneId } })).rejects.toThrow(/Workspace required/);
  });

  it("does not send in demo mode", async () => {
    delete process.env.PRODUCT_MODE;
    const desk = new DeskService(prisma, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    await expect(desk.sendDueWeeklyReports(monday)).resolves.toEqual({ sent: 0, week: "2026-W41" });
    process.env.PRODUCT_MODE = "1";
  });
});

function restore(name: "PRODUCT_MODE" | "RESEND_API_KEY" | "EMAIL_FROM", value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function workspaceData(slug: string, contact: string) {
  return {
    slug,
    name: slug,
    brandName: slug,
    languages: ["en", "ar"],
    timezone: "Asia/Dubai",
    businessHours: {
      sun: null,
      mon: { open: "09:00", close: "18:00" },
      tue: { open: "09:00", close: "18:00" },
      wed: { open: "09:00", close: "18:00" },
      thu: { open: "09:00", close: "18:00" },
      fri: null,
      sat: null,
    },
    slotRules: { slotMinutes: 60, minNoticeMinutes: 60, maxDaysAhead: 1, maxOffered: 1, fixedDemoSlots: false },
    managerName: "Hana",
    managerPhone: "+971500000099",
    areas: [],
    shadowMode: true,
    fixedDemoSlots: false,
    simulatorEnabled: false,
    mailLocale: "en",
    reportRecipients: [{ name: "Ada", contact, weekday: 1, time: "09:00" }],
  };
}

function lead(prisma: PrismaService, workspaceId: string, stamp: string, suffix: string, channel: string) {
  return prisma.conversation.create({
    data: {
      workspaceId,
      leadPhone: `+97155${stamp}${suffix}`,
      channel,
      state: emptyState(),
      status: "new",
      firstInboundAt: inWeek,
    },
  });
}
