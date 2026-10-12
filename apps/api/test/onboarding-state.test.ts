import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { failingChecks } from "@sabbaq/core";
import { afterEach, describe, expect, it } from "vitest";
import { DeskController } from "../src/modules/desk/desk.controller";
import type { DeskService } from "../src/modules/desk/desk.service";
import { OnboardingStates, stepFailure, stepsWithData } from "../src/modules/onboarding/onboarding-state";
import type { PrismaService } from "../src/modules/common/prisma.service";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const previousMode = process.env.PRODUCT_MODE;

afterEach(() => {
  if (previousMode === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previousMode;
});

interface StateRow {
  workspaceId: string;
  currentStep: string;
  completed: string[];
  skipped: string[];
  review: boolean;
}

interface WorkspaceRow {
  id: string;
  areas: unknown;
  faqs: unknown;
  liveSince: Date | null;
  managerPhone: string;
  approverPhone: string | null;
  licenceNumber: string | null;
  licenceDeferred: boolean;
  termsAcceptedAt: Date | null;
  dpaAcceptedAt: Date | null;
  logoKey: string | null;
  onboardingCompletedAt: Date | null;
  shadowMode: boolean;
  shadowForced?: boolean;
  plan?: string | null;
  billingStatus?: string | null;
  trialEndsAt?: Date | null;
}

interface ListingRow {
  workspaceId: string;
  active?: boolean;
  permitNumber?: string | null;
  permitExpiresOn?: Date | null;
}

interface AgentRow {
  workspaceId: string;
  active: boolean;
  isFallback: boolean;
}

function memory() {
  const states = new Map<string, StateRow>();
  const workspaces = new Map<string, WorkspaceRow>();
  const agents: AgentRow[] = [];
  const listings: ListingRow[] = [];
  const owners: Array<{ workspaceId: string; emailVerifiedAt: Date | null }> = [];
  const events: Array<{ workspaceId: string; name: string; step: string | null; properties: Record<string, unknown> }> = [];
  const analytics = { fail: false };
  const connections = new Map<string, { tokenExpiresAt: Date | null; tokenIsValid: boolean | null; tokenInvalid: boolean; tokenCheckedAt: Date | null }>();
  const sources: Array<{ workspaceId: string; status: string }> = [];
  const prisma = {
    onboardingState: {
      findUnique: async ({ where }: { where: { workspaceId: string } }) => {
        const row = states.get(where.workspaceId);
        return row ? { ...row } : null;
      },
      upsert: async ({ where, create }: { where: { workspaceId: string }; create: StateRow }) => {
        const row = states.get(where.workspaceId) ?? { ...create };
        states.set(where.workspaceId, row);
        return { ...row };
      },
      update: async ({ where, data }: { where: { workspaceId: string }; data: Partial<StateRow> }) => {
        const row = states.get(where.workspaceId);
        if (!row) throw new Error("missing row");
        Object.assign(row, data);
        return { ...row };
      },
    },
    workspace: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const row = workspaces.get(where.id);
        return row ? { ...row } : null;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<WorkspaceRow> }) => {
        const row = workspaces.get(where.id);
        if (!row) throw new Error("missing workspace");
        Object.assign(row, data);
        return { ...row };
      },
    },
    membership: {
      findMany: async ({ where }: { where: { workspaceId: string; role: string } }) =>
        owners
          .filter((row) => row.workspaceId === where.workspaceId && where.role === "owner")
          .map((row) => ({ role: "owner", user: { emailVerifiedAt: row.emailVerifiedAt } })),
    },
    agent: {
      count: async ({ where }: { where: Partial<AgentRow> }) =>
        agents.filter((agent) =>
          Object.entries(where).every(([key, value]) => agent[key as keyof AgentRow] === value),
        ).length,
    },
    listing: {
      count: async ({ where }: { where: { workspaceId: string } }) =>
        listings.filter((row) => row.workspaceId === where.workspaceId).length,
      findMany: async ({ where }: { where: { workspaceId: string; active: boolean } }) =>
        listings
          .filter((row) => row.workspaceId === where.workspaceId && (row.active ?? true) === where.active)
          .map((row) => ({ permitNumber: row.permitNumber ?? null, permitExpiresOn: row.permitExpiresOn ?? null })),
    },
    whatsAppConnection: {
      findMany: async ({ where }: { where: { workspaceId: string } }) => {
        const row = connections.get(where.workspaceId);
        return row ? [row] : [];
      },
    },
    analyticsEvent: {
      create: async ({ data }: { data: (typeof events)[number] }) => {
        if (analytics.fail) throw new Error("insert failed");
        events.push(data);
        return data;
      },
    },
    knowledgeSource: {
      findMany: async ({ where }: { where: { workspaceId: string } }) =>
        sources.filter((row) => row.workspaceId === where.workspaceId).map((row) => ({ status: row.status })),
    },
  };
  function workspace(id: string, fields: Partial<WorkspaceRow> = {}) {
    workspaces.set(id, {
      id,
      areas: [],
      faqs: null,
      liveSince: null,
      managerPhone: "",
      approverPhone: null,
      licenceNumber: null,
      licenceDeferred: false,
      termsAcceptedAt: null,
      dpaAcceptedAt: null,
      logoKey: null,
      onboardingCompletedAt: null,
      shadowMode: true,
      ...fields,
    });
  }
  return { prisma: prisma as unknown as PrismaService, states, workspaces, agents, listings, owners, connections, events, analytics, sources, workspace };
}

