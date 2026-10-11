import { afterEach, describe, expect, it, vi } from "vitest";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import { tokenRevokedMail } from "../src/modules/mail/mailer";
import { OnboardingService } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import type { ResolvedWorkspace } from "../src/modules/workspace/tenancy";
import { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const envKeys = ["RESEND_API_KEY", "EMAIL_FROM", "APP_ORIGIN"] as const;
const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));

afterEach(() => {
  vi.restoreAllMocks();
  for (const key of envKeys) {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }
});

describe("Meta access revoked mail", () => {
  it("words the mail in English and Arabic with a settings WhatsApp link", () => {
    const link = "https://app.example.com/settings#whatsapp";
    const en = tokenRevokedMail({ brand: "Palm", link, locale: "en" });
    expect(en.subject.toLowerCase()).toContain("revoked");
    expect(en.text).toContain(link);
    expect(en.text).toContain("Settings");
    const ar = tokenRevokedMail({ brand: "Palm", link, locale: "ar" });
    expect(ar.text).toContain(link);
    expect(ar.text).toMatch(/واتساب/);
    expect(ar.subject).not.toBe(en.subject);
  });

  it("emails each owner once per incident until the token is valid again", async () => {
    process.env.RESEND_API_KEY = "re_test";
    process.env.EMAIL_FROM = "desk@example.com";
    process.env.APP_ORIGIN = "https://app.example.com";
    const sent: Array<{ to: string[]; subject: string; text: string }> = [];
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    const db = connectionDb({ mailLocale: "ar" });
    const onboarding = new OnboardingService(db as unknown as PrismaService, { decrypt: () => "tok" } as never, new WhatsAppService());
    const desk = new DeskService(db as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), onboarding);
    vi.spyOn(desk, "getSettings").mockResolvedValue(settings());

    await onboarding.markTokenInvalid("ws-1", "pn-1");
    await desk.notifyTokenInvalid("ws-1", "pn-1");
    await desk.notifyTokenInvalid("ws-1", "pn-1");
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual(["owner@example.com"]);
    expect(sent[0].text).toContain("https://app.example.com/settings#whatsapp");
    expect(sent[0].text).toMatch(/واتساب/);

    db.rows[0].tokenInvalid = false;
    db.rows[0].tokenInvalidEmailedAt = null;
    await desk.notifyTokenInvalid("ws-1", "pn-1");
    expect(sent).toHaveLength(1);

    db.rows[0].tokenInvalid = true;
    await desk.notifyTokenInvalid("ws-1", "pn-1");
    expect(sent).toHaveLength(2);
  });

  it("still alerts on WhatsApp when the daily check finds an invalid token, and emails once", async () => {
    process.env.RESEND_API_KEY = "re_test";
    process.env.EMAIL_FROM = "desk@example.com";
    process.env.APP_ORIGIN = "https://app.example.com";
    const sent: string[] = [];
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)).text as string);
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    const db = connectionDb({ mailLocale: "en" });
    const onboarding = {
      refreshAllTokens: vi.fn(async () => [
        { workspaceId: "ws-1", health: "invalid" as const, managerPhone: "+971500000099", brandName: "Desk" },
      ]),
      claimTokenReminders: vi.fn(async () => []),
      claimTokenInvalidEmail: vi.fn(async () => ({ id: "c1", at: new Date("2026-10-10T00:00:00Z") })),
      releaseTokenInvalidEmail: vi.fn(async () => undefined),
      releaseTokenHealthClaim: vi.fn(async () => undefined),
    };
    const desk = new DeskService(db as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), onboarding as unknown as OnboardingService);
    vi.spyOn(desk, "getSettings").mockResolvedValue(settings());
    const deliver = vi.spyOn(desk as unknown as { deliver: (input: unknown) => Promise<{ sent: boolean }> }, "deliver").mockResolvedValue({ sent: true });
    vi.spyOn(desk as unknown as { managerThread: () => Promise<string> }, "managerThread").mockResolvedValue("conv-1");

    const result = await desk.runTokenHealth();
    expect(result).toMatchObject({ checked: true, alerts: 1 });
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(onboarding.claimTokenInvalidEmail).toHaveBeenCalledWith("ws-1");
    expect(sent[0]).toContain("https://app.example.com/settings#whatsapp");
  });

  it("does not email when the daily check is only an expiry warning", async () => {
    const onboarding = {
      refreshAllTokens: vi.fn(async () => [
        { workspaceId: "ws-1", health: "expiring" as const, managerPhone: "+971500000099", brandName: "Desk" },
      ]),
      claimTokenReminders: vi.fn(async () => []),
      claimTokenInvalidEmail: vi.fn(async () => ({ id: "c1", at: new Date() })),
      releaseTokenHealthClaim: vi.fn(async () => undefined),
    };
    const desk = new DeskService({} as PrismaService, {} as WhatsAppService, new GeminiService(), onboarding as unknown as OnboardingService);
    vi.spyOn(desk, "getSettings").mockResolvedValue(settings());
    vi.spyOn(desk as unknown as { deliver: () => Promise<{ sent: boolean }> }, "deliver").mockResolvedValue({ sent: true });
    vi.spyOn(desk as unknown as { managerThread: () => Promise<string> }, "managerThread").mockResolvedValue("conv-1");
    await desk.runTokenHealth();
    expect(onboarding.claimTokenInvalidEmail).not.toHaveBeenCalled();
  });
});

function settings(): ResolvedWorkspace {
  return {
    id: "ws-1",
    slug: "palm",
    legacy: false,
    name: "Palm",
    brokerageName: "Palm Homes",
    managerName: "Sara",
    managerPhone: "+971500000099",
  } as ResolvedWorkspace;
}

function connectionDb(options: { mailLocale: "en" | "ar" }) {
  const rows = [
    {
      id: "c1",
      workspaceId: "ws-1",
      phoneNumberId: "pn-1",
      wabaId: "waba",
      accessTokenEnc: "enc",
      connectedAt: new Date("2026-10-01T00:00:00Z"),
      tokenInvalid: false,
      tokenIsValid: true,
      tokenCheckedAt: null as Date | null,
      tokenInvalidEmailedAt: null as Date | null,
      isPrimary: true,
      label: null,
      displayNumber: "+971500000001",
    },
  ];
  const matches = (row: (typeof rows)[number], where: Record<string, unknown>) =>
    Object.entries(where).every(([key, value]) => {
      if (key === "OR") return (value as Record<string, unknown>[]).some((clause) => matches(row, clause));
      return row[key as keyof typeof row] === value;
    });
  return {
    rows,
    whatsAppConnection: {
      findMany: async () => rows.map((row) => ({ ...row })),
      findUnique: async ({ where }: { where: { id: string } }) => rows.find((row) => row.id === where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = rows.find((item) => item.id === where.id);
        if (!row) throw new Error("missing");
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const hit = rows.filter((row) => matches(row, where));
        for (const row of hit) Object.assign(row, data);
        return { count: hit.length };
      },
    },
    workspace: {
      findUnique: async () => ({ id: "ws-1", mailLocale: options.mailLocale, brandName: "Palm Homes", managerPhone: "+971500000099", plan: "trial" }),
    },
    membership: {
      findMany: async () => [{ user: { email: "Owner@Example.com" } }],
    },
  };
}
