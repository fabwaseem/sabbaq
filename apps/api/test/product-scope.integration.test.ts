import { randomUUID } from "crypto";
import { BadRequestException } from "@nestjs/common";
import { emptyState } from "@sabbaq/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CryptoService } from "../src/crypto.service";
import { DeskService } from "../src/desk.service";
import { GeminiService } from "../src/gemini";
import { OnboardingService } from "../src/onboarding";
import { PrismaService } from "../src/prisma.service";
import type { WhatsAppService } from "../src/whatsapp";
import { withSystemScope } from "../src/workspace-scope";

const enabled = Boolean(process.env.DATABASE_URL && process.env.SABBAQ_SCOPE_INTEGRATION === "1");

describe.skipIf(!enabled)("product scope against postgres", () => {
  const stamp = randomUUID().slice(0, 8);
  const previous = {
    mode: process.env.PRODUCT_MODE,
    key: process.env.DATA_ENCRYPTION_KEY,
    app: process.env.META_APP_ID,
    es: process.env.META_ES_CONFIG_ID,
    secret: process.env.WHATSAPP_APP_SECRET,
  };
  let prisma: PrismaService;
  let northId = "";
  let southId = "";

  beforeAll(async () => {
    process.env.PRODUCT_MODE = "1";
    process.env.DATA_ENCRYPTION_KEY = "integration-scope-key";
    process.env.META_APP_ID = "app";
    process.env.META_ES_CONFIG_ID = "es";
    process.env.WHATSAPP_APP_SECRET = "secret";
    prisma = new PrismaService();
    await prisma.$connect();
    const north = await withSystemScope(async () => await prisma.workspace.create({ data: workspaceData(`north-${stamp}`) }));
    const south = await withSystemScope(async () => await prisma.workspace.create({ data: workspaceData(`south-${stamp}`) }));
    northId = north.id;
    southId = south.id;
    const state = emptyState();
    state.status = "handed_off";
    await withSystemScope(async () => {
      await prisma.conversation.create({
        data: {
          workspaceId: southId,
          leadPhone: `+97150${stamp.replace(/-/g, "").slice(0, 7)}1`,
          channel: "simulator",
          state,
          status: "handed_off",
          handedOffAt: new Date(Date.now() - 30 * 60_000),
        },
      });
      await prisma.conversation.create({
        data: {
          workspaceId: northId,
          leadPhone: `+97150${stamp.replace(/-/g, "").slice(0, 7)}2`,
          channel: "simulator",
          state: emptyState(),
          status: "new",
        },
      });
    });
  });

  afterAll(async () => {
    if (prisma) {
      await withSystemScope(async () => {
        await prisma.workspace.deleteMany({ where: { id: { in: [northId, southId].filter(Boolean) } } });
      });
      await prisma.$disconnect();
    }
    restore("PRODUCT_MODE", previous.mode);
    restore("DATA_ENCRYPTION_KEY", previous.key);
    restore("META_APP_ID", previous.app);
    restore("META_ES_CONFIG_ID", previous.es);
    restore("WHATSAPP_APP_SECRET", previous.secret);
  });

  it("finds an overdue conversation in another workspace", async () => {
    const desk = new DeskService(
      prisma,
      {} as WhatsAppService,
      new GeminiService(),
      { refreshAllTokens: async () => [] } as unknown as OnboardingService,
    );
    const result = await desk.runSlaCheck();
    expect(result.alerts).toBe(1);
    const south = await withSystemScope(
      async () => await prisma.conversation.findFirst({ where: { workspaceId: southId, handedOffAt: { not: null } } }),
    );
    expect(south?.slaAlertedAt).toBeInstanceOf(Date);
  });

  it("sees WhatsApp connections across workspaces", async () => {
    const crypto = new CryptoService();
    const checked: string[] = [];
    await withSystemScope(async () => {
      await prisma.whatsAppConnection.create({
        data: connectionData(northId, `pn-${stamp}-n`, `waba-${stamp}-n`, crypto.encrypt("north-token")),
      });
      await prisma.whatsAppConnection.create({
        data: connectionData(southId, `pn-${stamp}-s`, `waba-${stamp}-s`, crypto.encrypt("south-token")),
      });
    });
    const onboarding = new OnboardingService(prisma, crypto, {
      debugToken: async (token: string) => {
        checked.push(token);
        return { isValid: true, expiresAt: new Date(Date.now() + 30 * 86400_000), scopes: "whatsapp_business_messaging" };
      },
    } as unknown as WhatsAppService);
    const alerts = await onboarding.refreshAllTokens({ oncePerDay: false });
    expect(alerts).toEqual([]);
    expect(checked.sort()).toEqual(["north-token", "south-token"]);
  });

  it("blocks a number that already belongs to another workspace", async () => {
    const onboarding = new OnboardingService(prisma, new CryptoService(), {} as WhatsAppService);
    await expect(
      onboarding.complete(
        { code: "signup-code", phoneNumberId: `pn-${stamp}-n`, wabaId: `waba-${stamp}-other` },
        southId,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      onboarding.complete(
        { code: "signup-code", phoneNumberId: `pn-${stamp}-n`, wabaId: `waba-${stamp}-other` },
        southId,
      ),
    ).rejects.toThrow("already connected to another workspace");
  });
});

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function workspaceData(slug: string) {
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
  };
}

function connectionData(workspaceId: string, phoneNumberId: string, wabaId: string, accessTokenEnc: string) {
  return { workspaceId, phoneNumberId, wabaId, accessTokenEnc };
}