/** A workspace on the shadow trial with every other go-live row passing, on the golive step. */
function readyWorkspace(db: ReturnType<typeof memory>, id = "ws-ready") {
  const now = new Date("2026-10-01T00:00:00Z");
  db.workspace(id, {
    areas: [{ name: "Marina", slug: "marina" }],
    faqs: [{ q: "Service charge?", a: "AED 18 per sq ft" }],
    managerPhone: "+971500000001",
    approverPhone: "+971500000002",
    licenceNumber: "12345",
    termsAcceptedAt: now,
    dpaAcceptedAt: now,
    plan: "trial",
    billingStatus: "trialing",
    trialEndsAt: new Date("2026-10-15T00:00:00Z"),
  });
  db.owners.push({ workspaceId: id, emailVerifiedAt: now });
  db.agents.push({ workspaceId: id, active: true, isFallback: true });
  db.connections.set(id, { tokenExpiresAt: null, tokenIsValid: true, tokenInvalid: false, tokenCheckedAt: now });
  db.states.set(id, {
    workspaceId: id,
    currentStep: "golive",
    completed: ["profile", "team", "knowledge", "whatsapp", "billing"],
    skipped: ["listings"],
    review: false,
  });
}

async function failure(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
}

function body(error: unknown) {
  return (error as BadRequestException).getResponse() as { code?: string; field?: string | null };
}

