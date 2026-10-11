import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { goLiveReport, type GoLiveFacts } from "@sabbaq/core";
import { describe, expect, it } from "vitest";
import { AdminWorkspacesController } from "../src/modules/admin/admin-workspaces.controller";
import { adminCreditRow, extendTrial, invoicePlan, modePatch, planUpdate, resetOnboarding, resumePatch, suspendPatch, tokenReminderClear } from "../src/modules/admin/workspace-actions";
import { presentWorkspaceContent, presentWorkspaceHistory, presentWorkspaceIdentity, presentWorkspacePeople } from "../src/modules/admin/workspace-detail";
import { anonymiseExpiredDeletes, workspaceExportZip } from "../src/modules/admin/workspace-delete";
import { filterWorkspaces } from "../src/modules/admin/workspaces";
import { isAdminKeyPath } from "../src/modules/desk/desk.guard";
import { membershipForSession } from "../src/modules/workspace/membership";

function liveDesk(facts: Partial<GoLiveFacts> = {}) {
  return {
    goLiveState: async () =>
      goLiveReport({
        emailVerified: true,
        termsAccepted: true,
        areas: 1,
        licenceNumber: true,
        licenceDeferred: false,
        activeAgents: 1,
        fallbackAgents: 1,
        managerPhone: true,
        approverPhone: true,
        whatsappReady: true,
        billingActive: true,
        billingStarted: true,
        listings: 1,
        missingPermits: 0,
        faqs: 1,
        logo: true,
        ...facts,
      }),
  };
}

