import { randomUUID } from "crypto";
import { HttpException } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AuthService } from "../src/modules/auth/auth.service";
import { BillingService } from "../src/modules/billing/billing";
import { CryptoService } from "../src/modules/crypto/crypto.service";
import { DeskController } from "../src/modules/desk/desk.controller";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import { LifecycleMail } from "../src/modules/mail/lifecycle-mail";
import { OnboardingService } from "../src/modules/onboarding/onboarding";
import { PrismaService } from "../src/modules/common/prisma.service";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";
import { withSystemScope, withWorkspace } from "../src/modules/workspace/workspace-scope";

const enabled = Boolean(process.env.DATABASE_URL && process.env.SABBAQ_SCOPE_INTEGRATION === "1");
const DAY = 24 * 60 * 60 * 1000;
/** Dubai afternoon on 15 Jun 2026: founding places are still open. */
const FOUNDING_OPEN = new Date("2026-06-15T08:00:00.000Z");
/** Midnight 1 Jan 2027 in Dubai: the self-serve founding window has closed. */
const FOUNDING_CLOSED = new Date("2026-12-31T20:00:00.000Z");

const ENV_KEYS = [
  "PRODUCT_MODE",
  "NODE_ENV",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "DATA_ENCRYPTION_KEY",
  "ENCRYPTION_KEY_V2",
  "ENCRYPTION_SALT_V2",
  "META_APP_ID",
  "META_ES_CONFIG_ID",
  "WHATSAPP_APP_SECRET",
  "PUBLIC_WEBHOOK_BASE_URL",
] as const;

/**
 * The "ready to go" regression: signup → verify → workspace → profile → one agent → one listing
 * CSV → WhatsApp (Meta mocked) → trial → shadow. Paddle is never called; Meta never leaves the stub.
 */