describe("onboarding state", () => {
  it("a new self-serve workspace opens on profile and refresh keeps the step", async () => {
    const db = memory();
    db.workspace("ws-new");
    db.states.set("ws-new", { workspaceId: "ws-new", currentStep: "profile", completed: [], skipped: [], review: false });
    const states = new OnboardingStates(db.prisma);
    expect((await states.view("ws-new")).currentStep).toBe("profile");
    await states.setCurrent("ws-new", "listings");
    const again = await states.view("ws-new");
    expect(again.currentStep).toBe("listings");
    expect(again.review).toBe(false);
    expect(again.completed).toEqual([]);
  });

  it("an unknown step id is a 400 with a code and field", async () => {
    const db = memory();
    db.workspace("ws-1");
    const states = new OnboardingStates(db.prisma);
    for (const step of ["Profile", "nope", "", null, 7, "__proto__"]) {
      const error = await failure(() => states.setCurrent("ws-1", step));
      expect(error).toBeInstanceOf(BadRequestException);
      expect(body(error)).toMatchObject({ code: "unknown_step", field: "currentStep" });
    }
    expect(body(await failure(() => states.complete("ws-1", "bogus")))).toMatchObject({ code: "unknown_step" });
  });

  it("an old pilot workspace gets a review row with steps that have data marked complete", async () => {
    const db = memory();
    db.workspace("pilot", {
      areas: [{ name: "Marina", slug: "marina" }],
      faqs: [{ q: "Service charge?", a: "Ask us" }],
      managerPhone: "+971500000001",
    });
    db.agents.push({ workspaceId: "pilot", active: true, isFallback: true });
    db.connections.set("pilot", { tokenExpiresAt: null, tokenIsValid: true, tokenInvalid: false, tokenCheckedAt: new Date() });
    const view = await new OnboardingStates(db.prisma).view("pilot");
    expect(view.review).toBe(true);
    // Outside product mode there is no trial to start, so billing counts as done.
    expect(view.completed).toEqual(["profile", "team", "knowledge", "whatsapp", "billing"]);
    expect(view.currentStep).toBe("listings");
    expect(view.nextStep).toBe("listings");
    expect(db.states.get("pilot")?.review).toBe(true);
  });

  it("a broken WhatsApp token does not count as a connected step", () => {
    const facts = {
      areas: 0,
      licence: false,
      faqs: 0,
      live: false,
      activeAgents: 0,
      fallbackAgents: 0,
      managerPhone: false,
      approverPhone: false,
      listings: 0,
      whatsappReady: false,
      billingStatus: null,
      billingStarted: false,
    };
    expect(stepsWithData(facts)).toEqual([]);
    expect(stepsWithData({ ...facts, live: true, listings: 2 })).toEqual(["listings", "golive"]);
  });

  it("completing runs the step check and moves to the next open step", async () => {
    const db = memory();
    db.workspace("ws-1");
    db.states.set("ws-1", { workspaceId: "ws-1", currentStep: "profile", completed: [], skipped: [], review: false });
    const states = new OnboardingStates(db.prisma);
    const error = await failure(() => states.complete("ws-1", "profile"));
    expect(error).toBeInstanceOf(BadRequestException);
    expect(body(error)).toMatchObject({ code: "area_required", field: "areas" });
    db.workspaces.get("ws-1")!.areas = [{ name: "Marina", slug: "marina" }];
    expect(body(await failure(() => states.complete("ws-1", "profile")))).toMatchObject({
      code: "licence_required",
      field: "licenceNumber",
    });
    db.workspaces.get("ws-1")!.licenceNumber = "12345";
    const view = await states.complete("ws-1", "profile");
    expect(view.completed).toEqual(["profile"]);
    expect(view.currentStep).toBe("team");
  });

  it("a deferred licence completes the profile step", async () => {
    const db = memory();
    db.workspace("ws-1", { areas: [{ name: "Marina" }], licenceDeferred: true });
    db.states.set("ws-1", { workspaceId: "ws-1", currentStep: "profile", completed: [], skipped: [], review: false });
    expect((await new OnboardingStates(db.prisma).complete("ws-1", "profile")).completed).toEqual(["profile"]);
  });

  it("completing a later step does not mark earlier required steps done", async () => {
    const db = memory();
    db.workspace("ws-1");
    db.listings.push({ workspaceId: "ws-1" });
    db.states.set("ws-1", { workspaceId: "ws-1", currentStep: "listings", completed: [], skipped: [], review: false });
    const view = await new OnboardingStates(db.prisma).complete("ws-1", "listings");
    expect(view.completed).toEqual(["listings"]);
    expect(view.currentStep).toBe("knowledge");
    expect(view.nextStep).toBe("profile");
  });

  it("team needs an active agent, a fallback, and both phones", () => {
    const base = {
      areas: 1,
      licence: true,
      faqs: 0,
      live: false,
      activeAgents: 1,
      fallbackAgents: 1,
      managerPhone: true,
      approverPhone: true,
      listings: 0,
      whatsappReady: false,
      billingStatus: null,
      billingStarted: false,
    };
    expect(stepFailure("team", base)).toBeNull();
    expect(stepFailure("team", { ...base, activeAgents: 0, fallbackAgents: 0 })?.code).toBe("agent_required");
    expect(stepFailure("team", { ...base, fallbackAgents: 0 })?.code).toBe("fallback_required");
    expect(stepFailure("team", { ...base, managerPhone: false })?.field).toBe("managerPhone");
    expect(stepFailure("team", { ...base, approverPhone: false })?.field).toBe("approverPhone");
    expect(stepFailure("billing", base)?.code).toBe("trial_required");
    expect(stepFailure("billing", { ...base, billingStatus: "trialing", billingStarted: true })).toBeNull();
    expect(stepFailure("golive", base)?.code).toBe("step_unavailable");
    expect(stepFailure("knowledge", base)?.code).toBe("knowledge_required");
    expect(stepFailure("knowledge", { ...base, faqs: 1 })).toBeNull();
  });

  it("product mode completes knowledge only when a source is ready and shows a stored done as open while every source failed", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = memory();
    db.workspace("ws-1", { faqs: [{ label: "Fees", answerEn: "4%" }] });
    db.states.set("ws-1", { workspaceId: "ws-1", currentStep: "knowledge", completed: ["knowledge"], skipped: [], review: false });
    db.sources.push({ workspaceId: "ws-1", status: "error" });
    const states = new OnboardingStates(db.prisma);
    expect(body(await failure(() => states.complete("ws-1", "knowledge")))).toMatchObject({ code: "knowledge_failed", field: "knowledge" });
    const shown = await states.view("ws-1");
    expect(shown.completed).not.toContain("knowledge");
    expect(db.states.get("ws-1")?.completed).toContain("knowledge");
    db.sources[0]!.status = "queued";
    expect(body(await failure(() => states.complete("ws-1", "knowledge")))).toMatchObject({ code: "knowledge_pending" });
    db.sources.push({ workspaceId: "ws-1", status: "ready" });
    expect((await states.complete("ws-1", "knowledge")).completed).toContain("knowledge");
    expect(stepsWithData({ areas: 0, licence: false, faqs: 2, readySources: 0, live: false, activeAgents: 0, fallbackAgents: 0, managerPhone: false, approverPhone: false, listings: 0, whatsappReady: false, billingStatus: null, billingStarted: false })).toEqual([]);
  });

  it("only listings and knowledge can be skipped; knowledge needs listings or a hand-off confirmation", async () => {
    const db = memory();
    db.workspace("ws-1");
    db.states.set("ws-1", { workspaceId: "ws-1", currentStep: "listings", completed: [], skipped: [], review: false });
    const states = new OnboardingStates(db.prisma);
    expect(body(await failure(() => states.skip("ws-1", "team")))).toMatchObject({ code: "step_required" });
    expect(body(await failure(() => states.skip("ws-1", "knowledge")))).toMatchObject({
      code: "handoff_confirm_required",
      field: "confirm",
    });
    await states.skip("ws-1", "listings");
    const view = await states.skip("ws-1", "knowledge", { confirm: true });
    expect(view.skipped).toEqual(["listings", "knowledge"]);
    expect(view.currentStep).toBe("whatsapp");
  });

  it("completing a skipped step clears the skip", async () => {
    const db = memory();
    db.workspace("ws-1");
    db.states.set("ws-1", { workspaceId: "ws-1", currentStep: "listings", completed: [], skipped: ["listings"], review: false });
    db.listings.push({ workspaceId: "ws-1" });
    const view = await new OnboardingStates(db.prisma).complete("ws-1", "listings");
    expect(view.completed).toEqual(["listings"]);
    expect(view.skipped).toEqual([]);
  });

  it("a missing workspace is a 404, not a fresh row", async () => {
    const db = memory();
    expect(await failure(() => new OnboardingStates(db.prisma).view("gone"))).toBeInstanceOf(NotFoundException);
    expect(db.states.size).toBe(0);
  });
});

