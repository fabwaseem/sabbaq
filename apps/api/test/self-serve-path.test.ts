import { randomUUID } from "crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AuthService } from "../src/auth.service";
import { CryptoService } from "../src/crypto.service";
import { DeskController } from "../src/desk.controller";
import { DeskService } from "../src/desk.service";
import { GeminiService } from "../src/gemini";
import { LifecycleMail } from "../src/lifecycle-mail";
import { OnboardingService } from "../src/onboarding";
import { PrismaService } from "../src/prisma.service";
import type { WhatsAppService } from "../src/whatsapp";
import { withSystemScope, withWorkspace } from "../src/workspace-scope";

const enabled = Boolean(process.env.DATABASE_URL && process.env.SABBAQ_SCOPE_INTEGRATION === "1");
const DAY = 24 * 60 * 60 * 1000;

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
  let prisma: PrismaService;
  let workspaceId = "";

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

    // First trial while founding places remain: 30 days, no card, and the wizard's billing step closes.
    const trial = await inWorkspace(() => desk.startTrial(workspaceId));
    expect(trial).toMatchObject({ status: "trialing", plan: "trial", trialDaysLeft: 30, founding: true, shadowForced: false });
    expect(trial.onboarding.completed).toEqual(expect.arrayContaining(["profile", "team", "listings", "whatsapp", "billing"]));
    expect(trial.onboarding.skipped).toEqual(["knowledge"]);

    // Shadow is ready; live waits only on a paid plan.
    const report = await inWorkspace(() => desk.goLiveState(workspaceId));
    expect(report.shadow.ready).toBe(true);
    expect(report.live.rows.filter((row) => !row.ok).map((row) => row.check)).toEqual(["billing"]);
    const done = await inWorkspace(() => desk.completeOnboardingStep(workspaceId, "golive"));
    expect(done).toMatchObject({ finished: true });
    expect(done.completedAt).not.toBeNull();
    const settings = await inWorkspace(() => desk.getSettings(workspaceId));
    expect(settings.shadowMode).toBe(true);

    // Lifecycle mail: the welcome and go-live notes are claimed once, and the trial reminder lands 3 days out.
    await vi.waitFor(async () => {
      const kinds = await withSystemScope(() => prisma.mailLog.findMany({ where: { workspaceId }, select: { kind: true } }));
      expect(kinds.map((row) => row.kind).sort()).toEqual(["golive", "welcome"]);
    });
    const sent: string[] = [];
    const mail = new LifecycleMail(prisma, async (message) => {
      sent.push(message.subject);
      return { emailed: true };
    });
    const threeDaysOut = new Date(Date.now() + 27 * DAY + 60_000);
    await mail.run(threeDaysOut);
    await mail.run(threeDaysOut);
    expect(sent.filter((subject) => subject.includes("3"))).toHaveLength(1);
    const workspace = await withSystemScope(() => prisma.workspace.findUnique({ where: { id: workspaceId }, select: { mailLocale: true } }));
    expect(workspace?.mailLocale).toBe("ar");
  });
});