describe.skipIf(!enabled)("self-serve path against postgres", () => {
  const stamp = randomUUID().replace(/-/g, "").slice(0, 10);
  const email = `owner-${stamp}@palm-homes.test`;
  const slug = `palm-${stamp}`;
  const digits = stamp.replace(/\D/g, "").padEnd(6, "7").slice(0, 6);
  const phone = (tail: string) => `+97150${digits.slice(0, 5)}${tail}`;
  const phoneNumberId = `1${digits}${stamp.length}01`;
  const wabaId = `2${digits}${stamp.length}02`;
  const previous = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  const graph: string[] = [];
  const extraIds: string[] = [];
  let prisma: PrismaService;
  let workspaceId = "";

  async function foundingIds(): Promise<string[]> {
    const rows = await withSystemScope(() => prisma.workspace.findMany({ where: { founding: true }, select: { id: true } }));
    return rows.map((row) => row.id);
  }

  async function setFounding(ids: string[], founding: boolean) {
    if (ids.length === 0) return;
    await withSystemScope(() => prisma.workspace.updateMany({ where: { id: { in: ids } }, data: { founding } }));
  }

  /** Other rows in the shared database must not consume the 10 founding places. */
  async function withFoundingPaused<T>(run: () => Promise<T>): Promise<T> {
    const parked = await foundingIds();
    await setFounding(parked, false);
    try {
      return await run();
    } finally {
      await setFounding(parked, true);
    }
  }

  function trialDesk() {
    const whatsapp = {} as unknown as WhatsAppService;
    const desk = new DeskService(prisma, whatsapp, new GeminiService(), new OnboardingService(prisma, new CryptoService(), whatsapp));
    return { desk, billing: new BillingService(prisma) };
  }

  beforeAll(async () => {
    process.env.PRODUCT_MODE = "1";
    process.env.NODE_ENV = "test";
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    delete process.env.PUBLIC_WEBHOOK_BASE_URL;
    process.env.DATA_ENCRYPTION_KEY = "self-serve-path-key";
    process.env.ENCRYPTION_KEY_V2 = Buffer.alloc(32, 3).toString("base64");
    process.env.ENCRYPTION_SALT_V2 = Buffer.alloc(16, 5).toString("base64");
    process.env.META_APP_ID = "meta-app";
    process.env.META_ES_CONFIG_ID = "meta-es";
    process.env.WHATSAPP_APP_SECRET = "meta-secret";
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.startsWith("https://graph.facebook.com/")) return await realFetch(input, init);
      graph.push(new URL(url).pathname.replace(/^\/v[\d.]+/, ""));
      if (url.includes("/oauth/access_token")) return Response.json({ access_token: "meta-business-token" });
      return Response.json({ success: true });
    });
    prisma = new PrismaService();
    await prisma.$connect();
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    if (prisma) {
      await withSystemScope(async () => {
        if (workspaceId) await prisma.workspace.deleteMany({ where: { id: workspaceId } });
        if (extraIds.length > 0) await prisma.workspace.deleteMany({ where: { id: { in: extraIds } } });
        await prisma.authToken.deleteMany({ where: { email } });
        await prisma.user.deleteMany({ where: { email } });
      });
      await prisma.$disconnect();
    }
    for (const key of ENV_KEYS) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });

  it("goes from signup to a shadow trial with one agent and one CSV listing", async () => {
    const whatsapp = {
      verifyNumber: async () => ({ number: "+971 4 555 0100", verifiedName: "Palm Homes" }),
      subscribeAppToWaba: async () => undefined,
      overrideCallback: async () => undefined,
      debugToken: async () => ({ isValid: true, expiresAt: new Date(Date.now() + 60 * DAY), scopes: "whatsapp_business_messaging" }),
      healthOf: () => ({ circuitOpen: false, throttled: false }),
    } as unknown as WhatsAppService;
    const onboarding = new OnboardingService(prisma, new CryptoService(), whatsapp);
    const desk = new DeskService(prisma, whatsapp, new GeminiService(), onboarding);
    const auth = new AuthService(prisma);
    const controller = new DeskController(desk, whatsapp, auth);

    // Signup and verify. Mail is unset outside production, so the link comes back for the script.
    const signup = await auth.signup({ email, password: "palm-homes-pass", locale: "ar" });
    expect(signup.link).toMatch(/\/verify\/[\w-]+$/);
    const verified = await auth.verifyEmail(signup.link!.split("/verify/")[1]!);
    expect(verified).toMatchObject({ email, workspaceId: "" });

    // Workspace: the creator becomes owner and the session moves into it.
    const created = await controller.createOwnWorkspace({ name: "Palm Homes", slug, acceptTerms: true, locale: "ar" }, email);
    workspaceId = created.workspace.id;
    expect(created.session).toMatchObject({ workspaceId, role: "owner", email });
    const inWorkspace = <T>(run: () => Promise<T>) => withWorkspace(workspaceId, run);

    // A fresh workspace: nothing in the inbox, no listings, no plan.
    expect(await inWorkspace(() => desk.listConversations(workspaceId))).toEqual([]);
    expect(await inWorkspace(() => desk.listListings(workspaceId))).toEqual([]);
    expect(await inWorkspace(() => desk.billingState(workspaceId))).toMatchObject({ status: null, plan: null, usage: 0 });
    const fresh = await inWorkspace(() => desk.onboardingState(workspaceId));
    expect(fresh).toMatchObject({ currentStep: "profile", completed: [], finished: false });

    // Profile.
    await inWorkspace(() =>
      desk.updateSettings(
        {
          areas: [{ name: "JVC", nameAr: "قرية جميرا الدائرية" }],
          licenceNumber: "12345",
          managerName: "Hana",
          managerPhone: phone("01"),
          approverName: "Omar",
          approverPhone: phone("02"),
        },
        workspaceId,
      ),
    );
    expect((await inWorkspace(() => desk.completeOnboardingStep(workspaceId, "profile"))).completed).toEqual(["profile"]);

    // One agent, who is also the fallback.
    await inWorkspace(() =>
      desk.createAgent({ name: "Sara Haddad", phone: phone("03"), languages: ["en", "ar"], areas: ["JVC"], isFallback: true }, workspaceId),
    );
    expect((await inWorkspace(() => desk.completeOnboardingStep(workspaceId, "team"))).completed).toEqual(["profile", "team"]);

    // One listing from CSV: a dry run first, then apply.
    const csv = [
      "ref,title,community,building,purpose,bedrooms,bathrooms,sizeSqft,priceAed,furnishing,description,active,permitNumber,permitExpiresOn",
      `JVC-${stamp},2BR apartment,JVC,Palm Tower,sale,2,2,1180,1150000,Furnished,Mid-floor with pool view.,true,7112345678,2030-12-31`,
    ].join("\n");
    const dry = await inWorkspace(() => desk.importListings(csv, { workspaceId, mode: "dry-run" }));
    expect(dry).toMatchObject({ valid: true, errors: [], missingPermits: 0, toCreate: [`JVC-${stamp}`], toDeactivate: [] });
    await inWorkspace(() => desk.importListings(csv, { workspaceId, mode: "apply" }));
    const listings = await inWorkspace(() => desk.listListings(workspaceId));
    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({ ref: `JVC-${stamp}`, priceAed: 1150000, active: true });
    await inWorkspace(() => desk.completeOnboardingStep(workspaceId, "listings"));

    // No documents yet: the owner confirms hand-off for anything listings cannot answer.
    await inWorkspace(() => desk.skipOnboardingStep(workspaceId, "knowledge", { confirm: true }));

    // WhatsApp through Embedded Signup, with Meta stubbed.
    const connected = await inWorkspace(() => onboarding.complete({ code: "es-code", phoneNumberId, wabaId }, workspaceId));
    expect(connected).toMatchObject({ connected: true, phoneNumberId, tokenStatus: "ok", displayNumber: "+971 4 555 0100" });
    expect(graph).toEqual(["/oauth/access_token", `/${phoneNumberId}/register`]);
    const stored = await withSystemScope(() => prisma.whatsAppConnection.findUnique({ where: { phoneNumberId } }));
    expect(stored?.accessTokenEnc).toBeTruthy();
    expect(stored?.accessTokenEnc).not.toContain("meta-business-token");
    await inWorkspace(() => desk.completeOnboardingStep(workspaceId, "whatsapp"));

    // A card subscription in its 7-day trial. Paddle is not called here; the webhook is what writes this row.
    const trialEndsAt = new Date(FOUNDING_OPEN.getTime() + 7 * DAY);
    await withFoundingPaused(() =>
      withSystemScope(() =>
        prisma.workspace.update({
          where: { id: workspaceId },
          data: {
            plan: "growth",
            billingStatus: "trialing",
            trialEndsAt,
            paidUntil: trialEndsAt,
            shadowMode: true,
            paddleSubscriptionId: "sub_card_trial",
            founding: false,
          },
        }),
      ),
    );
    const billingStep = await inWorkspace(() => desk.completeOnboardingStep(workspaceId, "billing"));
    expect(billingStep.completed).toEqual(expect.arrayContaining(["profile", "team", "listings", "whatsapp", "billing"]));
    expect(billingStep.skipped).toEqual(["knowledge"]);

    // Shadow is ready; live waits only on a paid plan.
    const report = await inWorkspace(() => desk.goLiveState(workspaceId));
    expect(report.shadow.ready).toBe(true);
    expect(report.live.rows.filter((row) => !row.ok).map((row) => row.check)).toEqual(["billing"]);
    const done = await inWorkspace(() => desk.completeOnboardingStep(workspaceId, "golive"));
    expect(done).toMatchObject({ finished: true });
    expect(done.completedAt).not.toBeNull();
    const settings = await inWorkspace(() => desk.getSettings(workspaceId));
    expect(settings.shadowMode).toBe(true);

    // Lifecycle mail: the welcome and go-live notes are claimed once. The 3-day reminder is sent for this
    // workspace only: a sweep at the June clock would also match every later signup's welcome.
    await vi.waitFor(async () => {
      const kinds = await withSystemScope(() => prisma.mailLog.findMany({ where: { workspaceId }, select: { kind: true } }));
      expect(kinds.map((row) => row.kind).sort()).toEqual(["golive", "welcome"]);
    });
    const sent: string[] = [];
    const mail = new LifecycleMail(prisma, async (message) => {
      sent.push(message.subject);
      return { emailed: true };
    });
    const threeDaysOut = new Date(FOUNDING_OPEN.getTime() + 4 * DAY + 60_000);
    expect(await mail.send(workspaceId, "trial_3d", threeDaysOut)).toBe(true);
    expect(await mail.send(workspaceId, "trial_3d", threeDaysOut)).toBe(false);
    expect(sent.filter((subject) => subject.includes("3"))).toHaveLength(1);
    const workspace = await withSystemScope(() => prisma.workspace.findUnique({ where: { id: workspaceId }, select: { mailLocale: true } }));
    expect(workspace?.mailLocale).toBe("ar");
  });

  it("gives a 7-day trial once 10 founding workspaces exist", async () => {
    const { desk, billing } = trialDesk();
    const created: string[] = [];
    await withFoundingPaused(async () => {
      try {
        for (let i = 0; i < 10; i++) {
          const row = await desk.createWorkspace({ name: `Founding ${i}`, slug: `founding-${stamp}-${i}`, brandName: `Founding ${i}` });
          created.push(row.id);
        }
        extraIds.push(...created);
        await setFounding(created, true);
        const subject = await desk.createWorkspace({ name: "After cap", slug: `after-cap-${stamp}`, brandName: "After cap" });
        created.push(subject.id);
        extraIds.push(subject.id);
        await expect(withWorkspace(subject.id, () => billing.startTrial(subject.id, FOUNDING_OPEN))).rejects.toSatisfy(
          (error: unknown) => error instanceof HttpException && (error.getResponse() as { code?: string }).code === "card_required",
        );
        const stored = await withSystemScope(() => prisma.workspace.findUnique({ where: { id: subject.id }, select: { founding: true, billingStatus: true } }));
        expect(stored).toMatchObject({ founding: false, billingStatus: null });
      } finally {
        await withSystemScope(() => prisma.workspace.deleteMany({ where: { id: { in: created } } }));
      }
    });
  });

  it("gives a 7-day trial after 31 Dec 2026 in Dubai", async () => {
    const { desk, billing } = trialDesk();
    await withFoundingPaused(async () => {
      const subject = await desk.createWorkspace({ name: "After date", slug: `after-date-${stamp}`, brandName: "After date" });
      extraIds.push(subject.id);
      try {
        await expect(withWorkspace(subject.id, () => billing.startTrial(subject.id, FOUNDING_CLOSED))).rejects.toSatisfy(
          (error: unknown) => error instanceof HttpException && (error.getResponse() as { code?: string }).code === "card_required",
        );
        const stored = await withSystemScope(() => prisma.workspace.findUnique({ where: { id: subject.id }, select: { founding: true, billingStatus: true } }));
        expect(stored).toMatchObject({ founding: false, billingStatus: null });
      } finally {
        await withSystemScope(() => prisma.workspace.deleteMany({ where: { id: subject.id } }));
      }
    });
  });
});