describe("onboarding analytics", () => {
  it("completing a step writes one completed row, and completing it again writes none", async () => {
    const db = memory();
    db.workspace("ws-1", { areas: [{ name: "Marina" }], licenceNumber: "12345" });
    db.states.set("ws-1", { workspaceId: "ws-1", currentStep: "profile", completed: [], skipped: [], review: false });
    const states = new OnboardingStates(db.prisma);
    await states.complete("ws-1", "profile");
    await states.complete("ws-1", "profile");
    expect(db.events).toEqual([{ workspaceId: "ws-1", name: "onboarding_step_completed", step: "profile", properties: {} }]);
  });

  it("a thrown insert does not fail the complete call", async () => {
    const db = memory();
    db.workspace("ws-1", { areas: [{ name: "Marina" }], licenceNumber: "12345" });
    db.states.set("ws-1", { workspaceId: "ws-1", currentStep: "profile", completed: [], skipped: [], review: false });
    db.analytics.fail = true;
    const view = await new OnboardingStates(db.prisma).complete("ws-1", "profile");
    expect(view.completed).toEqual(["profile"]);
    expect(db.events).toEqual([]);
  });

  it("a failed check records the code only, and the request still fails with it", async () => {
    const db = memory();
    db.workspace("ws-1");
    db.states.set("ws-1", { workspaceId: "ws-1", currentStep: "profile", completed: [], skipped: [], review: false });
    expect(body(await failure(() => new OnboardingStates(db.prisma).complete("ws-1", "profile")))).toMatchObject({ code: "area_required" });
    expect(db.events).toEqual([{ workspaceId: "ws-1", name: "onboarding_step_failed", step: "profile", properties: { code: "area_required" } }]);
  });

  it("listings record counts, skips record once, and the go-live blocks record the missing ids", async () => {
    const db = memory();
    readyWorkspace(db);
    db.states.get("ws-ready")!.completed = ["profile", "team", "whatsapp"];
    db.states.get("ws-ready")!.skipped = [];
    db.listings.push({ workspaceId: "ws-ready", permitNumber: "7101234567" }, { workspaceId: "ws-ready", permitNumber: null });
    const states = new OnboardingStates(db.prisma);
    await states.complete("ws-ready", "listings");
    await states.skip("ws-ready", "knowledge", { confirm: true });
    await states.skip("ws-ready", "knowledge", { confirm: true });
    db.workspaces.get("ws-ready")!.approverPhone = null;
    await failure(() => states.complete("ws-ready", "golive"));
    await states.viewed("ws-ready", "golive");
    await states.viewed("ws-ready", "../settings");
    expect(db.events.map(({ name, step, properties }) => ({ name, step, properties }))).toEqual([
      { name: "onboarding_step_completed", step: "listings", properties: { rows: 2, missingPermits: 1 } },
      { name: "onboarding_step_skipped", step: "knowledge", properties: {} },
      { name: "onboarding_golive_blocked", step: "golive", properties: { mode: "shadow", missing: ["approver_phone"] } },
      { name: "onboarding_step_viewed", step: "golive", properties: {} },
    ]);
  });

  it("shadow start records the mode", async () => {
    const db = memory();
    readyWorkspace(db);
    await new OnboardingStates(db.prisma).complete("ws-ready", "golive");
    expect(db.events).toEqual([{ workspaceId: "ws-ready", name: "onboarding_step_completed", step: "golive", properties: { mode: "shadow" } }]);
  });
});