describe("admin workspaces", () => {
  it("keeps a null plan when the billing filter is unset", () => {
    const rows = filterWorkspaces(
      [
        { id: "a", slug: "north", name: "North", plan: null, billingStatus: null },
        { id: "b", slug: "south", name: "South", plan: "growth", billingStatus: "active" },
      ],
      {},
    );
    expect(rows.map((row) => row.id)).toEqual(["a", "b"]);
    expect(filterWorkspaces(rows, { billingStatus: "active" }).map((row) => row.id)).toEqual(["b"]);
  });

  it("turns a slug collision into 409 and audits an owner invite", async () => {
    const audits: string[] = [];
    const controller = new AdminWorkspacesController(
      { createWorkspace: async () => { throw new ConflictException("That slug is already taken"); }, listWorkspaces: async () => [] } as never,
      { record: async (input: { action: string }) => { audits.push(input.action); } } as never,
      { invite: async () => ({ emailed: true }) } as never,
    );
    await expect(controller.create({ adminActor: { email: "owner@getsabbaq.com" } } as never, { name: "North", brandName: "North", slug: "north" })).rejects.toBeInstanceOf(ConflictException);
    const invited = await controller.invite({ adminActor: { email: "owner@getsabbaq.com" } } as never, { workspaceId: "ws_1", email: "owner@north.example" });
    expect(invited).toEqual({ ok: true, invited: true });
    expect(audits).toEqual(["invite.owner"]);
  });

  it("404s a missing workspace and omits encrypted fields", async () => {
    const presented = presentWorkspaceIdentity({
      id: "ws_1",
      slug: "north",
      name: "North",
      brandName: "North",
      timezone: "Asia/Dubai",
      plan: "growth",
      billingStatus: "trialing",
      currentStep: "whatsapp",
      completed: ["profile"],
      leads: 2,
    });
    expect(JSON.stringify(presented)).not.toMatch(/Enc"/);
    const trial = presentWorkspaceIdentity({
      id: "ws_1",
      slug: "north",
      name: "North",
      brandName: "North",
      timezone: "Asia/Dubai",
      plan: "trial",
      billingStatus: "trialing",
      currentStep: "golive",
      completed: ["billing"],
      leads: 140,
      month: "2026-11",
      conversations: 140,
      conversationCap: 100,
    });
    expect(trial.usage).toMatchObject({ conversations: 140, cap: 100, trialCap: true });
    const paid = presentWorkspaceIdentity({
      id: "ws_1",
      slug: "north",
      name: "North",
      brandName: "North",
      timezone: "Asia/Dubai",
      plan: "starter",
      billingStatus: "active",
      currentStep: "golive",
      completed: ["billing"],
      leads: 350,
      conversations: 350,
      conversationCap: 300,
    });
    expect(paid.usage).toMatchObject({ trialCap: false, cap: 300 });
    const controller = new AdminWorkspacesController(
      {} as never,
      { record: async () => undefined } as never,
      {} as never,
      { workspace: { findUnique: async () => null }, conversation: { count: async () => 0 } } as never,
    );
    await expect(controller.detail({ adminActor: { role: "owner" } } as never, "missing")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("masks agent phones for support and omits the access token for the owner", () => {
    const input = {
      connections: [{
        phoneNumberId: "pn_1",
        displayNumber: "+971501112233",
        isPrimary: true,
        tokenExpiresAt: new Date("2030-01-01T00:00:00Z"),
        tokenIsValid: true,
        tokenInvalid: false,
        tokenCheckedAt: new Date("2026-01-01T00:00:00Z"),
        accessTokenEnc: "v2:secret",
      }],
      templates: [{ name: "hello", language: "en", status: "approved" }],
      agents: [{ id: "ag_1", name: "Sara", phone: "+971501112233", active: true }],
      members: [{ email: "owner@north.example", role: "owner" }],
    };
    const support = presentWorkspacePeople(input, "support");
    const owner = presentWorkspacePeople(input, "owner");
    expect(support.agents[0]?.phone).toBe("••••2233");
    expect(owner.agents[0]?.phone).toBe("+971501112233");
    expect(owner.connections[0]?.tokenHealth).toBe("ok");
    expect(JSON.stringify(owner)).not.toContain("accessTokenEnc");
    expect(JSON.stringify(owner)).not.toContain("v2:secret");
  });

  it("shows a knowledge source error and leaves chunk text out", () => {
    const content = presentWorkspaceContent({
      listings: { active: 1, total: 2 },
      sources: [{ id: "src_1", kind: "file", status: "error", title: "Brochure", error: "parse_failed", text: "secret chunk body" }],
      persona: { tone: "warm", doNotSay: [] },
      flags: { shadowMode: false, shadowForced: false, simulatorEnabled: true, founding: false },
      listingFeedStatus: "error",
      listingFeedError: "http_500",
    });
    expect(content.knowledge[0]?.status).toBe("error");
    expect(content.listingFeedError).toBe("http_500");
    expect(JSON.stringify(content)).not.toContain("secret chunk body");
  });

  it("returns consent counts and the last 50 audit rows, and skips the report unless asked", () => {
    const audit = Array.from({ length: 51 }, (_, index) => ({
      id: `ev_${index}`,
      action: index === 0 ? "billing.refund" : "admin.login",
      createdAt: "2026-10-10T00:00:00.000Z",
      phone: "+971501112233",
    }));
    const history = presentWorkspaceHistory({
      consent: { granted: 3, withdrawn: 1 },
      costsUsd: 1.5,
      audit,
      weekId: "2026-W41",
      report: { leads: [{ phone: "+971501112233" }] },
    });
    expect(history.consent).toEqual({ granted: 3, withdrawn: 1 });
    expect(history.audit).toHaveLength(50);
    expect(history.audit.some((row) => row.action === "billing.refund")).toBe(true);
    expect(history).not.toHaveProperty("report");
    expect(JSON.stringify(history)).not.toContain("+971");
    const expanded = presentWorkspaceHistory({
      consent: { granted: 0, withdrawn: 0 },
      costsUsd: 0,
      audit: [],
      weekId: "2026-W41",
      report: { week: "2026-W41" },
    }, "reports");
    expect(expanded.report).toEqual({ week: "2026-W41" });
  });

  it("suspends without clearing shadow mode, rejects an active trial, and credits without Paddle", async () => {
    const row = { shadowMode: true, shadowForced: false };
    const suspended = { ...row, ...suspendPatch() };
    expect(suspended.shadowMode).toBe(true);
    expect(suspended.shadowForced).toBe(true);
    const resumed = { ...suspended, ...resumePatch() };
    expect(resumed.shadowMode).toBe(true);
    expect(resumed.shadowForced).toBe(false);
    expect(extendTrial({ billingStatus: "active", trialEndsAt: null, days: 7, now: new Date() }).ok).toBe(false);
    expect(planUpdate("growth")).toEqual({ ok: true, data: { plan: "growth", llmMonthlyCapUsd: 60 } });
    const now = new Date("2026-10-10T00:00:00Z");
    const invoiced = invoicePlan("enterprise", "2027-10-10", now);
    expect(invoiced.ok && invoiced.data.billingStatus).toBe("active");
    expect(invoiced.ok && invoiced.data.plan).toBe("enterprise");
    expect(invoicePlan("trial", "2027-10-10", now).ok).toBe(false);
    expect(invoicePlan("growth", "2020-01-01", now).ok).toBe(false);
    expect(modePatch({ mode: "live", billingStatus: "trialing", liveSince: null, now }).ok).toBe(false);
    const live = modePatch({ mode: "live", billingStatus: "active", liveSince: null, now });
    expect(live.ok && live.data).toMatchObject({ shadowMode: false, shadowForced: false, liveSince: now });
    expect(modePatch({ mode: "shadow", billingStatus: "active", liveSince: now, now }).ok && modePatch({ mode: "shadow", billingStatus: "active", liveSince: now, now }).data).toEqual({ shadowMode: true, liveSince: null });
    const blocked = modePatch({ mode: "live", billingStatus: "active", liveSince: null, now, missing: ["whatsapp", "agent", "billing"] });
    expect(blocked).toMatchObject({ ok: false, error: "golive_blocked", missing: ["whatsapp", "agent"] });
    expect(modePatch({ mode: "live", billingStatus: "active", liveSince: null, now, missing: ["billing"] })).toMatchObject({ ok: false, error: "billing_inactive", missing: ["billing"] });
    const credit = adminCreditRow({ workspaceId: "ws_1", amountUsd: 25, reason: "goodwill", actorEmail: "finance@getsabbaq.com" });
    expect(credit.ok && credit.data.amountUsd).toBe(25);
    expect(JSON.stringify(credit)).not.toMatch(/paddle/i);
    const updates: unknown[] = [];
    const controller = new AdminWorkspacesController(
      {} as never,
      { record: async () => undefined } as never,
      {} as never,
      {
        workspace: {
          findUnique: async () => ({ id: "ws_1", shadowMode: true, billingStatus: "active", trialEndsAt: null }),
          update: async (args: { data: unknown }) => { updates.push(args.data); return args.data; },
        },
      } as never,
    );
    await expect(controller.trial({ adminActor: { email: "ops@getsabbaq.com" } } as never, "ws_1", { days: 7 })).rejects.toBeInstanceOf(BadRequestException);
    expect(isAdminKeyPath("/v1/admin/workspaces/ws_1/credits")).toBe(true);
    expect(isAdminKeyPath("/v1/admin/workspaces/ws_1/mode")).toBe(true);
    expect(updates).toEqual([]);
  });

  it("sets an invoice plan to active billing and only then allows go live", async () => {
    const audits: string[] = [];
    const row = { id: "ws_1", slug: "north", shadowMode: true, shadowForced: true, billingStatus: "trialing", trialEndsAt: null, liveSince: null as Date | null };
    const controller = new AdminWorkspacesController(
      liveDesk() as never,
      { record: async (input: { action: string }) => { audits.push(input.action); } } as never,
      {} as never,
      {
        workspace: {
          findUnique: async () => row,
          update: async (args: { data: { billingStatus?: string; shadowMode?: boolean; shadowForced?: boolean; liveSince?: Date } }) => {
            Object.assign(row, args.data);
            return row;
          },
        },
      } as never,
    );
    const actor = { adminActor: { email: "ops@getsabbaq.com" } } as never;
    await expect(controller.mode(actor, "ws_1", { mode: "live" })).rejects.toBeInstanceOf(BadRequestException);
    const set = await controller.plan(actor, "ws_1", { plan: "growth", paidUntil: "2027-10-11" });
    expect(set).toMatchObject({ billingStatus: "active", plan: "growth", paddle: false });
    const live = await controller.mode(actor, "ws_1", { mode: "live" });
    expect(live).toMatchObject({ shadowMode: false, shadowForced: false });
    expect(row.liveSince).toBeInstanceOf(Date);
    await controller.mode(actor, "ws_1", { mode: "shadow" });
    expect(row.shadowMode).toBe(true);
    expect(row.liveSince).toBeNull();
    expect(audits).toEqual(["workspace.plan", "workspace.live", "workspace.shadow"]);

    const blocked = new AdminWorkspacesController(
      liveDesk({ whatsappReady: false }) as never,
      { record: async () => undefined } as never,
      {} as never,
      {
        workspace: {
          findUnique: async () => ({ id: "ws_1", shadowMode: true, shadowForced: false, billingStatus: "active", trialEndsAt: null, liveSince: null }),
          update: async () => { throw new Error("checklist should stop the write"); },
        },
      } as never,
    );
    const refused = await blocked.mode(actor, "ws_1", { mode: "live" }).then(
      () => null,
      (error: unknown) => error,
    );
    expect(refused).toBeInstanceOf(BadRequestException);
    expect((refused as BadRequestException).getResponse()).toMatchObject({ error: "golive_blocked", missing: ["whatsapp"] });
  });

  it("resets one onboarding step without deleting agents and audits the template count", async () => {
    const reset = resetOnboarding(["profile", "whatsapp"], "whatsapp");
    expect(reset.ok && reset.data.completed).toEqual(["profile"]);
    expect(tokenReminderClear()).toEqual({ tokenReminderStage: null });
    const audits: Array<{ action: string; meta?: { count?: number } }> = [];
    const deleted: string[] = [];
    const controller = new AdminWorkspacesController(
      { syncTemplates: async () => [{ name: "hello" }, { name: "viewing" }] } as never,
      { record: async (input: { action: string; meta?: { count?: number } }) => { audits.push(input); } } as never,
      {} as never,
      {
        workspace: { findUnique: async () => ({ id: "ws_1", shadowMode: false, billingStatus: "trialing", trialEndsAt: null }) },
        onboardingState: {
          findUnique: async () => ({ completed: ["profile", "whatsapp"] }),
          update: async (args: { data: { completed: string[] } }) => args.data,
        },
        agent: { deleteMany: async () => { deleted.push("agent"); } },
        whatsAppConnection: { updateMany: async (args: { data: unknown }) => args.data },
      } as never,
    );
    const actor = { adminActor: { email: "ops@getsabbaq.com" } } as never;
    const onboarding = await controller.resetOnboardingStep(actor, "ws_1", { step: "whatsapp" });
    expect(onboarding.completed).toEqual(["profile"]);
    expect(deleted).toEqual([]);
    const synced = await controller.syncTemplates(actor, "ws_1");
    expect(synced.count).toBe(2);
    expect(audits.map((row) => row.action)).toEqual(["workspace.onboarding_reset", "whatsapp.templates_sync"]);
    expect(audits[1]?.meta?.count).toBe(2);
  });

  it("rejects a wrong slug, hides a deleted workspace, anonymises leads, and blocks that login", async () => {
    const kept = filterWorkspaces(
      [
        { id: "a", slug: "north", name: "North", plan: null, billingStatus: null, deletedAt: null },
        { id: "b", slug: "south", name: "South", plan: "growth", billingStatus: "active", deletedAt: "2026-10-01T00:00:00.000Z" },
      ],
      {},
    );
    expect(kept.map((row) => row.id)).toEqual(["a"]);
    const updates: unknown[] = [];
    const phones: string[] = [];
    const controller = new AdminWorkspacesController(
      {} as never,
      { record: async () => undefined } as never,
      {} as never,
      {
        workspace: {
          findUnique: async () => ({ id: "ws_1", slug: "north", shadowMode: false, billingStatus: "trialing", trialEndsAt: null }),
          update: async (args: { data: unknown }) => { updates.push(args.data); return args.data; },
        },
      } as never,
    );
    await expect(controller.remove({ adminActor: { email: "owner@getsabbaq.com" } } as never, "ws_1", { confirmSlug: "south" })).rejects.toBeInstanceOf(BadRequestException);
    await controller.remove({ adminActor: { email: "owner@getsabbaq.com" } } as never, "ws_1", { confirmSlug: "north" });
    expect(updates[0]).toMatchObject({ shadowForced: true });
    await controller.cancelDelete({ adminActor: { email: "owner@getsabbaq.com" } } as never, "ws_1");
    expect(updates[1]).toEqual({ deletedAt: null });
    const now = new Date("2026-10-15T00:00:00.000Z");
    const changed = await anonymiseExpiredDeletes({
      workspace: {
        findMany: async () => [{ id: "ws_1", deletedAt: new Date("2026-09-01T00:00:00.000Z") }],
        findUnique: async () => ({ deletedAt: new Date("2026-09-01T00:00:00.000Z") }),
      },
      conversation: { updateMany: async (args) => { phones.push(args.data.leadPhone); } },
    }, now);
    expect(changed).toEqual(["ws_1"]);
    expect(phones).toEqual(["deleted"]);
    expect(membershipForSession(
      { workspaceId: "ws_1", role: "owner", memberships: [{ id: "m1", workspaceId: "ws_1", role: "owner", deleted: true }] },
      { membershipId: "m1", workspaceId: "ws_1" },
    )).toBe("revoked");
    const zip = workspaceExportZip({ slug: "north", accessTokenEnc: "v2:secret" });
    expect(zip.subarray(0, 2).toString()).toBe("PK");
    expect(zip.toString()).not.toContain("v2:secret");
  });
});
