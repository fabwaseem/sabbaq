import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { afterEach, describe, expect, it } from "vitest";
import { DeskController } from "../src/desk.controller";
import type { DeskService } from "../src/desk.service";
import { OnboardingStates, stepFailure, stepsWithData } from "../src/onboarding-state";
import type { PrismaService } from "../src/prisma.service";
import type { WhatsAppService } from "../src/whatsapp";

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
  const listings: Array<{ workspaceId: string }> = [];
  const connections = new Map<string, { tokenExpiresAt: Date | null; tokenIsValid: boolean | null; tokenInvalid: boolean; tokenCheckedAt: Date | null }>();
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
      findUnique: async ({ where }: { where: { id: string } }) => workspaces.get(where.id) ?? null,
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
    },
    whatsAppConnection: {
      findUnique: async ({ where }: { where: { workspaceId: string } }) => connections.get(where.workspaceId) ?? null,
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
      ...fields,
    });
  }
  return { prisma: prisma as unknown as PrismaService, states, workspaces, agents, listings, connections, workspace };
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
    expect(view.completed).toEqual(["profile", "team", "knowledge", "whatsapp"]);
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
    };
    expect(stepFailure("team", base)).toBeNull();
    expect(stepFailure("team", { ...base, activeAgents: 0, fallbackAgents: 0 })?.code).toBe("agent_required");
    expect(stepFailure("team", { ...base, fallbackAgents: 0 })?.code).toBe("fallback_required");
    expect(stepFailure("team", { ...base, managerPhone: false })?.field).toBe("managerPhone");
    expect(stepFailure("team", { ...base, approverPhone: false })?.field).toBe("approverPhone");
    expect(stepFailure("billing", base)?.code).toBe("step_unavailable");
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

describe("onboarding routes", () => {
  function controller() {
    const calls: Array<[string, ...unknown[]]> = [];
    const desk = {
      onboardingState: async (ws: string) => calls.push(["view", ws]),
      setOnboardingStep: async (ws: string, step: unknown) => calls.push(["set", ws, step]),
      completeOnboardingStep: async (ws: string, step: unknown) => calls.push(["complete", ws, step]),
      skipOnboardingStep: async (ws: string, step: unknown, options: unknown) => calls.push(["skip", ws, step, options]),
    } as unknown as DeskService;
    return { calls, controller: new DeskController(desk, {} as WhatsAppService) };
  }

  it("are product mode only", () => {
    delete process.env.PRODUCT_MODE;
    const { controller: routes } = controller();
    expect(() => routes.onboarding("ws-1")).toThrow(NotFoundException);
    expect(() => routes.setOnboardingStep({ currentStep: "team" }, "ws-1")).toThrow(NotFoundException);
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