describe("go-live gates", () => {
  it("shadow mode starts with listings skipped and one FAQ, and the first start time is kept", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = memory();
    readyWorkspace(db);
    const states = new OnboardingStates(db.prisma);
    const view = await states.complete("ws-ready", "golive");
    expect(view.completed).toContain("golive");
    expect(view.finished).toBe(true);
    const first = db.workspaces.get("ws-ready")!.onboardingCompletedAt;
    expect(first).toBeInstanceOf(Date);
    expect(view.completedAt).toBe(first!.toISOString());
    await states.complete("ws-ready", "golive");
    expect(db.workspaces.get("ws-ready")!.onboardingCompletedAt).toBe(first);
    const report = await states.goLive("ws-ready");
    expect(report.shadow.ready).toBe(true);
    expect(report.warnings.map((row) => row.warning)).toEqual(["no_listings", "no_logo"]);
  });

  it("a missing approver phone blocks shadow start with the failing rows", async () => {
    const db = memory();
    readyWorkspace(db);
    db.workspaces.get("ws-ready")!.approverPhone = null;
    db.owners.length = 0;
    const error = await failure(() => new OnboardingStates(db.prisma).complete("ws-ready", "golive"));
    expect(error).toBeInstanceOf(BadRequestException);
    expect(body(error)).toMatchObject({ code: "golive_blocked", missing: ["email_verified", "approver_phone"] });
    expect(db.workspaces.get("ws-ready")!.onboardingCompletedAt).toBeNull();
    expect(db.states.get("ws-ready")!.completed).not.toContain("golive");
  });

  it("a trial workspace passes shadow but the live list still needs billing", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = memory();
    readyWorkspace(db);
    const report = await new OnboardingStates(db.prisma).goLive("ws-ready");
    expect(report.shadow.ready).toBe(true);
    expect(report.shadow.rows.find((row) => row.check === "billing")?.ok).toBe(true);
    expect(report.live.ready).toBe(false);
    expect(failingChecks(report, "live")).toEqual(["billing"]);
    expect(report.shadowMode).toBe(true);
    expect(report.completedAt).toBeNull();
    expect(report.billing).toMatchObject({ plan: "trial", status: "trialing", trialEndsAt: "2026-10-15T00:00:00.000Z" });
  });

  it("shadow does not start before the trial", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = memory();
    readyWorkspace(db);
    Object.assign(db.workspaces.get("ws-ready")!, { plan: null, billingStatus: null, trialEndsAt: null });
    const error = await failure(() => new OnboardingStates(db.prisma).complete("ws-ready", "golive"));
    expect(body(error)).toMatchObject({ code: "golive_blocked", missing: ["billing"] });
    expect(body(await failure(() => new OnboardingStates(db.prisma).complete("ws-ready", "billing")))).toMatchObject({ code: "trial_required" });
  });

  it("an active subscription passes live billing, and forced shadow shows as on", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = memory();
    readyWorkspace(db);
    Object.assign(db.workspaces.get("ws-ready")!, { plan: "starter", billingStatus: "active", shadowMode: false, shadowForced: true });
    const report = await new OnboardingStates(db.prisma).goLive("ws-ready");
    expect(report.live.ready).toBe(true);
    expect(report.shadowMode).toBe(true);
    expect(report.shadowForced).toBe(true);
    expect(report.billing.trialDaysLeft).toBeNull();
  });

  it("a deferred licence is fine for shadow but blocks live", async () => {
    const db = memory();
    readyWorkspace(db);
    Object.assign(db.workspaces.get("ws-ready")!, { licenceNumber: null, licenceDeferred: true });
    const report = await new OnboardingStates(db.prisma).goLive("ws-ready");
    expect(failingChecks(report, "shadow")).toEqual([]);
    expect(failingChecks(report, "live")).toEqual(["licence"]);
  });

  it("expired or missing permits on active listings show as a warning, not a blocker", async () => {
    const db = memory();
    readyWorkspace(db);
    db.listings.push(
      { workspaceId: "ws-ready", permitNumber: "7101234567", permitExpiresOn: new Date("2099-01-01") },
      { workspaceId: "ws-ready", permitNumber: "7101234568", permitExpiresOn: new Date("2020-01-01") },
      { workspaceId: "ws-ready", permitNumber: null },
      { workspaceId: "ws-ready", permitNumber: null, active: false },
    );
    const report = await new OnboardingStates(db.prisma).goLive("ws-ready");
    expect(report.shadow.ready).toBe(true);
    expect(report.warnings).toContainEqual({ warning: "missing_permits", step: "listings", count: 2 });
  });
});

describe("onboarding routes", () => {
  function controller() {
    const calls: Array<[string, ...unknown[]]> = [];
    const desk = {
      onboardingState: async (ws: string) => calls.push(["view", ws]),
      setOnboardingStep: async (ws: string, step: unknown) => calls.push(["set", ws, step]),
      completeOnboardingStep: async (ws: string, step: unknown) => calls.push(["complete", ws, step]),
      skipOnboardingStep: async (ws: string, step: unknown, options: unknown) => calls.push(["skip", ws, step, options]),
      goLiveState: async (ws: string) => calls.push(["golive", ws]),
    } as unknown as DeskService;
    return { calls, controller: new DeskController(desk, {} as WhatsAppService) };
  }

  it("are product mode only", () => {
    delete process.env.PRODUCT_MODE;
    const { controller: routes } = controller();
    expect(() => routes.onboarding("ws-1")).toThrow(NotFoundException);
    expect(() => routes.setOnboardingStep({ currentStep: "team" }, "ws-1")).toThrow(NotFoundException);
    expect(() => routes.goLive("ws-1")).toThrow(NotFoundException);
  });

  it("serves the go-live report in product mode", async () => {
    process.env.PRODUCT_MODE = "1";
    const { calls, controller: routes } = controller();
    await routes.goLive("ws-1");
    expect(calls).toEqual([["golive", "ws-1"]]);
  });

  it("forwards the step and only lets the owner skip", async () => {
    process.env.PRODUCT_MODE = "1";
    const { calls, controller: routes } = controller();
    await routes.setOnboardingStep({ currentStep: "team" }, "ws-1");
    await routes.completeOnboardingStep("profile", "ws-1");
    expect(() => routes.skipOnboardingStep("listings", {}, "ws-1", "manager", "0")).toThrow(ForbiddenException);
    await routes.skipOnboardingStep("knowledge", { confirm: true }, "ws-1", "owner", "0");
    await routes.skipOnboardingStep("listings", { confirm: "yes" }, "ws-1", "manager", "1");
    expect(calls).toEqual([
      ["set", "ws-1", "team"],
      ["complete", "ws-1", "profile"],
      ["skip", "ws-1", "knowledge", { confirm: true }],
      ["skip", "ws-1", "listings", { confirm: false }],
    ]);
  });
});
