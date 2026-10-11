import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_COMPLAINT_KEYWORDS, DEFAULT_OPT_IN_EN, DEFAULT_OPT_OUT_EN, DEMO_AREAS, emptyState } from "@sabbaq/core";
import { AuthService } from "../src/modules/auth/auth.service";
import { CryptoService } from "../src/modules/crypto/crypto.service";
import { DeskController } from "../src/modules/desk/desk.controller";
import { DeskService } from "../src/modules/desk/desk.service";
import { LISTING_IMPORT_TX } from "../src/modules/listings/listing-tx";
import { GeminiService } from "../src/modules/llm/gemini";
import { OnboardingService } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import { WhatsAppService, type WhatsappContext } from "../src/modules/whatsapp/whatsapp";

const envPhone = process.env.WHATSAPP_PHONE_NUMBER_ID;
const envEmail = process.env.SUPERADMIN_EMAIL;
const envPassword = process.env.SUPERADMIN_PASSWORD;

afterEach(() => {
  if (envPhone === undefined) delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  else process.env.WHATSAPP_PHONE_NUMBER_ID = envPhone;
  if (envEmail === undefined) delete process.env.SUPERADMIN_EMAIL;
  else process.env.SUPERADMIN_EMAIL = envEmail;
  if (envPassword === undefined) delete process.env.SUPERADMIN_PASSWORD;
  else process.env.SUPERADMIN_PASSWORD = envPassword;
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENAI_API_KEY;
});

describe("workspace isolation", () => {
  it("keeps the same lead phone and listing ref apart, and reset only clears demo", async () => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const other = await desk.createWorkspace({
      name: "North Legal",
      slug: "north",
      brandName: "North Brand",
    });
    await db.workspace.update({ where: { id: String(other.id) }, data: { areas: DEMO_AREAS } });

    const csv = [
      "ref,title,community,building,purpose,bedrooms,bathrooms,sizeSqft,priceAed,furnishing,description,active",
      "SAME-1,Tower,JVC,Crest,sale,2,2,900,1500000,Furnished,A flat,true",
    ].join("\n");
    await desk.importListings(csv, { workspaceId: other.id, mode: "apply", strategy: "replace" });
    await desk.importListings(csv, { workspaceId: "demo", mode: "apply", strategy: "replace" });

    const phone = "+971551110099";
    const demoLead = await desk.ingest({ phone, text: "Hi", channel: "whatsapp", workspaceId: "demo" });
    const otherLead = await desk.ingest({ phone, text: "Hi", channel: "whatsapp", workspaceId: other.id });
    expect(demoLead?.id).toBeTruthy();
    expect(otherLead?.id).toBeTruthy();
    expect(demoLead?.id).not.toBe(otherLead?.id);
    expect(demoLead?.leadPhone).toBe(phone);
    expect(otherLead?.leadPhone).toBe(phone);

    const demoLeads = await desk.listConversations("demo");
    const otherLeads = await desk.listConversations(other.id);
    expect(demoLeads.map((row) => row.id)).toEqual([demoLead?.id]);
    expect(otherLeads.map((row) => row.id)).toEqual([otherLead?.id]);

    const demoListings = await desk.listListings("demo");
    const otherListings = await desk.listListings(other.id);
    expect(demoListings.some((row) => row.ref === "SAME-1")).toBe(true);
    expect(otherListings.map((row) => row.ref)).toEqual(["SAME-1"]);
    expect(otherListings[0]?.id).not.toBe(demoListings.find((row) => row.ref === "SAME-1")?.id);

    await expect(desk.ingest({ phone, text: "Hi", channel: "simulator", workspaceId: other.id })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(desk.resetDemo(other.id)).rejects.toBeInstanceOf(ForbiddenException);
    expect((await desk.listConversations(other.id)).map((row) => row.id)).toEqual([otherLead?.id]);

    await desk.resetDemo("demo");
    expect(await desk.listConversations("demo")).toEqual([]);
    expect((await desk.listConversations(other.id)).map((row) => row.leadPhone)).toEqual([phone]);
    expect((await desk.listListings(other.id)).map((row) => row.ref)).toEqual(["SAME-1"]);
    expect((await desk.listListings("demo")).some((row) => row.ref === "JVC-S-2-01")).toBe(true);
  });

  it("exports only that workspace's leads and keeps formula cells from executing", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    await db.agent.create({
      data: {
        id: "agent-north",
        workspaceId: other.id,
        name: "@North",
        phone: "+971501000001",
        languages: ["en"],
        areas: [],
      },
    });
    await db.conversation.create({
      data: {
        workspaceId: "demo",
        leadPhone: "+971551110001",
        leadName: "Demo Lead",
        status: "new",
        channel: "whatsapp",
        state: {},
        firstInboundAt: new Date("2026-10-08T06:00:00Z"),
      },
    });
    await db.conversation.create({
      data: {
        workspaceId: other.id,
        leadPhone: "+971551110002",
        leadName: "=cmd|'/C calc'!A0",
        status: "lost",
        channel: "whatsapp",
        state: {},
        assignedAgentId: "agent-north",
        firstInboundAt: new Date("2026-10-02T06:00:00Z"),
        createdAt: new Date("2026-10-02T06:00:00Z"),
      },
    });
    await db.conversation.create({
      data: {
        workspaceId: other.id,
        leadPhone: "+971551110003",
        leadName: "Kept",
        status: "new",
        channel: "whatsapp",
        state: {},
        firstInboundAt: new Date("2026-10-08T06:00:00Z"),
      },
    });

    const demoCsv = (await desk.exportLeads("demo")).csv;
    const otherCsv = (await desk.exportLeads(String(other.id))).csv;
    expect(demoCsv).toContain("+971551110001");
    expect(demoCsv).not.toContain("971551110002");
    expect(demoCsv).not.toContain("971551110003");
    expect(otherCsv).toContain("+971551110002");
    expect(otherCsv).not.toContain("'+971551110002");
    expect(otherCsv).toContain("'=cmd|'/C calc'!A0");
    expect(otherCsv).toContain("'@North");
    expect(otherCsv).not.toContain("971551110001");

    const lost = await desk.exportLeads(String(other.id), { status: "lost" });
    expect(lost.csv).toContain("971551110002");
    expect(lost.csv).not.toContain("971551110003");
    expect(db.lastConversationFindMany?.where).toMatchObject({
      workspaceId: other.id,
      status: "lost",
      systemThread: false,
    });
    expect(db.lastConversationFindMany?.take).toBe(50_001);
    expect(db.lastConversationFindMany?.orderBy).toEqual({ createdAt: "asc" });
    const dated = await desk.exportLeads(String(other.id), { from: "2026-10-08", to: "2026-10-08" });
    expect(dated.csv).toContain("971551110003");
    expect(dated.csv).not.toContain("971551110002");
    expect(JSON.stringify(db.lastConversationFindMany?.where)).toContain("firstInboundAt");
    const assigned = await desk.exportLeads(String(other.id), { agent: "agent-north" });
    expect(assigned.csv).toContain("971551110002");
    expect(assigned.csv).not.toContain("971551110003");
    expect(db.lastConversationFindMany?.where).toMatchObject({ assignedAgentId: "agent-north" });
    const unassigned = await desk.exportLeads(String(other.id), { agent: "unassigned" });
    expect(unassigned.csv).toContain("971551110003");
    expect(unassigned.csv).not.toContain("971551110002");
    expect(db.lastConversationFindMany?.where).toMatchObject({ assignedAgentId: null });
    await expect(desk.exportLeads(String(other.id), { status: "nope" })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("caps a lead export at 50000 rows and sets X-Export-Truncated", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    for (let i = 0; i < 50_001; i += 1) {
      db.conversations.push({
        id: `cap-${i}`,
        workspaceId: "demo",
        leadPhone: `+97155${String(i).padStart(7, "0")}`,
        leadName: "Cap",
        language: "en",
        status: "new",
        channel: "whatsapp",
        state: {},
        systemThread: false,
        isTest: false,
        createdAt: new Date("2026-10-08T06:00:00Z"),
        updatedAt: new Date("2026-10-08T06:00:00Z"),
        firstInboundAt: new Date("2026-10-08T06:00:00Z"),
        firstReplyAt: null,
        assignedAgentId: null,
      });
    }
    const exported = await desk.exportLeads("demo");
    expect(exported.truncated).toBe(true);
    expect(exported.csv.trim().split("\n")).toHaveLength(50_001);
    expect(db.lastConversationFindMany?.take).toBe(50_001);
    const headers = new Map<string, string>();
    const controller = new DeskController(desk, {} as WhatsAppService);
    await controller.exportLeads("demo", undefined, undefined, undefined, undefined, {
      setHeader(name: string, value: string) {
        headers.set(name.toLowerCase(), value);
      },
      send() {
        return undefined;
      },
    } as unknown as Parameters<DeskController["exportLeads"]>[5]);
    expect(headers.get("x-export-truncated")).toBe("true");
  });

  it("hides another workspace's lead when the session has no header or the wrong workspace", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    const lead = await desk.ingest({ phone: "+971551110088", text: "Hi", channel: "whatsapp", workspaceId: other.id });
    const id = lead?.id ?? "";
    await expect(desk.getConversation(id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(desk.getConversation(id, "demo")).rejects.toBeInstanceOf(NotFoundException);
    await expect(desk.approve(id, "missing")).rejects.toBeInstanceOf(NotFoundException);
    await expect(desk.approve(id, "missing", "ok", "demo")).rejects.toBeInstanceOf(NotFoundException);
    await expect(desk.agentAction(id, "ack")).rejects.toBeInstanceOf(NotFoundException);
    await expect(desk.agentAction(id, "ack", "demo")).rejects.toBeInstanceOf(NotFoundException);
    await expect(desk.agentReply(id, "hello")).rejects.toBeInstanceOf(NotFoundException);
    await expect(desk.agentReply(id, "hello", "demo")).rejects.toBeInstanceOf(NotFoundException);
    expect((await desk.getConversation(id, other.id)).id).toBe(id);
  });

  it("keeps manager token and cap notices off the inbox and the report", async () => {
    const db = tenantDb();
    const desk = new DeskService(
      db as unknown as PrismaService,
      {} as WhatsAppService,
      new GeminiService(),
      {
        context: async () => null,
        refreshAllTokens: async () => [
          {
            workspaceId: "demo",
            managerPhone: "+971501112233",
            brandName: "Meridian",
            health: "expiring",
          },
        ],
      } as unknown as OnboardingService,
    );
    await desk.ensureSeed();
    const lead = await desk.ingest({
      phone: "+971501112233",
      text: "Hi",
      channel: "whatsapp",
      workspaceId: "demo",
    });
    await desk.runTokenHealth();
    db.costEvent.aggregate = async () => ({ _sum: { usd: 50 } });
    await db.workspace.update({
      where: { id: "demo" },
      data: { llmMonthlyCapUsd: 1, managerPhone: "+971501112233" },
    });
    const second = await desk.ingest({
      phone: "+971509998877",
      text: "Looking in JVC",
      channel: "whatsapp",
      workspaceId: "demo",
    });
    const listed = await desk.listConversations("demo");
    expect(listed.map((row) => row.id).sort()).toEqual([lead?.id, second?.id].sort());
    expect(listed.some((row) => String(row.leadPhone).startsWith("system:"))).toBe(false);
    const stored = await db.conversation.findMany({});
    const system = stored.filter((row) => row.systemThread === true);
    expect(system).toHaveLength(1);
    expect(system[0]?.leadPhone).toBe("system:+971501112233");
    const report = await desk.metrics("demo");
    expect(report.after.leads).toBe(2);
    const demo = await db.workspace.findUnique({ where: { id: "demo" } });
    expect(demo?.llmCapNotifiedAt).toBeInstanceOf(Date);
  });

  it("creates an owner login for a workspace without making them a superadmin", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    await expect(desk.createOwner({ email: "not-an-email", password: "short", workspaceId: other.id })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    const created = await desk.createOwner({
      email: "Owner@North.example",
      password: "north-pass-1",
      workspaceId: other.id,
    });
    expect(created).toEqual({
      email: "owner@north.example",
      role: "owner",
      workspaceId: other.id,
      superadmin: false,
    });
    expect(JSON.stringify(created)).not.toContain("north-pass-1");
    const stored = db.users.find((row) => row.email === "owner@north.example") as Record<string, unknown> | undefined;
    expect(stored?.emailVerifiedAt).toBeInstanceOf(Date);
    expect(stored?.lastWorkspaceId).toBe(other.id);
    const membership = (stored?.memberships as Array<{ id: string; workspaceId: string; role: string }>)[0];
    expect(membership).toMatchObject({ workspaceId: other.id, role: "owner" });
    const session = await desk.loginUser("owner@north.example", "north-pass-1");
    expect(session).toMatchObject({ workspaceId: other.id, role: "owner", superadmin: false, membershipId: membership?.id });
    (stored?.memberships as unknown[]).push({ id: "mb_second", workspaceId: "ws-second", role: "agent" });
    stored!.lastWorkspaceId = "ws-second";
    expect(await desk.loginUser("owner@north.example", "north-pass-1")).toMatchObject({
      workspaceId: "ws-second",
      role: "agent",
      membershipId: "mb_second",
    });
    stored!.lastWorkspaceId = "ws-deleted";
    expect(await desk.loginUser("owner@north.example", "north-pass-1")).toMatchObject({ workspaceId: other.id, role: "owner" });
    await expect(
      desk.createOwner({ email: "owner@north.example", password: "north-pass-1", workspaceId: other.id }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("writes the owner membership and legal stamps in the same workspace insert", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const acceptedAt = new Date("2026-10-09T10:00:00Z");
    const row = (await desk.createWorkspace(
      { name: "Palm Homes", slug: " Palm--Homes ", brandName: "" },
      { userId: "user-9", termsVersion: "t-1", dpaVersion: "d-1", acceptedAt },
    )) as unknown as Record<string, unknown>;
    expect(row).toMatchObject({
      slug: "palm-homes",
      brandName: "Palm Homes",
      shadowMode: true,
      timezone: "Asia/Dubai",
      languages: ["en", "ar"],
      managerPhone: "",
      areas: [],
      termsAcceptedAt: acceptedAt,
      termsVersion: "t-1",
      dpaAcceptedAt: acceptedAt,
      dpaVersion: "d-1",
      memberships: { create: { userId: "user-9", role: "owner" } },
    });
    const plain = (await desk.createWorkspace({ name: "Admin Made", slug: "admin-made", brandName: "" })) as unknown as Record<string, unknown>;
    expect(plain.memberships).toBeUndefined();
    expect(plain.termsVersion).toBeUndefined();
  });

  it("refuses to go live or leave shadow mode with no areas", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    expect(other.shadowMode).toBe(true);
    await expect(desk.updateSettings({ shadowMode: false }, other.id)).rejects.toBeInstanceOf(BadRequestException);
    await expect(desk.updateSettings({ liveSince: new Date().toISOString(), shadowMode: true }, other.id)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await desk.updateSettings({ areas: DEMO_AREAS }, other.id);
    const live = await desk.updateSettings({ shadowMode: false }, other.id);
    expect(live.shadowMode).toBe(false);
    await expect(desk.updateSettings({ areas: [] }, other.id)).rejects.toBeInstanceOf(BadRequestException);
    expect((await desk.getSettings(other.id)).areas.length).toBeGreaterThan(0);
  });

  it("a product workspace leaves shadow only when the live checklist passes, and the trial stops at billing", async () => {
    process.env.PRODUCT_MODE = "1";
    try {
      const db = tenantDb();
      const desk = deskOf(db);
      await desk.ensureSeed();
      const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
      await desk.updateSettings({ areas: DEMO_AREAS }, other.id);
      const reason = async (patch: Record<string, unknown>) => {
        const error = await desk.updateSettings(patch, other.id).then(
          () => null,
          (caught: unknown) => caught,
        );
        if (!error) throw new Error("expected a rejection");
        return error as BadRequestException;
      };

      const blocked = await reason({ shadowMode: false });
      expect(blocked).toBeInstanceOf(BadRequestException);
      expect(blocked.getResponse()).toMatchObject({ code: "golive_blocked", field: "shadowMode" });
      expect((blocked.getResponse() as { missing: string[] }).missing).toEqual(
        expect.arrayContaining(["email_verified", "terms_accepted", "licence", "agent", "approver_phone", "whatsapp"]),
      );

      const now = new Date();
      Object.assign(db.workspaceRows().find((row) => row.id === other.id)!, {
        licenceNumber: "12345",
        termsAcceptedAt: now,
        dpaAcceptedAt: now,
        managerPhone: "+971500000301",
        approverPhone: "+971500000302",
      });
      await desk.createAgent({ name: "Ada", phone: "+971500000303", languages: ["en"], areas: [], isFallback: true }, other.id);
      db.connections.push({ id: "conn-north", workspaceId: other.id, phoneNumberId: "pn-north", wabaId: "w-north", tokenIsValid: true, tokenInvalid: false, tokenCheckedAt: now });
      db.users.push({ id: "user-north", email: "owner@north.test", emailVerifiedAt: now, memberships: [{ id: "mb-north", workspaceId: other.id, role: "owner" }] });

      const trial = await reason({ shadowMode: false });
      expect(trial).toBeInstanceOf(ForbiddenException);
      expect(trial.getResponse()).toMatchObject({ code: "billing_required", missing: ["billing"] });

      db.workspaceRows().find((row) => row.id === other.id)!.approverPhone = null;
      expect((await reason({ shadowMode: false })).getResponse()).toMatchObject({ code: "golive_blocked", missing: ["approver_phone"] });
      expect(await reason({ areas: [], shadowMode: false })).toBeInstanceOf(BadRequestException);
      expect((await desk.getSettings(other.id)).shadowMode).toBe(true);
      expect(db.analyticsEvents.every((row) => row.name === "onboarding_golive_blocked" && row.workspaceId === other.id)).toBe(true);
      const recorded = db.analyticsEvents.map((row) => (row.properties as { missing: string[] }).missing);
      expect(recorded).toHaveLength(3);
      expect(recorded[0]).toEqual(expect.arrayContaining(["approver_phone", "whatsapp", "billing"]));
      expect(recorded.slice(1)).toEqual([["billing"], ["approver_phone", "billing"]]);
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });

  it("clears liveSince and writes workspace.shadow when the owner returns to shadow", async () => {
    process.env.PRODUCT_MODE = "1";
    try {
      const db = tenantDb();
      const audits: Array<{ action: string; actorEmail: string; workspaceId?: string | null }> = [];
      const desk = new DeskService(
        db as unknown as PrismaService,
        {} as WhatsAppService,
        new GeminiService(),
        { context: async () => null } as unknown as OnboardingService,
        undefined,
        undefined,
        { record: async (input: { action: string; actorEmail: string; workspaceId?: string | null }) => { audits.push(input); } } as never,
      );
      await desk.ensureSeed();
      const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
      await desk.updateSettings({ areas: DEMO_AREAS }, other.id);
      const row = db.workspaceRows().find((item) => item.id === other.id)!;
      row.shadowMode = false;
      row.liveSince = new Date("2026-10-01T00:00:00Z");
      const saved = await desk.updateSettings({ shadowMode: true }, other.id, "Owner@North.test");
      expect(saved.shadowMode).toBe(true);
      expect(row.liveSince).toBeNull();
      expect(audits).toEqual([{ action: "workspace.shadow", actorEmail: "Owner@North.test", workspaceId: other.id, targetId: other.id }]);
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });

  it("saves the brokerage profile: licence digits, holidays, hours, languages", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    const saved = await desk.updateSettings(
      {
        licenceNumber: " 1234 5678 ",
        licenceDeferred: false,
        closedDates: ["2026-12-03", "2026-12-02", "2026-12-02"],
        businessHours: { sun: { open: "08:00", close: "17:00" }, sat: null },
        languages: ["ar"],
        timezone: "Europe/London",
      },
      other.id,
    );
    expect(saved.licenceNumber).toBe("12345678");
    expect(saved.closedDates).toEqual({ dates: ["2026-12-02", "2026-12-03"] });
    expect(saved.businessHours.sun).toEqual({ open: "08:00", close: "17:00" });
    expect(saved.businessHours.mon).toBeNull();
    expect(saved.languages).toEqual(["ar"]);
    expect(saved.timezone).toBe("Asia/Dubai");
    const cleared = await desk.updateSettings({ licenceNumber: "", licenceDeferred: true }, other.id);
    expect(cleared.licenceNumber).toBeNull();
    expect(cleared.licenceDeferred).toBe(true);

    await desk.updateSettings(
      {
        closedDates: {
          dates: ["2026-12-02"],
          ramadan: { from: "2026-03-01", to: "2026-03-29", open: "09:00", close: "15:00" },
        },
      },
      other.id,
    );
    const kept = await desk.updateSettings({ closedDates: ["2026-12-03"] }, other.id);
    expect(kept.closedDates).toEqual({
      dates: ["2026-12-03"],
      ramadan: { from: "2026-03-01", to: "2026-03-29", open: "09:00", close: "15:00" },
    });
  });

  it("rejects a bad profile field with a code and field and writes nothing", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    const cases: Array<[Record<string, unknown>, string, string]> = [
      [{ licenceNumber: "ORN-12" }, "invalid_licence", "licenceNumber"],
      [{ closedDates: ["2026-02-30"] }, "invalid_date", "closedDates"],
      [{ closedDates: "2026-12-02" }, "invalid_date", "closedDates"],
      [{ businessHours: { mon: { open: "18:00", close: "09:00" } } }, "invalid_hours", "businessHours.mon"],
      [{ languages: ["fr"] }, "invalid_languages", "languages"],
      [{ brokerageName: "x".repeat(121) }, "invalid_name", "brokerageName"],
      [{ tone: "pirate" }, "invalid_tone", "tone"],
      [{ doNotSay: ["x".repeat(81)] }, "invalid_do_not_say", "doNotSay"],
      [{ doNotSay: "cheap" }, "invalid_do_not_say", "doNotSay"],
      [{ faqs: [{ label: "Fees", answerEn: " ", answerAr: "" }] }, "faq_answer_required", "faqs.0"],
      [{ areas: [{ name: "  " }] }, "invalid_area", "areas.0.name"],
      [{ areas: { name: "Marina" } }, "invalid_area", "areas"],
      [{ faqs: [{ label: "Fees" }] }, "invalid_faq", "faqs.0.answerEn"],
      [{ faqs: { label: "Fees" } }, "invalid_faq", "faqs"],
    ];
    for (const [patch, code, field] of cases) {
      const error = await desk.updateSettings({ ...patch, managerName: "Should Not Save" }, other.id).catch((err: unknown) => err);
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toMatchObject({ code, field });
    }
    expect((await desk.getSettings(other.id)).managerName).not.toBe("Should Not Save");

    const malformed = await desk
      .updateSettings(
        {
          areas: [{ name: "", aliases: [1] }, { name: "Marina", aliases: "marina" }],
          faqs: [null, { label: "", answerEn: 1, answerAr: "ok", keywords: "fee" }],
          managerName: "Still Not Saved",
        },
        other.id,
      )
      .catch((err: unknown) => err);
    expect(malformed).toBeInstanceOf(BadRequestException);
    const payload = (malformed as BadRequestException).getResponse() as { code: string; errors: Array<{ field: string; code: string }> };
    expect(payload.code).toBe("invalid_area");
    expect(payload.errors.map((item) => item.field)).toEqual([
      "areas.0.name",
      "areas.0.aliases.0",
      "areas.1.aliases",
      "faqs.0",
      "faqs.1.label",
      "faqs.1.answerEn",
      "faqs.1.keywords",
    ]);
    expect(payload.errors.every((item) => item.code === "invalid_area" || item.code === "invalid_faq")).toBe(true);
    expect((await desk.getSettings(other.id)).managerName).not.toBe("Still Not Saved");

    const saved = await desk.updateSettings(
      { areas: [{ name: "Marina", aliases: null, nameAr: "  " }], faqs: [{ label: "Fees", answerEn: "Four percent.", answerAr: "", keywords: ["", "fee"] }] },
      other.id,
    );
    expect(saved.areas).toEqual([{ name: "Marina", aliases: [] }]);
    expect(saved.faqs).toEqual([{ label: "Fees", answerEn: "Four percent.", answerAr: "", keywords: ["fee"] }]);
  });

  it("saves tone and do-not-say, and has no switch for the built-in guards", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    const saved = await desk.updateSettings(
      { tone: "formal", doNotSay: [" guaranteed  returns", "Guaranteed returns", "cheap"], guardrails: { human: false }, builtInGuards: [] },
      other.id,
    );
    expect(saved.tone).toBe("formal");
    expect(saved.doNotSay).toEqual(["guaranteed returns", "cheap"]);
    expect(saved).not.toHaveProperty("guardrails");
    expect(saved).not.toHaveProperty("builtInGuards");
    const row = db.workspaceRows().find((item) => item.id === other.id) ?? {};
    expect(row).not.toHaveProperty("guardrails");
    expect(row).not.toHaveProperty("builtInGuards");
    const cleared = await desk.updateSettings({ tone: null, doNotSay: [] }, other.id);
    expect(cleared.tone).toBeNull();
    expect(cleared.doNotSay).toEqual([]);
  });

  it("counts only open leads and asks the database to group them", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    await db.conversation.create({
      data: { workspaceId: "demo", leadPhone: "+971501000001", status: "lost", assignedAgentId: "agent_layla", state: {}, channel: "whatsapp" },
    });
    await db.conversation.create({
      data: {
        workspaceId: "demo",
        leadPhone: "+971501000002",
        status: "viewing_booked",
        assignedAgentId: "agent_layla",
        state: {},
        channel: "whatsapp",
      },
    });
    await db.conversation.create({
      data: {
        workspaceId: "demo",
        leadPhone: "+971501000003",
        status: "qualified",
        assignedAgentId: "agent_layla",
        state: {},
        channel: "whatsapp",
      },
    });
    await db.conversation.create({
      data: {
        workspaceId: "demo",
        leadPhone: "system:+971500000099",
        status: "new",
        assignedAgentId: "agent_layla",
        systemThread: true,
        state: {},
        channel: "whatsapp",
      },
    });
    await db.agent.update({ where: { id: "agent_layla" }, data: { maxOpenLeads: 1 } });
    const lead = await desk.ingest({ phone: "+971501000009", text: "2 bed in JVC to buy", channel: "whatsapp", workspaceId: "demo" });
    expect(db.lastGroupBy?.by).toEqual(["assignedAgentId"]);
    expect(db.lastGroupBy?.where?.status?.in?.slice().sort()).toEqual(["handed_off", "new", "qualified", "qualifying"]);
    expect(db.lastGroupBy?.where?.systemThread).toBe(false);
    expect(db.lastGroupBy?.where?.workspaceId).toBe("demo");
    expect(lead?.state.agentId).not.toBe("agent_layla");
  });

  it("scopes the service-window lookup to the workspace", async () => {
    const db = tenantDb();
    const desk = new DeskService(
      db as unknown as PrismaService,
      {} as WhatsAppService,
      new GeminiService(),
      {
        context: async () => null,
        refreshAllTokens: async () => [
          { workspaceId: "demo", managerPhone: "+971501112233", brandName: "Meridian", health: "expiring" },
        ],
      } as unknown as OnboardingService,
    );
    await desk.ensureSeed();
    await desk.runTokenHealth();
    const scoped = db.messageQueries.find((query) => query.where?.conversation?.workspaceId);
    expect(scoped?.where).toMatchObject({
      phone: "+971501112233",
      direction: "in",
      conversation: { workspaceId: "demo" },
    });
  });

  it("gives a listing import a 60 second transaction", async () => {
    const db = tenantDb();
    const seen: unknown[] = [];
    const original = db.$transaction.bind(db);
    db.$transaction = async (fn: (tx: unknown) => Promise<unknown>, options?: unknown) => {
      seen.push(options);
      return original(fn);
    };
    const desk = deskOf(db);
    await desk.ensureSeed();
    const csv = [
      "ref,title,community,building,purpose,bedrooms,bathrooms,sizeSqft,priceAed,furnishing,description,active",
      "TX-1,Tower,JVC,Crest,sale,2,2,900,1500000,Furnished,A flat,true",
    ].join("\n");
    await desk.importListings(csv, { workspaceId: "demo", mode: "apply", strategy: "replace" });
    expect(seen).toEqual([LISTING_IMPORT_TX]);
    expect(LISTING_IMPORT_TX.timeout).toBe(60_000);
  });

  it("requires an explicit confirm after the agent dry run", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const csv = "name,phone,languages,areas\nNora,+971501234567,en,JVC\n";
    const dry = await desk.importAgents(csv, { workspaceId: "demo", mode: "dry-run" });
    expect(dry.valid).toBe(true);
    expect(dry.toCreate).toEqual(["+971501234567"]);
    await expect(desk.importAgents(csv, { workspaceId: "demo", mode: "apply" })).rejects.toBeInstanceOf(BadRequestException);
    const applied = await desk.importAgents(csv, { workspaceId: "demo", mode: "apply", confirm: true });
    expect(applied.imported).toBe(1);
    const agents = await desk.listAgents("demo");
    expect(agents.some((agent) => agent.phone === "+971501234567")).toBe(true);
    const roster = [
      "name,whatsapp,languages,communities,gender,active,brn",
      "Lina,+971509990001,en;ar,JVC;marina,female,true,BRN-9",
    ].join("\n");
    const imported = await desk.importAgents(roster, { workspaceId: "demo", mode: "apply", confirm: true });
    expect(imported.imported).toBe(1);
    const lina = (await desk.listAgents("demo")).find((agent) => agent.phone === "+971509990001");
    expect(lina?.brn).toBe("BRN-9");
    expect(lina?.areas).toEqual(["JVC", "Dubai Marina"]);
    expect(lina?.active).toBe(true);
  });

  it("keeps one fallback, rejects a repeated phone, and stores specialities", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    await desk.updateSettings({ areas: DEMO_AREAS }, other.id);
    const first = await desk.createAgent(
      { name: "Ada", phone: "+971500000101", languages: ["en"], areas: ["JVC"], isFallback: true, specialities: ["Off Plan", "rent"] },
      other.id,
    );
    expect(first.specialities).toEqual(["off-plan", "rent"]);
    const second = await desk.createAgent({ name: "Bea", phone: "+971500000102", languages: ["ar"], areas: [], isFallback: true }, other.id);
    let roster = await desk.listAgents(other.id);
    expect(roster.filter((agent) => agent.isFallback).map((agent) => agent.id)).toEqual([second.id]);
    await desk.updateAgent(first.id, { isFallback: true }, other.id);
    roster = await desk.listAgents(other.id);
    expect(roster.filter((agent) => agent.isFallback).map((agent) => agent.id)).toEqual([first.id]);
    const repeat = await desk
      .createAgent({ name: "Cy", phone: "+971 50 000 0101", languages: ["en"], areas: [] }, other.id)
      .catch((error: unknown) => error);
    expect(repeat).toBeInstanceOf(ConflictException);
    expect((repeat as ConflictException).getResponse()).toMatchObject({ code: "duplicate_phone", field: "phone" });
    const moved = await desk.updateAgent(second.id, { phone: "+971500000101" }, other.id).catch((error: unknown) => error);
    expect(moved).toBeInstanceOf(ConflictException);
    for (const [input, code] of [
      [{ name: " ", phone: "+971500000109", languages: ["en"], areas: [] }, "invalid_name"],
      [{ name: "Dee", phone: "12", languages: ["en"], areas: [] }, "invalid_phone"],
      [{ name: "Dee", phone: "+971500000109", languages: [], areas: [] }, "invalid_languages"],
      [{ name: "Dee", phone: "+971500000109", languages: ["en"], areas: [], specialities: ["x"] }, "invalid_specialities"],
    ] as const) {
      const error = await desk.createAgent(input as never, other.id).catch((err: unknown) => err);
      expect((error as BadRequestException).getResponse()).toMatchObject({ code });
    }
  });

  it("caps active agents at the trial number in product mode", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    process.env.PRODUCT_MODE = "1";
    try {
      for (let i = 1; i <= 5; i += 1) {
        await desk.createAgent({ name: `Agent ${i}`, phone: `+97150000020${i}`, languages: ["en"], areas: [] }, other.id);
      }
      const sixth = await desk
        .createAgent({ name: "Agent 6", phone: "+971500000206", languages: ["en"], areas: [] }, other.id)
        .catch((error: unknown) => error);
      expect((sixth as HttpException).getStatus()).toBe(402);
      expect((sixth as HttpException).getResponse()).toMatchObject({ code: "plan_limit", limit: 5 });
      const parked = await desk.createAgent({ name: "Parked", phone: "+971500000207", languages: ["en"], areas: [], active: false }, other.id);
      const wake = await desk.updateAgent(parked.id, { active: true }, other.id).catch((error: unknown) => error);
      expect((wake as HttpException).getStatus()).toBe(402);
      const csv = "name,phone,languages,areas\nNew One,+971500000208,en,\n";
      const dry = await desk.importAgents(csv, { workspaceId: other.id, mode: "dry-run" });
      expect(dry).toMatchObject({ valid: true, limit: 5, activeAfter: 6, overLimit: true });
      const apply = await desk.importAgents(csv, { workspaceId: other.id, mode: "apply", confirm: true }).catch((error: unknown) => error);
      expect((apply as HttpException).getStatus()).toBe(402);
      expect((await desk.listAgents(other.id)).length).toBe(6);
      const update = "name,phone,languages,areas\nAgent One,+971500000201,ar,\n";
      expect((await desk.importAgents(update, { workspaceId: other.id, mode: "apply", confirm: true })).imported).toBe(1);
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });

  it("rejects a manager or approver phone WhatsApp cannot reach", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    const error = await desk.updateSettings({ approverPhone: "12345" }, other.id).catch((err: unknown) => err);
    expect((error as BadRequestException).getResponse()).toMatchObject({ code: "invalid_phone", field: "approverPhone" });
    const saved = await desk.updateSettings({ managerPhone: "050 000 0099", approverPhone: "" }, other.id);
    expect(saved.managerPhone).toBe("+971500000099");
  });

  it("clears a delivery warning after a later successful send", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const conversation = await db.conversation.create({
      data: { workspaceId: "demo", leadPhone: "+971501000111", status: "new", state: {}, channel: "whatsapp" },
    });
    const outbound = {
      conversationId: conversation.id,
      audience: "lead",
      phone: "+971501000111",
      direction: "out",
      body: "Hello",
      kind: "text",
    };
    await db.message.create({
      data: { ...outbound, status: "failed", meta: { reason: "meta_1" }, createdAt: new Date("2026-10-08T01:00:00Z") },
    });
    await db.message.create({
      data: { ...outbound, status: "sent", createdAt: new Date("2026-10-08T02:00:00Z") },
    });
    const cleared = await desk.listConversations("demo");
    expect(cleared.find((row) => row.id === conversation.id)?.deliveryWarning).toBeNull();
    await db.message.create({
      data: {
        ...outbound,
        status: "not_sent",
        meta: { reason: "window_closed_no_template" },
        createdAt: new Date("2026-10-08T03:00:00Z"),
      },
    });
    const warned = await desk.listConversations("demo");
    expect(warned.find((row) => row.id === conversation.id)?.deliveryWarning).toEqual({
      status: "not_sent",
      reason: "window_closed_no_template",
    });
  });

  it("resets the demo inside one transaction", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    await desk.ingest({ phone: "+971501000222", text: "Hi", channel: "whatsapp", workspaceId: "demo" });
    let calls = 0;
    const original = db.$transaction.bind(db);
    db.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => {
      calls += 1;
      return original(fn);
    };
    await desk.resetDemo("demo");
    expect(calls).toBe(1);
    expect(await desk.listConversations("demo")).toEqual([]);
    expect((await desk.listListings("demo")).some((row) => row.ref === "JVC-S-2-01")).toBe(true);
  });

  it("does not rehash the superadmin password on a later boot", async () => {
    process.env.SUPERADMIN_EMAIL = "root@example.com";
    process.env.SUPERADMIN_PASSWORD = "super-secret-1";
    const db = tenantDb();
    const desk = deskOf(db);
    await db.user.create({
      data: { email: "root@example.com", passwordHash: "stored-hash", role: "agent", superadmin: false, workspaceId: "demo" },
    });
    await desk.ensureSeed();
    const promoted = await db.user.findUnique({ where: { email: "root@example.com" } });
    expect(promoted?.passwordHash).toBe("stored-hash");
    expect(promoted?.superadmin).toBe(true);
    expect(promoted?.role).toBe("owner");

    const fresh = tenantDb();
    const again = deskOf(fresh);
    await again.ensureSeed();
    const first = (await fresh.user.findUnique({ where: { email: "root@example.com" } }))?.passwordHash;
    await again.ensureSeed();
    const second = (await fresh.user.findUnique({ where: { email: "root@example.com" } }))?.passwordHash;
    expect(second).toBe(first);
    expect(first).not.toBe("stored-hash");
    expect(await again.loginUser("root@example.com", "super-secret-1")).toMatchObject({ superadmin: true });
  });

  it("routes webhooks by phone number id and drops unknown ids", async () => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    const db = tenantDb();
    const desk = deskOf(db);
    const notes: string[] = [];
    const log = (desk as unknown as { log: { debug: (message: unknown) => void } }).log;
    log.debug = (message) => notes.push(String(message));
    await desk.ensureSeed();
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    db.connections.push(
      { phoneNumberId: "pn-demo", workspaceId: "demo", wabaId: "w-demo" },
      { phoneNumberId: "pn-north", workspaceId: other.id, wabaId: "w-north" },
    );

    expect(await desk.workspaceForWebhook("pn-demo")).toBe("demo");
    expect(await desk.workspaceForWebhook("pn-north")).toBe(other.id);
    expect(await desk.workspaceForWebhook("pn-north", "demo")).toBeNull();
    expect(await desk.workspaceForWebhook("pn-north", "north")).toBe(other.id);
    expect(await desk.workspaceForWebhook("pn-missing")).toBeNull();
    expect(notes.join("\n")).not.toContain("pn-missing");

    process.env.WHATSAPP_PHONE_NUMBER_ID = "pn-env";
    expect(await desk.workspaceForWebhook("pn-env")).toBe("demo");
    expect(await desk.workspaceForWebhook("pn-env", "north")).toBeNull();
    expect(await desk.workspaceForWebhook("pn-env", "demo")).toBe("demo");
  });

  it("keeps a retried non-demo message and the rest of the batch", async () => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    const phone = "+971551110091";
    const first = await desk.ingest({
      phone,
      text: "Hi",
      channel: "whatsapp",
      workspaceId: String(other.id),
      waMessageId: "wamid.1",
    });
    const retried = await desk.ingest({
      phone,
      text: "Hi",
      channel: "whatsapp",
      workspaceId: String(other.id),
      waMessageId: "wamid.1",
    });
    expect(retried?.id).toBe(first?.id);

    const seen: string[] = [];
    const warnings: string[] = [];
    const controller = new DeskController(
      {
        workspaceForWebhook: async () => String(other.id),
        ingest: async (input: { waMessageId?: string }) => {
          seen.push(input.waMessageId ?? "");
          if (input.waMessageId === "wamid.1") throw new Error("Lead not found");
        },
      } as unknown as DeskService,
      { signatureOk: () => true } as unknown as WhatsAppService,
    );
    (controller as unknown as { log: { warn: (message: string) => void } }).log = {
      warn: (message) => warnings.push(message),
    };
    const res = { status: () => res, json: () => res, send: () => res };
    await (
      controller as unknown as {
        receiveWebhook: (req: { rawBody: Buffer; body: unknown }, signature: string, response: typeof res) => Promise<void>;
      }
    ).receiveWebhook(
      {
        rawBody: Buffer.from("{}"),
        body: {
          entry: [
            {
              changes: [
                {
                  field: "messages",
                  value: {
                    metadata: { phone_number_id: "pn-north" },
                    messages: [
                      { from: "971551110091", id: "wamid.1", text: { body: "Hi" } },
                      { from: "971551110092", id: "wamid.2", text: { body: "Hello" } },
                    ],
                  },
                },
              ],
            },
          ],
        },
      },
      "sig",
      res,
    );
    expect(seen).toEqual(["wamid.1", "wamid.2"]);
    expect(warnings).toEqual(["Webhook event failed: Lead not found"]);
  });

  it("sends confirm, decline, agent reply, and voice fallback on the lead's own number", async () => {
    const previousToken = process.env.WHATSAPP_TOKEN;
    const previousPhone = process.env.WHATSAPP_PHONE_NUMBER_ID;
    const previousKey = process.env.DATA_ENCRYPTION_KEY;
    process.env.WHATSAPP_TOKEN = "env-token";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "pn-env";
    process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      const db = tenantDb();
      const crypto = new CryptoService();
      const used: string[] = [];
      const whatsapp = new WhatsAppService();
      whatsapp.sendOutbound = async (ctx: WhatsappContext) => {
        used.push(ctx.phoneNumberId);
        return "wa-test";
      };
      whatsapp.download = async (ctx: WhatsappContext) => {
        used.push(ctx.phoneNumberId);
        return { buffer: Buffer.from("audio"), mimeType: "audio/ogg" };
      };
      const onboarding = new OnboardingService(db as unknown as PrismaService, crypto, whatsapp);
      const asked: string[] = [];
      const readContext = onboarding.context.bind(onboarding);
      onboarding.context = async (workspaceId: string) => {
        asked.push(workspaceId);
        return readContext(workspaceId);
      };
      const llm = new GeminiService();
      llm.transcribe = async () => ({ text: "", usage: null });
      const desk = new DeskService(db as unknown as PrismaService, whatsapp, llm, onboarding);
      await desk.ensureSeed();
      const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
      db.connections.push({
        id: "conn-demo",
        settingsId: 1,
        workspaceId: "demo",
        phoneNumberId: "pn-demo",
        wabaId: "w-demo",
        accessTokenEnc: crypto.encrypt("demo-token"),
      });
      expect(await onboarding.context(String(other.id))).toBeNull();
      expect((await onboarding.context("demo"))?.phoneNumberId).toBe("pn-demo");
      db.connections.push({
        id: "conn-north",
        workspaceId: other.id,
        phoneNumberId: "pn-north",
        wabaId: "w-north",
        accessTokenEnc: crypto.encrypt("north-token"),
      });
      expect((await onboarding.context(String(other.id)))?.phoneNumberId).toBe("pn-north");

      await desk.updateSettings({ areas: DEMO_AREAS, shadowMode: false }, String(other.id));
      db.message.findFirst = async () => ({ createdAt: new Date(), audience: "lead", direction: "in" });
      const viewing = {
        ...emptyState(),
        viewing: { slotId: "tomorrow-10", labelEn: "Tomorrow 10:00", labelAr: "غداً ١٠:٠٠", status: "pending" as const },
      };
      const confirmed = await db.conversation.create({
        data: {
          workspaceId: other.id,
          leadPhone: "+971551110071",
          channel: "whatsapp",
          status: "qualified",
          state: viewing,
        },
      });
      const declined = await db.conversation.create({
        data: {
          workspaceId: other.id,
          leadPhone: "+971551110072",
          channel: "whatsapp",
          status: "qualified",
          state: viewing,
        },
      });
      const replied = await db.conversation.create({
        data: {
          workspaceId: other.id,
          leadPhone: "+971551110073",
          channel: "whatsapp",
          status: "qualifying",
          state: emptyState(),
        },
      });
      asked.length = 0;
      used.length = 0;
      await desk.agentAction(String(confirmed.id), "confirm", String(other.id));
      await desk.agentAction(String(declined.id), "decline", String(other.id));
      await desk.agentReply(String(replied.id), "See you then", String(other.id));
      await desk.ingest({
        phone: "+971551110074",
        mediaId: "media-1",
        channel: "whatsapp",
        workspaceId: String(other.id),
      });
      expect(used.length).toBeGreaterThanOrEqual(4);
      expect(new Set(used)).toEqual(new Set(["pn-north"]));
      expect(asked.every((id) => id === other.id)).toBe(true);
    } finally {
      if (previousToken === undefined) delete process.env.WHATSAPP_TOKEN;
      else process.env.WHATSAPP_TOKEN = previousToken;
      if (previousPhone === undefined) delete process.env.WHATSAPP_PHONE_NUMBER_ID;
      else process.env.WHATSAPP_PHONE_NUMBER_ID = previousPhone;
      if (previousKey === undefined) delete process.env.DATA_ENCRYPTION_KEY;
      else process.env.DATA_ENCRYPTION_KEY = previousKey;
    }
  });

  it("logs a superadmin in with the hashed password and rejects a wrong one", async () => {
    process.env.SUPERADMIN_EMAIL = "owner@example.com";
    process.env.SUPERADMIN_PASSWORD = "unit-password";
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const user = await desk.loginUser("Owner@Example.com", "unit-password");
    expect(user).toMatchObject({ workspaceId: "demo", superadmin: true, role: "owner", email: "owner@example.com", membershipId: null });
    expect(await desk.loginUser("owner@example.com", "nope")).toBeNull();
    expect(JSON.stringify(db.users)).not.toContain("unit-password");
  });

  it("previews an unknown community without writing listings", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const before = (await desk.listListings("demo")).map((row) => row.ref);
    const csv = [
      "ref,title,community,building,purpose,bedrooms,bathrooms,sizeSqft,priceAed,furnishing,description,active",
      "X-1,Flat,Nowhere,Tower,sale,1,1,500,100000,Furnished,x,true",
    ].join("\n");
    const preview = await desk.importListings(csv, { workspaceId: "demo", mode: "dry-run", strategy: "replace" });
    expect(preview.valid).toBe(false);
    expect(preview.errors[0]?.message).toBe("unknown community Nowhere — add it to areas or fix the row");
    expect((await desk.listListings("demo")).map((row) => row.ref)).toEqual(before);
  });
});

describe("report recipients", () => {
  it("stores who should receive the weekly CSV and does not require a send", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const saved = await desk.updateSettings(
      {
        reportRecipients: [
          { name: "Hana", contact: "hana@example.com", weekday: 1, time: "09:00" },
          { name: "Bad", contact: "x", weekday: 1, time: "morning" },
        ],
      },
      "demo",
    );
    expect(saved.reportRecipients).toEqual([{ name: "Hana", contact: "hana@example.com", weekday: 1, time: "09:00" }]);
  });
});

describe("consent ledger and disclosure", () => {
  it("records service consent once, blocks further sends, and keeps another workspace's rows out", async () => {
    delete process.env.PRODUCT_MODE;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const north = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    const hello = await desk.ingest({ phone: "+971501006030", text: "Hi", channel: "whatsapp", workspaceId: "demo" });
    const greeting = (hello?.messages ?? []).find((message) => message.direction === "out")?.body ?? "";
    expect(greeting).not.toContain("AI assistant");
    expect(db.consentEvents).toEqual([]);

    const again = await desk.ingest({ phone: "+971501006030", text: "A villa", channel: "whatsapp", workspaceId: "demo" });
    expect((again?.messages ?? []).filter((message) => message.direction === "out").at(-1)?.body ?? "").not.toContain("AI assistant");
    expect(db.consentEvents).toEqual([]);

    const stopped = await desk.ingest({ phone: "+971501006030", text: "  STOP  ", channel: "whatsapp", workspaceId: "demo" });
    expect(stopped?.state.optedOut).toBe(true);
    const quiet = await desk.ingest({ phone: "+971501006030", text: "Are you there?", channel: "whatsapp", workspaceId: "demo" });
    expect((quiet?.messages ?? []).filter((message) => message.direction === "out")).toHaveLength(
      (stopped?.messages ?? []).filter((message) => message.direction === "out").length,
    );
    const started = await desk.ingest({ phone: "+971501006030", text: "START", channel: "whatsapp", workspaceId: "demo" });
    expect(started?.state.optedOut).toBe(false);

    const arabic = await desk.ingest({ phone: "+971501006031", text: "توقف", channel: "whatsapp", workspaceId: "demo" });
    expect(arabic?.state.optedOut).toBe(true);
    expect(arabic?.state.language).toBe("ar");
    expect((arabic?.messages ?? []).filter((message) => message.direction === "out").at(-1)?.body).toContain("لن نرسل");
    const button = await desk.ingest({
      phone: "+971501006032",
      text: "Stop promotions",
      buttonPayload: "Stop promotions",
      channel: "whatsapp",
      workspaceId: String(north.id),
    });
    expect(button?.state.optedOut).toBe(true);
    expect(db.consentEvents).toEqual([]);

    const marketed = await desk.ingest({
      phone: "+971501006033",
      text: "Yes",
      selectionId: "consent:marketing",
      channel: "whatsapp",
      workspaceId: "demo",
    });
    expect(marketed?.state.optedOut).not.toBe(true);
    expect(db.consentEvents).toEqual([]);

    const demoCsv = await desk.exportConsent("demo");
    expect(demoCsv.csv).not.toContain("+971501006030");
    expect(demoCsv.csv).not.toContain("+971501006032");
    await desk.updateSettings({ disclosureEn: "Hello from {brand}." }, "demo");
    expect((await desk.getSettings("demo")).disclosureEn).toBe("Hello from {brand}.");
  });

  it("discloses on the first product reply and again after 30 days, including shadow drafts", async () => {
    process.env.PRODUCT_MODE = "1";
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      const db = tenantDb();
      const desk = deskOf(db);
      await desk.ensureSeed();
      const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
      const workspaceId = String(other.id);
      const phone = "+971501006040";
      const first = await desk.ingest({ phone, text: "Hi", channel: "whatsapp", workspaceId });
      const firstOut = (first?.messages ?? []).find((message) => message.direction === "out");
      expect(firstOut?.status).toBe("draft");
      expect(String(firstOut?.body)).toContain("AI assistant");
      expect(String(firstOut?.body)).toContain("North Brand");

      const soon = await desk.ingest({ phone, text: "Buy", channel: "whatsapp", workspaceId });
      const soonOut = (soon?.messages ?? []).filter((message) => message.direction === "out");
      expect(soonOut.filter((message) => String(message.body).includes("AI assistant"))).toHaveLength(1);

      const row = db.conversations.find((item) => item.leadPhone === phone);
      if (row) row.updatedAt = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
      const later = await desk.ingest({ phone, text: "Still looking", channel: "whatsapp", workspaceId });
      const laterOut = (later?.messages ?? []).filter((message) => message.direction === "out");
      expect(laterOut.filter((message) => String(message.body).includes("AI assistant")).length).toBeGreaterThan(1);

      const arabic = await desk.ingest({
        phone: "+971501006041",
        text: "مرحبا أريد شقة في دبي",
        channel: "whatsapp",
        workspaceId,
      });
      expect(arabic?.state.language).toBe("ar");
      expect((arabic?.messages ?? []).find((message) => message.direction === "out")?.body).toContain("المساعد الذكي");
      expect(first?.state.disclosedAt).toBeTruthy();
      expect(db.consentEvents.filter((row) => row.purpose === "service" && row.action === "granted").length).toBeGreaterThan(0);
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });

  it("records consent only in product mode and keeps each workspace's rows to itself", async () => {
    process.env.PRODUCT_MODE = "1";
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      const db = tenantDb();
      const desk = deskOf(db);
      await desk.ensureSeed();
      const north = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
      const south = await desk.createWorkspace({ name: "South Legal", slug: "south", brandName: "South Brand" });
      await desk.ingest({ phone: "+971501006070", text: "Hi", channel: "whatsapp", workspaceId: String(north.id) });
      await desk.ingest({ phone: "+971501006070", text: "A villa", channel: "whatsapp", workspaceId: String(north.id) });
      expect(db.consentEvents.filter((row) => row.purpose === "service" && row.action === "granted")).toHaveLength(1);
      expect(db.consentEvents.filter((row) => row.purpose === "marketing")).toHaveLength(0);
      await desk.ingest({ phone: "+971501006070", text: "STOP", channel: "whatsapp", workspaceId: String(north.id) });
      await desk.ingest({
        phone: "+971501006071",
        text: "Yes",
        selectionId: "consent:marketing",
        channel: "whatsapp",
        workspaceId: String(north.id),
      });
      await desk.ingest({
        phone: "+971501006072",
        text: "Stop promotions",
        buttonPayload: "Stop promotions",
        channel: "whatsapp",
        workspaceId: String(south.id),
      });
      expect(db.consentEvents.filter((row) => row.workspaceId === north.id).map((row) => row.source).sort()).toEqual([
        "explicit",
        "keyword",
        "whatsapp",
        "whatsapp",
      ]);
      expect(db.consentEvents.filter((row) => row.workspaceId === south.id).map((row) => row.source)).toEqual(["whatsapp", "button"]);
      const northCsv = await desk.exportConsent(String(north.id));
      expect(northCsv.csv).toContain("+971501006070");
      expect(northCsv.csv).not.toContain("+971501006072");
      const southCsv = await desk.exportConsent(String(south.id));
      expect(southCsv.csv).toContain("+971501006072");
      expect(southCsv.csv).not.toContain("+971501006070");
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });

  it("keeps the exact disclosure after polish, including listings, lost replies, and the 30-day line", async () => {
    process.env.PRODUCT_MODE = "1";
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    const line = "You're chatting with North Brand's AI assistant; an agent can take over anytime.";
    try {
      const db = tenantDb();
      const llm = new GeminiService();
      llm.polish = async () => ({ text: "REWRITTEN_PITCH", usage: null });
      const desk = new DeskService(db as unknown as PrismaService, {} as WhatsAppService, llm, {
        context: async () => null,
      } as unknown as OnboardingService);
      await desk.ensureSeed();
      const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
      const workspaceId = String(other.id);
      await db.listing.create({
        data: {
          workspaceId,
          ref: "JVC-S-2-01",
          title: "2BR apartment",
          community: "JVC",
          building: "Palm Vista Tower",
          purpose: "sale",
          bedrooms: 2,
          bathrooms: 2,
          sizeSqft: 1180,
          priceAed: 1_150_000,
          furnishing: "Furnished",
          description: "Fictional 2-bedroom in Palm Vista Tower.",
        },
      });
      await desk.updateSettings(
        {
          questionSteps: [
            { id: "intent", enabled: false },
            { id: "budget", enabled: false },
            { id: "area", enabled: false },
            { id: "bedrooms", enabled: false },
            { id: "timeline", enabled: false },
            { id: "financing", enabled: false },
            { id: "purpose", enabled: false },
          ],
        },
        workspaceId,
      );

      const listed = await desk.ingest({ phone: "+971501006080", text: "Hi", channel: "whatsapp", workspaceId });
      const listedOut = (listed?.messages ?? []).find((message) => message.direction === "out");
      expect(listedOut?.status).toBe("draft");
      expect(String(listedOut?.body).startsWith(line)).toBe(true);
      expect(String(listedOut?.body)).toContain("REWRITTEN_PITCH");
      expect(String(listedOut?.body)).not.toContain("Palm Vista");
      expect(listed?.state.disclosedAt).toBeTruthy();

      const row = db.conversations.find((item) => item.leadPhone === "+971501006080");
      if (row) row.updatedAt = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
      const later = await desk.ingest({ phone: "+971501006080", text: "Still looking", channel: "whatsapp", workspaceId });
      const laterOut = (later?.messages ?? []).filter((message) => message.direction === "out");
      expect(laterOut.filter((message) => String(message.body).startsWith(line)).length).toBeGreaterThan(1);

      const lost = await desk.ingest({ phone: "+971501006081", text: "not interested", channel: "whatsapp", workspaceId });
      const lostOut = (lost?.messages ?? []).find((message) => message.direction === "out");
      expect(String(lostOut?.body).startsWith(line)).toBe(true);
      expect(String(lostOut?.body)).toContain("REWRITTEN_PITCH");
      expect(String(lostOut?.body)).not.toContain("I'll stop here");
      expect(lost?.state.disclosedAt).toBeTruthy();
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });

  it("puts the disclosure back when the link guard replaces the carrier, and does not stamp it otherwise", async () => {
    process.env.PRODUCT_MODE = "1";
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    const line = "You're chatting with North Brand's AI assistant; an agent can take over anytime.";
    const fixed = "I can't send a link I don't have.";
    try {
      const db = tenantDb();
      const llm = new GeminiService();
      llm.polish = async () => ({ text: "See the brochure [Listing Link]", usage: null });
      const desk = new DeskService(db as unknown as PrismaService, {} as WhatsAppService, llm, {
        context: async () => null,
      } as unknown as OnboardingService);
      await desk.ensureSeed();
      const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
      const workspaceId = String(other.id);
      await db.listing.create({
        data: {
          workspaceId,
          ref: "JVC-S-2-01",
          title: "2BR apartment",
          community: "JVC",
          building: "Palm Vista Tower",
          purpose: "sale",
          bedrooms: 2,
          bathrooms: 2,
          sizeSqft: 1180,
          priceAed: 1_150_000,
          furnishing: "Furnished",
          description: "Fictional 2-bedroom in Palm Vista Tower.",
        },
      });
      await desk.updateSettings(
        {
          questionSteps: [
            { id: "intent", enabled: false },
            { id: "budget", enabled: false },
            { id: "area", enabled: false },
            { id: "bedrooms", enabled: false },
            { id: "timeline", enabled: false },
            { id: "financing", enabled: false },
            { id: "purpose", enabled: false },
          ],
        },
        workspaceId,
      );
      const listed = await desk.ingest({ phone: "+971501006082", text: "Hi", channel: "whatsapp", workspaceId });
      const listedOut = (listed?.messages ?? []).find((message) => message.direction === "out");
      expect(String(listedOut?.body).startsWith(line)).toBe(true);
      expect(String(listedOut?.body)).toContain(fixed);
      expect(String(listedOut?.body)).not.toContain("[Listing Link]");
      expect(listed?.state.disclosedAt).toBeTruthy();
      const stamped = listed?.state.disclosedAt;

      const again = await desk.ingest({ phone: "+971501006082", text: "Any update on that?", channel: "whatsapp", workspaceId });
      const later = (again?.messages ?? []).filter((message) => message.audience === "lead" && message.direction === "out").at(-1);
      expect(String(later?.body)).toContain(fixed);
      expect(String(later?.body)).not.toContain(line);
      expect(again?.state.disclosedAt).toBe(stamped);
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });

  it("does not mark the lead disclosed when the send fails", async () => {
    process.env.PRODUCT_MODE = "1";
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    const line = "You're chatting with North Brand's AI assistant; an agent can take over anytime.";
    try {
      const db = tenantDb();
      const sent: string[] = [];
      const whatsapp = new WhatsAppService();
      whatsapp.sendOutbound = async () => {
        throw new Error("send failed");
      };
      const onboarding = {
        context: async () => ({ brokerageId: "north", phoneNumberId: "pn-north", accessToken: "token", label: "North" }),
        approvedTemplate: async () => false,
        markTokenInvalid: async () => undefined,
      } as unknown as OnboardingService;
      const desk = new DeskService(db as unknown as PrismaService, whatsapp, new GeminiService(), onboarding);
      await desk.ensureSeed();
      const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
      const workspaceId = String(other.id);
      const now = new Date();
      Object.assign(db.workspaceRows().find((row) => row.id === other.id)!, {
        licenceNumber: "12345",
        termsAcceptedAt: now,
        dpaAcceptedAt: now,
        managerPhone: "+971500000301",
        approverPhone: "+971500000302",
        billingStatus: "active",
      });
      await desk.createAgent({ name: "Ada", phone: "+971500000303", languages: ["en"], areas: [], isFallback: true }, other.id);
      db.connections.push({ id: "conn-north", workspaceId: other.id, phoneNumberId: "pn-north", wabaId: "w-north", tokenIsValid: true, tokenInvalid: false, tokenCheckedAt: now });
      db.users.push({ id: "user-north", email: "owner@north.test", emailVerifiedAt: now, memberships: [{ id: "mb-north", workspaceId: other.id, role: "owner" }] });
      await desk.updateSettings({ areas: DEMO_AREAS }, workspaceId);
      await desk.updateSettings({ shadowMode: false }, workspaceId);
      db.message.findFirst = async () => ({ createdAt: new Date() });
      const failed = await desk.ingest({ phone: "+971501006090", text: "Hi", channel: "whatsapp", workspaceId });
      const failedOut = (failed?.messages ?? []).find((message) => message.direction === "out");
      expect(failedOut?.status).toBe("not_sent");
      expect(String(failedOut?.body)).toContain(line);
      expect(failed?.state.disclosedAt).toBeFalsy();
      expect(sent).toEqual([]);

      whatsapp.sendOutbound = async (_ctx, _phone, outbound) => {
        sent.push(outbound.text);
        return "wa-out";
      };
      const retried = await desk.ingest({ phone: "+971501006090", text: "Buy", channel: "whatsapp", workspaceId });
      const retriedOut = (retried?.messages ?? []).filter((message) => message.direction === "out").at(-1);
      expect(retriedOut?.status).toBe("sent");
      expect(String(retriedOut?.body).startsWith(line)).toBe(true);
      expect(retried?.state.disclosedAt).toBeTruthy();
      expect(sent[0]?.startsWith(line)).toBe(true);
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });

  it("rejects a product disclosure that does not say it is AI", async () => {
    process.env.PRODUCT_MODE = "1";
    try {
      const db = tenantDb();
      const desk = deskOf(db);
      await desk.ensureSeed();
      const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
      const workspaceId = String(other.id);
      await expect(desk.updateSettings({ disclosureEn: "Hello from {brand}." }, workspaceId)).rejects.toThrow(/English disclosure must include "AI"/);
      await expect(desk.updateSettings({ disclosureAr: "مرحبا من {brand}." }, workspaceId)).rejects.toThrow(/Arabic disclosure/);
      const saved = await desk.updateSettings(
        { disclosureEn: "You're chatting with {brand}'s AI assistant.", disclosureAr: "هذا مساعد ذكي لدى {brand}." },
        workspaceId,
      );
      expect(saved.disclosureEn).toContain("AI");
      expect(saved.disclosureAr).toContain("مساعد ذكي");
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });

  it("still alerts the manager when the lead has opted out", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    await db.conversation.create({
      data: {
        workspaceId: "demo",
        leadPhone: "+971501006050",
        channel: "simulator",
        status: "handed_off",
        state: { ...emptyState(), status: "handed_off", optedOut: true },
        handedOffAt: new Date(Date.now() - 30 * 60_000),
        agentAckAt: null,
        slaAlertedAt: null,
      },
    });
    const result = await desk.runSlaCheck();
    expect(result.alerts).toBeGreaterThan(0);
    const manager = db.messages.filter((row) => row.audience === "manager");
    expect(manager.length).toBeGreaterThan(0);
    expect(manager.every((row) => row.phone !== "+971501006050")).toBe(true);
  });
});

describe("greeting and opt-out", () => {
  it("leaves the demo greeting without the agent hint and turns the hint on for a new workspace", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    expect((await desk.getSettings("demo")).agentHint).toBe(false);
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    expect((await desk.getSettings(String(other.id))).agentHint).toBe(true);
    const enabled = await desk.updateSettings({ agentHint: true }, "demo");
    expect(enabled.agentHint).toBe(true);
  });

  it("uses a greeting override and sends one opt-out confirmation", async () => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    await desk.updateSettings({ greetingEn: "Hello from {brand}.", optOutEn: "Stopped by {brand}." }, "demo");
    const hello = await desk.ingest({ phone: "+971501006001", text: "Hi", channel: "whatsapp", workspaceId: "demo" });
    const greeting = (hello?.messages ?? []).find((message) => message.direction === "out")?.body ?? "";
    expect(greeting).toContain("Hello from Meridian Properties.");
    expect(greeting).not.toContain("I'm the assistant for");
    const stopped = await desk.ingest({ phone: "+971501006002", text: "STOP", channel: "whatsapp", workspaceId: "demo" });
    const confirmation = (stopped?.messages ?? []).filter((message) => message.direction === "out");
    expect(confirmation.map((message) => message.body)).toEqual(["Stopped by Meridian Properties."]);
    const later = await desk.ingest({ phone: "+971501006002", text: "Are you there?", channel: "whatsapp", workspaceId: "demo" });
    expect((later?.messages ?? []).filter((message) => message.direction === "out")).toHaveLength(1);
  });
});

describe("opt-out sends", () => {
  it("stores not_sent for confirm, decline, replies, voice notes, and approved drafts", async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    const db = tenantDb();
    const sent: string[] = [];
    const whatsapp = new WhatsAppService();
    whatsapp.sendOutbound = async () => {
      sent.push("outbound");
      return "wa-out";
    };
    whatsapp.sendTemplate = async () => {
      sent.push("template");
      return "wa-template";
    };
    whatsapp.download = async () => ({ buffer: Buffer.from("audio"), mimeType: "audio/ogg" });
    const onboarding = {
      context: async () => ({ brokerageId: "north", phoneNumberId: "pn-north", accessToken: "token", label: "North" }),
      approvedTemplate: async () => true,
      markTokenInvalid: async () => undefined,
    } as unknown as OnboardingService;
    const llm = new GeminiService();
    llm.transcribe = async () => ({ text: "", usage: null });
    const desk = new DeskService(db as unknown as PrismaService, whatsapp, llm, onboarding);
    await desk.ensureSeed();
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    await desk.updateSettings({ areas: DEMO_AREAS, shadowMode: false }, String(other.id));
    let windowOpen = true;
    db.message.findFirst = async (args?: { where?: { id?: string; status?: string; conversationId?: string } }) => {
      if (args?.where?.status === "draft" && args.where.id && args.where.conversationId) {
        const conversation = await db.conversation.findUnique({
          where: { id: args.where.conversationId },
          include: { messages: true },
        });
        const messages = (conversation as { messages?: Array<Record<string, unknown>> } | null)?.messages ?? [];
        return messages.find((message) => message.id === args.where?.id && message.status === "draft") ?? null;
      }
      return windowOpen ? { createdAt: new Date() } : null;
    };
    const stopped = {
      ...emptyState(),
      optedOut: true,
      viewing: { slotId: "tomorrow-10", labelEn: "Tomorrow 10:00", labelAr: "غداً ١٠:٠٠", status: "pending" as const },
    };
    const confirm = await db.conversation.create({
      data: { workspaceId: other.id, leadPhone: "+971551110081", channel: "whatsapp", status: "qualified", state: stopped },
    });
    const decline = await db.conversation.create({
      data: { workspaceId: other.id, leadPhone: "+971551110082", channel: "whatsapp", status: "qualified", state: stopped },
    });
    const reply = await db.conversation.create({
      data: { workspaceId: other.id, leadPhone: "+971551110083", channel: "whatsapp", status: "qualifying", state: { ...emptyState(), optedOut: true } },
    });
    const confirmed = await desk.agentAction(String(confirm.id), "confirm", String(other.id));
    const declined = await desk.agentAction(String(decline.id), "decline", String(other.id));
    await expect(desk.agentReply(String(reply.id), "Still here", String(other.id))).rejects.toThrow(
      "This lead opted out",
    );
    const voice = await db.conversation.create({
      data: { workspaceId: other.id, leadPhone: "+971551110084", channel: "whatsapp", status: "qualifying", state: { ...emptyState(), optedOut: true } },
    });
    await desk.ingest({
      phone: "+971551110084",
      mediaId: "media-1",
      channel: "whatsapp",
      workspaceId: String(other.id),
    });
    const draft = await db.message.create({
      data: { conversationId: reply.id, audience: "lead", phone: "+971551110083", direction: "out", body: "Draft", status: "draft", kind: "text" },
    });
    await expect(desk.approve(String(reply.id), String(draft.id), "Draft", String(other.id))).rejects.toThrow("This lead opted out");

    const leadOut = (conversation: { messages?: Array<Record<string, unknown>> }) =>
      (conversation.messages ?? []).filter((message) => message.audience === "lead" && message.direction === "out");
    expect(leadOut(confirmed).map((message) => message.status)).toEqual(["not_sent"]);
    expect(leadOut(confirmed).map((message) => message.meta)).toEqual([{ reason: "opted_out", source: "ai" }]);
    expect(leadOut(declined).map((message) => message.status)).toEqual(["not_sent"]);
    const replied = await desk.getConversation(String(reply.id), String(other.id));
    expect(leadOut(replied).every((message) => message.status === "not_sent" && (message.meta as { reason?: string }).reason === "opted_out")).toBe(true);
    const heard = await desk.getConversation(String(voice.id), String(other.id));
    expect(leadOut(heard).map((message) => (message.meta as { reason?: string }).reason)).toContain("opted_out");
    expect(sent).toEqual([]);

    windowOpen = false;
    sent.length = 0;
    const closed = await db.conversation.create({
      data: { workspaceId: other.id, leadPhone: "+971551110085", channel: "whatsapp", status: "qualified", state: stopped },
    });
    const templated = await desk.agentAction(String(closed.id), "confirm", String(other.id));
    expect(leadOut(templated).map((message) => message.meta)).toEqual([{ reason: "opted_out", source: "ai" }]);
    expect(sent).toEqual([]);
  });

  it("lets START opt the lead back in and ignores any other new message", async () => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const stopped = await desk.ingest({ phone: "+971501006010", text: "STOP", channel: "whatsapp", workspaceId: "demo" });
    expect(stopped?.state.optedOut).toBe(true);
    const quiet = await desk.ingest({ phone: "+971501006010", text: "I want a 2 bed", channel: "whatsapp", workspaceId: "demo" });
    expect(quiet?.state.optedOut).toBe(true);
    expect((quiet?.messages ?? []).filter((message) => message.direction === "out").map((message) => message.body)).toEqual([
      "You are opted out. We will not send further automated messages.",
    ]);
    const started = await desk.ingest({ phone: "+971501006010", text: "START", channel: "whatsapp", workspaceId: "demo" });
    expect(started?.state.optedOut).toBe(false);
    const resumed = (started?.messages ?? []).filter((message) => message.direction === "out").at(-1);
    expect(resumed?.body).toBe("You are opted back in. We can message you again.");
    expect(resumed?.meta).toEqual({ reason: "no_whatsapp_connection", source: "engine" });
  });

  it("sends STOP and START confirmations directly while shadow mode drafts everything else", async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    const db = tenantDb();
    const sent: string[] = [];
    const whatsapp = new WhatsAppService();
    whatsapp.sendOutbound = async (_ctx, _phone, outbound) => {
      sent.push(outbound.text);
      return "wa-out";
    };
    const onboarding = {
      context: async () => ({ brokerageId: "north", phoneNumberId: "pn-north", accessToken: "token", label: "North" }),
      approvedTemplate: async () => false,
      markTokenInvalid: async () => undefined,
    } as unknown as OnboardingService;
    const desk = new DeskService(db as unknown as PrismaService, whatsapp, new GeminiService(), onboarding);
    await desk.ensureSeed();
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    expect((await desk.getSettings(String(other.id))).shadowMode).toBe(true);
    db.message.findFirst = async () => ({ createdAt: new Date() });
    const phone = "+971501006020";
    const workspaceId = String(other.id);
    const leadOut = (conversation: { messages?: Array<Record<string, unknown>> } | null) =>
      (conversation?.messages ?? []).filter((message) => message.audience === "lead" && message.direction === "out");

    const hello = await desk.ingest({ phone, text: "Hi", channel: "whatsapp", workspaceId });
    expect(leadOut(hello).map((message) => message.status)).toEqual(["draft"]);
    expect(sent).toEqual([]);

    const stopped = await desk.ingest({ phone, text: "STOP", channel: "whatsapp", workspaceId });
    const stopOut = leadOut(stopped);
    expect(stopped?.state.optedOut).toBe(true);
    expect(stopOut.at(-1)?.body).toBe(DEFAULT_OPT_OUT_EN);
    expect(stopOut.at(-1)?.status).toBe("sent");
    expect((stopOut.at(-1)?.meta as { reason?: string } | undefined)?.reason).not.toBe("opted_out");
    expect(sent).toEqual([DEFAULT_OPT_OUT_EN]);

    const quiet = await desk.ingest({ phone, text: "Are you there?", channel: "whatsapp", workspaceId });
    expect(quiet?.state.optedOut).toBe(true);
    expect(leadOut(quiet)).toHaveLength(stopOut.length);
    expect(sent).toEqual([DEFAULT_OPT_OUT_EN]);

    const started = await desk.ingest({ phone, text: "START", channel: "whatsapp", workspaceId });
    const startOut = leadOut(started);
    expect(started?.state.optedOut).toBe(false);
    expect(startOut.at(-1)?.body).toBe(DEFAULT_OPT_IN_EN);
    expect(startOut.at(-1)?.status).toBe("sent");
    expect((startOut.at(-1)?.meta as { reason?: string } | undefined)?.reason).not.toBe("opted_out");
    expect(sent).toEqual([DEFAULT_OPT_OUT_EN, DEFAULT_OPT_IN_EN]);

    const later = await desk.ingest({ phone, text: "I want a villa", channel: "whatsapp", workspaceId });
    expect(leadOut(later).at(-1)?.status).toBe("draft");
    expect(sent).toEqual([DEFAULT_OPT_OUT_EN, DEFAULT_OPT_IN_EN]);
  });
});

describe("question flow", () => {
  it("reorders steps and answers an FAQ verbatim", async () => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const answer = "The agent confirms the commission.";
    await desk.updateSettings(
      {
        questionSteps: [
          { id: "intent", enabled: true },
          { id: "area", enabled: true },
          { id: "budget", enabled: false },
          { id: "bedrooms", enabled: true },
          { id: "timeline", enabled: true },
          { id: "financing", enabled: true },
          { id: "purpose", enabled: true },
          { id: "uae", enabled: false },
        ],
        faqs: [{ label: "Commission", answerEn: answer, answerAr: "الوكيل يؤكد العمولة.", keywords: ["commission", "عمولة"] }],
      },
      "demo",
    );
    const asked = await desk.ingest({
      phone: "+971501007001",
      text: "buy",
      selectionId: "intent:buy",
      channel: "whatsapp",
      workspaceId: "demo",
    });
    const askedBody = [...(asked?.messages ?? [])].reverse().find((message) => message.audience === "lead" && message.direction === "out")?.body ?? "";
    expect(askedBody).toContain("Which area");
    expect(askedBody).not.toContain("budget");
    const faq = await desk.ingest({
      phone: "+971501007002",
      text: "what is the commission?",
      channel: "whatsapp",
      workspaceId: "demo",
    });
    const replies = (faq?.messages ?? []).filter((message) => message.audience === "lead" && message.direction === "out");
    expect(replies[0]?.body).toBe(answer);
    expect(replies[1]?.body).toContain("Are you looking to buy or rent?");
  });
});

describe("manager escalation", () => {
  it("notifies the manager for a complaint and a VIP budget without replacing the reply", async () => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const complaint = await desk.ingest({
      phone: "+971501008001",
      text: "I have a complaint",
      channel: "whatsapp",
      workspaceId: "demo",
    });
    expect(complaint?.summary ?? "").not.toContain("Escalation");
    expect((complaint?.messages ?? []).filter((message) => message.audience === "manager")).toHaveLength(0);

    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    expect((await desk.getSettings(String(other.id))).complaintKeywords).toEqual([...DEFAULT_COMPLAINT_KEYWORDS]);
    await desk.updateSettings({ managerPhone: "+971500000099" }, String(other.id));
    const north = await desk.ingest({
      phone: "+971501008011",
      text: "I have a complaint",
      channel: "whatsapp",
      workspaceId: String(other.id),
    });
    expect(north?.summary).toContain("Escalation: complaint");
    expect((north?.messages ?? []).filter((message) => message.audience === "manager")).toHaveLength(1);

    await desk.updateSettings({ complaintKeywords: ["complaint"] }, "demo");
    const enabled = await desk.ingest({
      phone: "+971501008001",
      text: "still a complaint",
      channel: "whatsapp",
      workspaceId: "demo",
    });
    expect(enabled?.summary).toContain("Escalation: complaint");
    expect((enabled?.messages ?? []).filter((message) => message.audience === "manager")).toHaveLength(1);

    await desk.updateSettings({ complaintKeywords: ["zebra"], vipBudgetAed: 3_000_000 }, "demo");
    const quiet = await desk.ingest({
      phone: "+971501008002",
      text: "I have a complaint",
      channel: "whatsapp",
      workspaceId: "demo",
    });
    expect(quiet?.summary ?? "").not.toContain("Escalation");
    await desk.ingest({
      phone: "+971501008003",
      text: "buy",
      selectionId: "intent:buy",
      channel: "whatsapp",
      workspaceId: "demo",
    });
    const vip = await desk.ingest({
      phone: "+971501008003",
      text: "4m",
      selectionId: "budget:4m_plus",
      channel: "whatsapp",
      workspaceId: "demo",
    });
    expect(vip?.summary).toContain("vip budget");
    expect((vip?.messages ?? []).some((message) => message.audience === "manager")).toBe(true);
    expect(vip?.status).not.toBe("handed_off");
  });
});

describe("lead export", () => {
  const envKey = process.env.DATA_ENCRYPTION_KEY;

  afterEach(() => {
    if (envKey === undefined) delete process.env.DATA_ENCRYPTION_KEY;
    else process.env.DATA_ENCRYPTION_KEY = envKey;
  });

  it("posts a handed-off lead and keeps the reply when the endpoint fails", async () => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    await expect(desk.updateSettings({ leadExportUrl: "http://example.test/hook" }, "demo")).rejects.toBeInstanceOf(
      BadRequestException,
    );
    const { setHostLookupForTests } = await import("../src/modules/common/safe-url");
    setHostLookupForTests(async (hostname) => (hostname === "rebind.test" ? ["10.0.0.1"] : ["203.0.113.10"]));
    try {
    await expect(desk.updateSettings({ leadExportUrl: "https://127.0.0.1/hook" }, "demo")).rejects.toThrow("not allowed");
    await expect(desk.updateSettings({ leadExportUrl: "https://rebind.test/hook" }, "demo")).rejects.toThrow("not allowed");
    const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      calls.push({
        url: String(url),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: String(init?.body ?? ""),
      });
      return new Response("ok", { status: 200 });
    }) as typeof fetch;
    try {
      await desk.updateSettings({ leadExportUrl: "https://example.test/hook", leadExportSecret: "shared-secret" }, "demo");
      const lead = await desk.ingest({ phone: "+971501009001", text: "AGENT", channel: "whatsapp", workspaceId: "demo" });
      expect(lead?.id).toBeTruthy();
      expect(calls).toHaveLength(1);
      const { signLeadExport } = await import("../src/modules/desk/lead-export");
      const signature = signLeadExport(calls[0]?.body ?? "", "shared-secret");
      expect(calls[0]?.headers["x-awwal-signature"]).toBe(`sha256=${signature}`);
      expect(calls[0]?.url).toContain(`sig=${signature}`);
      expect(calls[0]?.body).toContain("/leads/");
      const payload = JSON.parse(calls[0]?.body ?? "{}") as { eventId?: string; sentAt?: string; phone?: string };
      expect(payload.eventId).toMatch(/^[0-9a-f-]{36}$/i);
      expect(payload.sentAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(payload.phone).toBe("+971501009001");
      const workspace = await db.workspace.findUnique({ where: { id: "demo" } });
      expect(workspace?.leadExportStatus).toBe("delivered");
      const settings = await desk.getSettings("demo");
      expect(settings.leadExportSecretSet).toBe(true);
      expect(JSON.stringify(settings)).not.toContain("shared-secret");
      const inbox = await desk.listConversations("demo");
      expect(inbox.some((row) => row.id === lead?.id)).toBe(true);
    } finally {
      globalThis.fetch = original;
    }

    globalThis.fetch = (async () => {
      throw new Error("https://example.test/hook down");
    }) as typeof fetch;
    try {
      const lead = await desk.ingest({ phone: "+971501009002", text: "AGENT", channel: "whatsapp", workspaceId: "demo" });
      expect(lead?.id).toBeTruthy();
      const workspace = await db.workspace.findUnique({ where: { id: "demo" } });
      expect(workspace?.leadExportStatus).toBe("failed");
      expect(workspace?.leadExportError).toBe("network");
      expect(String(workspace?.leadExportError)).not.toContain("https://");
    } finally {
      globalThis.fetch = original;
    }
    } finally {
      setHostLookupForTests(null);
    }
  });

  it("posts the lead after the reply lock is released", async () => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
    const { setHostLookupForTests } = await import("../src/modules/common/safe-url");
    setHostLookupForTests(async () => ["203.0.113.10"]);
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    await desk.updateSettings({ leadExportUrl: "https://example.test/hook" }, "demo");
    let duringExport = "held";
    const original = globalThis.fetch;
    globalThis.fetch = (async () => {
      const raced = await Promise.race([
        desk
          .ingest({ phone: "+971501009021", text: "thanks", channel: "whatsapp", workspaceId: "demo" })
          .then(() => "free"),
        new Promise<string>((resolve) => setTimeout(() => resolve("held"), 50)),
      ]);
      duringExport = raced;
      return new Response("ok", { status: 200 });
    }) as typeof fetch;
    try {
      const lead = await desk.ingest({ phone: "+971501009021", text: "AGENT", channel: "whatsapp", workspaceId: "demo" });
      expect(lead?.id).toBeTruthy();
      expect(duringExport).toBe("free");
    } finally {
      globalThis.fetch = original;
      setHostLookupForTests(null);
    }
  });

  it("dry-runs a listing CSV from an https URL", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    await expect(desk.importListingsFromUrl("http://example.test/sheet.csv", { workspaceId: "demo" })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    const csv = [
      "ref,title,community,building,purpose,bedrooms,bathrooms,sizeSqft,priceAed,furnishing,description,active",
      "URL-1,Tower,JVC,Crest,sale,2,2,900,1500000,Furnished,A flat,true",
    ].join("\n");
    const { setHostLookupForTests } = await import("../src/modules/common/safe-url");
    setHostLookupForTests(async () => ["203.0.113.10"]);
    const original = globalThis.fetch;
    globalThis.fetch = (async () => new Response(csv, { status: 200 })) as typeof fetch;
    try {
      const preview = await desk.importListingsFromUrl("https://example.test/sheet.csv", {
        workspaceId: "demo",
        mode: "dry-run",
      });
      expect(preview.valid).toBe(true);
      expect(preview.toCreate).toContain("URL-1");
      expect("csv" in preview).toBe(false);
      expect(JSON.stringify(preview)).not.toContain("A flat");
      expect((await desk.listListings("demo")).some((row) => row.ref === "URL-1")).toBe(false);
    } finally {
      globalThis.fetch = original;
      setHostLookupForTests(null);
    }
    setHostLookupForTests(async () => ["203.0.113.10"]);
    globalThis.fetch = (async () => {
      throw new Error("https://example.test/sheet.csv");
    }) as typeof fetch;
    try {
      await expect(desk.importListingsFromUrl("https://example.test/sheet.csv", { workspaceId: "demo" })).rejects.toThrow(
        "Listing CSV fetch failed",
      );
    } finally {
      globalThis.fetch = original;
      setHostLookupForTests(null);
    }
  });

  it("adds and edits one listing with the CSV rules", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const other = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    const base = {
      ref: "MAN-1",
      title: "Flat",
      community: "jvc",
      building: "Crest",
      purpose: "sale",
      bedrooms: 2,
      bathrooms: 2,
      sizeSqft: 900,
      priceAed: 1_200_000,
      furnishing: "Furnished",
      description: "Pool view",
    };
    const lease = await desk.createListing({ ...base, purpose: "lease" }, "demo").catch((error: unknown) => error);
    expect(lease).toBeInstanceOf(BadRequestException);
    expect((lease as BadRequestException).getResponse()).toMatchObject({ code: "invalid_listing", field: "purpose" });

    const created = (await desk.createListing({ ...base, permitNumber: "71000001", permitExpiresOn: "2027-05-01" }, "demo")) as Record<string, unknown>;
    expect(created).toMatchObject({ ref: "MAN-1", community: "JVC", workspaceId: "demo", permitNumber: "71000001" });
    expect(created.permitExpiresOn).toEqual(new Date("2027-05-01T00:00:00.000Z"));

    const duplicate = await desk.createListing({ ...base, ref: "man-1" }, "demo").catch((error: unknown) => error);
    expect(duplicate).toBeInstanceOf(ConflictException);
    expect((duplicate as ConflictException).getResponse()).toMatchObject({ code: "duplicate_ref", field: "ref" });
    const elsewhere = await desk.createListing({ ...base }, String(other.id)).catch((error: unknown) => error);
    expect((elsewhere as BadRequestException).getResponse()).toMatchObject({ code: "invalid_listing", field: "community" });

    const id = String(created.id);
    const edited = (await desk.updateListing(id, { priceAed: "1150000", permitNumber: null }, "demo")) as Record<string, unknown>;
    expect(edited).toMatchObject({ priceAed: 1_150_000, permitNumber: null, purpose: "sale", bedrooms: 2 });
    expect(edited.permitExpiresOn).toEqual(new Date("2027-05-01T00:00:00.000Z"));
    await expect(desk.updateListing(id, { purpose: "lease" }, "demo")).rejects.toBeInstanceOf(BadRequestException);
    await expect(desk.updateListing(id, { priceAed: 1 }, String(other.id))).rejects.toBeInstanceOf(NotFoundException);
  });

  it("warns about missing permits in a dry-run without blocking it", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const csv = [
      "ref,title,community,building,purpose,bedrooms,bathrooms,sizeSqft,priceAed,furnishing,description,active,permitNumber,permitExpiresOn",
      "PER-1,Tower,JVC,Crest,sale,2,2,900,1500000,Furnished,A flat,true,71000001,2099-01-01",
      "PER-2,Tower,JVC,Crest,sale,2,2,900,1500000,Furnished,A flat,true,,",
    ].join("\n");
    const preview = await desk.importListings(csv, { workspaceId: "demo", mode: "dry-run", strategy: "upsert" });
    expect(preview).toMatchObject({ valid: true, missingPermits: 1 });
    expect(preview.warnings.map((warning) => warning.row)).toEqual([3]);
    await desk.importListings(csv, { workspaceId: "demo", mode: "apply", strategy: "upsert" });
    const rows = await desk.listListings("demo");
    expect(rows.find((row) => row.ref === "PER-1")).toMatchObject({ permitNumber: "71000001" });
    expect(rows.find((row) => row.ref === "PER-2")).toMatchObject({ permitNumber: null, permitExpiresOn: null });
  });

  it("records an unknown XML feed as an error and keeps the listings", async () => {
    const db = tenantDb();
    const desk = deskOf(db);
    await desk.ensureSeed();
    const before = (await desk.listListings("demo")).length;
    await expect(desk.setListingFeed("http://feeds.example.test/pf.xml", "demo")).rejects.toBeInstanceOf(BadRequestException);
    await expect(desk.syncListingFeedNow("demo")).rejects.toBeInstanceOf(BadRequestException);
    await expect(desk.setListingFeed("https://feeds.example.test/pf.xml", "demo")).resolves.toMatchObject({
      url: "https://feeds.example.test/pf.xml",
      status: "pending",
    });
    const { setHostLookupForTests } = await import("../src/modules/common/safe-url");
    const original = globalThis.fetch;
    let body = '<?xml version="1.0"?><list><property><reference_number>X</reference_number></property></list>';
    globalThis.fetch = (async () => new Response(body, { status: 200 })) as typeof fetch;
    try {
      setHostLookupForTests(async () => ["203.0.113.10"]);
      await expect(desk.syncListingFeedNow("demo")).resolves.toMatchObject({ status: "error", error: "feed_xml" });
      expect((await desk.listListings("demo")).length).toBe(before);

      body = [
        "ref,title,community,building,purpose,bedrooms,bathrooms,sizeSqft,priceAed,furnishing,description,active",
        "FEED-1,Tower,JVC,Crest,sale,2,2,900,1500000,Furnished,A flat,true",
      ].join("\n");
      await expect(desk.syncListingFeedNow("demo")).resolves.toMatchObject({ status: "ok", error: null });
      const rows = await desk.listListings("demo");
      expect(rows.length).toBe(before + 1);
      expect(rows.some((row) => row.ref === "FEED-1")).toBe(true);

      setHostLookupForTests(async () => ["10.0.0.5"]);
      await expect(desk.syncListingFeedNow("demo")).resolves.toMatchObject({ status: "error", error: "url_blocked" });
      expect((await desk.listListings("demo")).length).toBe(before + 1);
    } finally {
      globalThis.fetch = original;
      setHostLookupForTests(null);
    }
    await expect(desk.setListingFeed("", "demo")).resolves.toMatchObject({ url: null, status: null });
    await expect(desk.listingFeed("demo")).resolves.toMatchObject({ url: null });
  });
});

describe("product route isolation", () => {
  const previousMode = process.env.PRODUCT_MODE;

  afterEach(() => {
    if (previousMode === undefined) delete process.env.PRODUCT_MODE;
    else process.env.PRODUCT_MODE = previousMode;
  });

  it("returns 404 when workspace A touches workspace B, and keeps the scheduler on its own rows", async () => {
    process.env.PRODUCT_MODE = "1";
    delete process.env.SUPERADMIN_EMAIL;
    delete process.env.SUPERADMIN_PASSWORD;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    const db = tenantDb();
    let settingsReads = 0;
    const readSettings = db.settings.findUnique;
    db.settings.findUnique = async () => {
      settingsReads += 1;
      return readSettings();
    };
    const onboarding = new OnboardingService(db as unknown as PrismaService, new CryptoService(), {
      healthOf: () => ({ circuitOpen: false, throttled: false }),
      envContext: () => null,
    } as unknown as WhatsAppService);
    const desk = new DeskService(db as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), onboarding);
    const auth = new AuthService(db as unknown as PrismaService);
    let tokenN = 0;
    auth.newToken = () => `invite-token-${++tokenN}`;
    auth.origin = () => "http://127.0.0.1:3000";
    auth.deliver = async () => ({ emailed: false });
    const controller = new DeskController(desk, {} as WhatsAppService, auth);

    const alpha = await desk.createWorkspace({ name: "Alpha Legal", slug: "alpha", brandName: "Alpha" });
    const beta = await desk.createWorkspace({ name: "Beta Legal", slug: "beta", brandName: "Beta" });
    await desk.updateSettings(
      { areas: DEMO_AREAS, managerName: "Ada", managerPhone: "+971500000001", slaMinutes: 10 },
      String(alpha.id),
    );
    await desk.updateSettings(
      { areas: DEMO_AREAS, managerName: "Bea", managerPhone: "+971500000002", slaMinutes: 10 },
      String(beta.id),
    );
    expect(settingsReads).toBe(0);
    expect((await desk.getSettings(String(beta.id))).brokerageName).toBe("Beta");
    await desk.updateSettings({ brokerageName: "Alpha Renamed" }, String(alpha.id));
    expect((await desk.getSettings(String(beta.id))).brokerageName).toBe("Beta");
    expect(settingsReads).toBe(0);

    const agentA = await desk.createAgent(
      { name: "Ada Agent", phone: "+971501110001", languages: ["en"], areas: ["JVC"] },
      String(alpha.id),
    );
    const agentB = await desk.createAgent(
      { name: "Bea Agent", phone: "+971501110002", languages: ["en"], areas: ["JVC"] },
      String(beta.id),
    );
    expect((await controller.agents(String(alpha.id))).map((row) => row.id)).toEqual([agentA.id]);
    await expect(controller.updateAgent(agentB.id, { name: "Stolen" }, String(alpha.id))).rejects.toBeInstanceOf(NotFoundException);
    await expect(controller.deleteAgent(agentB.id, String(alpha.id))).rejects.toBeInstanceOf(NotFoundException);
    expect((await desk.listAgents(String(beta.id))).map((row) => row.name)).toEqual(["Bea Agent"]);

    const csv = [
      "ref,title,community,building,purpose,bedrooms,bathrooms,sizeSqft,priceAed,furnishing,description,active",
      "ALPHA-1,Alpha flat,JVC,Crest,sale,2,2,900,1500000,Furnished,Alpha,true",
      "BETA-1,Beta flat,JVC,Crest,sale,2,2,900,1500000,Furnished,Beta,true",
    ].join("\n");
    await controller.importListings({ csv: csv.split("\n").slice(0, 2).join("\n") }, "apply", "replace", String(alpha.id));
    await controller.importListings({ csv }, "apply", "replace", String(beta.id));
    expect((await controller.listings(String(alpha.id))).map((row) => row.ref)).toEqual(["ALPHA-1"]);
    expect((await desk.listListings(String(beta.id))).map((row) => row.ref).sort()).toEqual(["ALPHA-1", "BETA-1"]);

    const leadB = await desk.ingest({ phone: "+971551110099", text: "Hi", channel: "whatsapp", workspaceId: String(beta.id) });
    const leadA = await desk.ingest({ phone: "+971551110099", text: "Hi", channel: "whatsapp", workspaceId: String(alpha.id) });
    const hidden = leadB?.id ?? "";
    expect((await controller.conversations(String(alpha.id))).map((row) => row.id)).toEqual([leadA?.id]);
    await expect(controller.conversation(hidden, String(alpha.id))).rejects.toBeInstanceOf(NotFoundException);
    await expect(controller.approve(hidden, { messageId: "missing" }, String(alpha.id))).rejects.toBeInstanceOf(NotFoundException);
    await expect(controller.agentAction(hidden, { action: "ack" }, String(alpha.id))).rejects.toBeInstanceOf(NotFoundException);
    await expect(controller.reply(hidden, { body: "hello" }, String(alpha.id))).rejects.toBeInstanceOf(NotFoundException);
    expect((await controller.conversation(hidden, String(beta.id))).id).toBe(hidden);
    expect((await desk.metrics(String(alpha.id))).after.leads).toBe(1);
    expect((await desk.metrics(String(beta.id))).after.leads).toBe(1);

    const now = new Date();
    db.costs.push(
      { id: "cost-a", workspaceId: alpha.id, kind: "llm", usd: 1, model: "gpt", inputTokens: 1, outputTokens: 1, createdAt: now },
      { id: "cost-b", workspaceId: beta.id, kind: "llm", usd: 40, model: "gpt", inputTokens: 1, outputTokens: 1, createdAt: now },
    );
    expect((await controller.costs(String(alpha.id))).llm.usd).toBe(1);
    const exported = await controller.exportMetrics(String(alpha.id), undefined, undefined, undefined, undefined, {
      setHeader() {},
      send(body: string) {
        expect(body).not.toContain("+971551110099");
        expect(body).toContain("leads,1");
      },
    } as unknown as Parameters<DeskController["exportMetrics"]>[5]);
    expect(exported).toBeUndefined();

    db.connections.push(
      {
        id: "conn-a",
        workspaceId: alpha.id,
        phoneNumberId: "pn-a",
        wabaId: "w-a",
        accessTokenEnc: "x",
        displayNumber: "+971500000011",
        connectedAt: now,
      },
      {
        id: "conn-b",
        workspaceId: beta.id,
        phoneNumberId: "pn-b",
        wabaId: "w-b",
        accessTokenEnc: "x",
        displayNumber: "+971500000022",
        connectedAt: now,
      },
    );
    expect((await controller.connection(String(alpha.id))).phoneNumberId).toBe("pn-a");
    expect((await onboarding.status(String(beta.id))).phoneNumberId).toBe("pn-b");
    db.templates.push(
      { id: "tpl-a", workspaceId: alpha.id, name: "alpha_tpl", language: "en", status: "APPROVED", category: "UTILITY" },
      { id: "tpl-b", workspaceId: beta.id, name: "beta_tpl", language: "en", status: "APPROVED", category: "UTILITY" },
    );
    expect((await controller.templates(String(alpha.id))).map((row) => row.name)).toEqual(["alpha_tpl"]);

    const invited = await controller.inviteManager(String(alpha.id), { email: "manager@alpha.test" });
    expect(invited.link).toContain("/invite/");
    await auth.invite({ email: "owner@beta.test", role: "owner", workspaceId: String(beta.id) });
    const betaToken = (await auth.invite({ email: "manager@beta.test", role: "manager", workspaceId: String(beta.id) })).link?.split("/invite/")[1] ?? "";
    await auth.acceptInvite({ token: betaToken, password: "beta-password" });
    const betaUser = db.users.find((row) => row.email === "manager@beta.test");
    expect((await controller.users(String(alpha.id))).map((row) => row.email)).toEqual([]);
    await expect(controller.resetLink(String(alpha.id), String(betaUser?.id))).rejects.toBeInstanceOf(NotFoundException);
    await expect(controller.removeUser(String(alpha.id), "owner@alpha.test", String(betaUser?.id))).rejects.toBeInstanceOf(NotFoundException);
    expect(db.users.some((row) => row.email === "manager@beta.test")).toBe(true);
    expect(db.authTokens.filter((row) => row.workspaceId === alpha.id).every((row) => row.email !== "manager@beta.test")).toBe(true);

    expect(await desk.workspaceForWebhook("pn-b", undefined, "w-b")).toBe(beta.id);
    expect(await desk.workspaceForWebhook("", undefined, "w-a")).toBe(alpha.id);
    expect(await desk.workspaceForWebhook("pn-missing", undefined, "w-b")).toBeNull();
    expect(await desk.workspaceForWebhook("pn-a", undefined, "w-b")).toBeNull();
    expect(await desk.workspaceForWebhook("pn-unknown")).toBeNull();

    const listed = await desk.listWorkspaces();
    expect(listed.map((row) => row.id).sort()).toEqual([String(alpha.id), String(beta.id)].sort());
    expect(() => controller.workspaces("1")).toThrow(NotFoundException);
    expect(() => controller.workspaces("0")).toThrow(NotFoundException);
    expect(() => controller.session(undefined)).toThrow(UnauthorizedException);
    expect(controller.session(undefined, "1")).toMatchObject({ workspaceId: "", superadmin: true });
    expect((await controller.conversation(hidden, String(beta.id))).id).toBe(hidden);
    await expect(controller.conversation(hidden, String(alpha.id))).rejects.toBeInstanceOf(NotFoundException);

    db.conversations.push(
      {
        id: "sla-a",
        workspaceId: alpha.id,
        leadPhone: "+971509990001",
        channel: "simulator",
        state: { ...emptyState(), status: "handed_off" },
        status: "handed_off",
        handedOffAt: new Date(Date.now() - 30 * 60_000),
        agentAckAt: null,
        slaAlertedAt: null,
        systemThread: false,
      },
      {
        id: "sla-b",
        workspaceId: beta.id,
        leadPhone: "+971509990002",
        channel: "simulator",
        state: { ...emptyState(), status: "handed_off" },
        status: "handed_off",
        handedOffAt: new Date(Date.now() - 30 * 60_000),
        agentAckAt: null,
        slaAlertedAt: null,
        systemThread: false,
      },
    );
    const claims: string[] = [];
    const originalUpdate = db.conversation.updateMany;
    db.conversation.updateMany = async (args) => {
      if (args.where?.workspaceId) claims.push(String(args.where.workspaceId));
      return originalUpdate(args);
    };
    await desk.runSlaCheck();
    expect(new Set(claims)).toEqual(new Set([String(alpha.id), String(beta.id)]));
    expect(db.conversations.find((row) => row.id === "sla-a")?.slaAlertedAt).toBeInstanceOf(Date);
    expect(db.conversations.find((row) => row.id === "sla-b")?.slaAlertedAt).toBeInstanceOf(Date);
    await onboarding.disconnect(String(alpha.id));
    expect(db.connections.map((row) => row.workspaceId)).toEqual([beta.id]);
  });
});

describe("knowledge in the reply", () => {
  type Hit = { chunkId: string; sourceId: string; title: string; text: string; kind: string; similarity: number | null; keyword: boolean; score: number };

  async function knowledgeDesk(options: { hits: Hit[]; answer?: string | null; product?: boolean }) {
    if (options.product !== false) process.env.PRODUCT_MODE = "1";
    const db = tenantDb();
    const searched: Array<{ workspaceId: string; query: string }> = [];
    const asked: string[] = [];
    const search = {
      search: async (workspaceId: string, query: string) => {
        searched.push({ workspaceId, query });
        return { hits: options.hits, inputTokens: 11, vectorError: null };
      },
    };
    const llm = {
      provider: "openai",
      configured: true,
      circuitOpen: false,
      replyTimeoutMs: 4000,
      extractTimeoutMs: 2000,
      extract: async () => ({ patch: {}, usage: null }),
      classifyFaq: async () => ({ label: null, usage: null }),
      polish: async (outbound: { text: string }) => ({ text: outbound.text, usage: null }),
      transcribe: async () => ({ text: "", usage: null }),
      answerFromKnowledge: async (question: string) => {
        asked.push(question);
        return { text: options.answer ?? null, usage: null };
      },
    };
    const desk = new DeskService(
      db as unknown as PrismaService,
      {} as WhatsAppService,
      llm as never,
      { context: async () => null, approvedTemplate: async () => false } as unknown as OnboardingService,
      undefined,
      search as never,
    );
    await desk.ensureSeed();
    const workspace = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    await desk.updateSettings(
      {
        areas: DEMO_AREAS,
        faqs: [{ label: "Viewings", answerEn: "Viewings run every day from 9 to 6.", answerAr: "المعاينات يوميًا من ٩ إلى ٦.", keywords: ["viewing hours"] }],
      },
      workspace.id,
    );
    return { db, desk, workspaceId: String(workspace.id), searched, asked };
  }

  const leadOut = (conversation: { messages?: Array<Record<string, unknown>> } | null) =>
    (conversation?.messages ?? []).filter((message) => message.audience === "lead" && message.direction === "out");

  it("a simulator-style turn that needs a FAQ answers with the FAQ text and cites the FAQ title in Message.meta", async () => {
    try {
      const { db, desk, workspaceId, searched, asked } = await knowledgeDesk({
        hits: [{ chunkId: "chunk-faq", sourceId: "src-faq", title: "FAQ", text: "Viewings\nViewings run every day from 9 to 6.", kind: "faq", similarity: 0.71, keyword: true, score: 0.03 }],
      });
      const result = await desk.ingest({ phone: "+971501007001", text: "When can I come to see an apartment?", channel: "whatsapp", workspaceId });
      expect(searched).toEqual([{ workspaceId, query: "When can I come to see an apartment?" }]);
      expect(asked).toEqual([]);
      const answer = leadOut(result).find((message) => message.body === "You're chatting with North Brand's AI assistant; an agent can take over anytime.\n\nViewings run every day from 9 to 6.");
      expect(answer?.status).toBe("draft");
      expect(answer?.meta).toMatchObject({ sources: [{ chunkId: "chunk-faq", sourceId: "src-faq", title: "FAQ" }] });
      expect(leadOut(result).filter((message) => (message.meta as { sources?: unknown }).sources)).toHaveLength(1);
      expect(db.costs.filter((row) => row.kind === "embedding")).toEqual([
        expect.objectContaining({ workspaceId, kind: "embedding", inputTokens: 11, detail: "knowledge:query", conversationId: result?.id }),
      ]);
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });

  it("a parking and agency-fee question uses the retrieved FAQ, not the viewing-fee keyword", async () => {
    try {
      const { desk, workspaceId, searched } = await knowledgeDesk({
        hits: [
          {
            chunkId: "chunk-agency",
            sourceId: "src-faq",
            title: "FAQ",
            text: "Agency fee\nThe agency fee is 2% and is paid by the buyer.",
            kind: "faq",
            similarity: 0.84,
            keyword: true,
            score: 0.03,
          },
        ],
      });
      await desk.updateSettings(
        {
          faqs: [
            { label: "Viewing fee", answerEn: "Viewings are free.", answerAr: "المعاينة مجانية.", keywords: ["agency fee", "parking", "fee"] },
            { label: "Agency fee", answerEn: "The agency fee is 2% and is paid by the buyer.", answerAr: "رسوم الوكالة ٢٪.", keywords: ["agency"] },
          ],
        },
        workspaceId,
      );
      const result = await desk.ingest({ phone: "+971501007011", text: "What is the parking and agency fee?", channel: "whatsapp", workspaceId });
      expect(searched).toEqual([{ workspaceId, query: "What is the parking and agency fee?" }]);
      const bodies = leadOut(result).map((message) => String(message.body));
      expect(bodies.some((body) => body.includes("The agency fee is 2%"))).toBe(true);
      expect(bodies.some((body) => body.includes("Viewings are free"))).toBe(false);
      const turn = await desk.playgroundTurn(workspaceId, { text: "What is the parking and agency fee?" });
      expect(turn.replies.some((reply) => reply.text.includes("The agency fee is 2%"))).toBe(true);
      expect(turn.replies.some((reply) => reply.text.includes("Viewings are free"))).toBe(false);
      expect(searched).toHaveLength(2);
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });

  it("a made-up price is replaced by the check-with-agent reply and never stored as a sendable draft", async () => {
    try {
      const { desk, workspaceId, asked } = await knowledgeDesk({
        hits: [{ chunkId: "chunk-pdf", sourceId: "src-pdf", title: "Brochure", text: "Units from AED 1,100,000 with a 60/40 plan.", kind: "file", similarity: 0.82, keyword: false, score: 0.02 }],
        answer: "The brochure says units start at AED 1,100,000.",
      });
      const result = await desk.ingest({ phone: "+971501007002", text: "What does the brochure say about the payment plan?", channel: "whatsapp", workspaceId });
      expect(asked).toHaveLength(1);
      const out = leadOut(result);
      const blocked = out.find((message) => (message.meta as { grounding?: string }).grounding === "blocked");
      expect(blocked?.body).toBe("You're chatting with North Brand's AI assistant; an agent can take over anytime.\n\nLet me check that with an agent and come back to you.");
      expect(blocked?.meta).toMatchObject({ sources: [{ chunkId: "chunk-pdf", title: "Brochure" }] });
      expect(JSON.stringify(out)).not.toContain("1,100,000");
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });

  it("a grounded model answer is used and cited", async () => {
    try {
      const { desk, workspaceId } = await knowledgeDesk({
        hits: [{ chunkId: "chunk-note", sourceId: "src-note", title: "Office", text: "Our office is in JLT Cluster D and opens Sunday to Thursday.", kind: "note", similarity: 0.77, keyword: true, score: 0.03 }],
        answer: "Our office is in JLT Cluster D, open Sunday to Thursday.",
      });
      const result = await desk.ingest({ phone: "+971501007003", text: "Where is your office and when is it open?", channel: "whatsapp", workspaceId });
      const answer = leadOut(result).find((message) => message.body === "You're chatting with North Brand's AI assistant; an agent can take over anytime.\n\nOur office is in JLT Cluster D, open Sunday to Thursday.");
      expect(answer?.meta).toMatchObject({ grounding: "ok", sources: [{ chunkId: "chunk-note", sourceId: "src-note", title: "Office" }] });
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });

  it("guardrail handoffs, named off-topic subjects, unrelated hits, and non-product mode skip retrieval answers", async () => {
    try {
      const unrelated = await knowledgeDesk({
        hits: [{ chunkId: "far", sourceId: "src", title: "Office", text: "Parking is free.", kind: "note", similarity: 0.1, keyword: false, score: 0.01 }],
        answer: "Parking is free.",
      });
      const skipped = await unrelated.desk.ingest({ phone: "+971501007004", text: "What is the capital of France?", channel: "whatsapp", workspaceId: unrelated.workspaceId });
      expect(unrelated.searched).toEqual([]);
      expect(leadOut(skipped).some((message) => (message.meta as { sources?: unknown }).sources)).toBe(false);
      await unrelated.desk.ingest({ phone: "+971501007005", text: "Can I talk to an agent please?", channel: "whatsapp", workspaceId: unrelated.workspaceId });
      expect(unrelated.searched).toEqual([]);
      const far = await unrelated.desk.ingest({ phone: "+971501007006", text: "Is parking included with the flat?", channel: "whatsapp", workspaceId: unrelated.workspaceId });
      expect(unrelated.searched).toHaveLength(1);
      expect(unrelated.asked).toEqual([]);
      expect(leadOut(far).some((message) => (message.meta as { sources?: unknown }).sources)).toBe(false);
    } finally {
      delete process.env.PRODUCT_MODE;
    }
    const legacy = await knowledgeDesk({ hits: [], product: false });
    await legacy.desk.ingest({ phone: "+971501007007", text: "When can I come to see an apartment?", channel: "whatsapp", workspaceId: legacy.workspaceId });
    expect(legacy.searched).toEqual([]);
  });

  it("a playground turn drafts with sources but writes no Conversation, no Message, and sends nothing", async () => {
    try {
      const { db, desk, workspaceId, searched } = await knowledgeDesk({
        hits: [{ chunkId: "chunk-note", sourceId: "src-note", title: "Office", text: "Our office is in JLT Cluster D and opens Sunday to Thursday.", kind: "note", similarity: 0.77, keyword: true, score: 0.03 }],
        answer: "Our office is in JLT Cluster D, open Sunday to Thursday.",
      });
      const before = db.conversations.length;
      const turn = await desk.playgroundTurn(workspaceId, { text: "Where is your office and when is it open?" });
      expect(searched).toEqual([{ workspaceId, query: "Where is your office and when is it open?" }]);
      expect(turn.replies.some((reply) => reply.text === "Our office is in JLT Cluster D, open Sunday to Thursday.")).toBe(true);
      expect(turn.replies[0]).toMatchObject({ grounding: "ok", sources: [{ chunkId: "chunk-note", sourceId: "src-note", title: "Office" }] });
      expect(db.conversations).toHaveLength(before);
      expect(db.costs.filter((row) => row.kind === "embedding")).toEqual([
        expect.objectContaining({ workspaceId, conversationId: null, detail: "knowledge:query:playground" }),
      ]);

      const next = await desk.playgroundTurn(workspaceId, { text: "Can I talk to an agent please?", state: turn.state });
      expect(next.handoff).toBe(true);
      expect(db.conversations).toHaveLength(before);
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });

  it("a playground turn blocks a PDF price and an ID request, and refuses empty or oversized text", async () => {
    try {
      const { desk, workspaceId } = await knowledgeDesk({
        hits: [{ chunkId: "chunk-pdf", sourceId: "src-pdf", title: "Brochure", text: "Units from AED 1,100,000 with a 60/40 plan.", kind: "file", similarity: 0.82, keyword: false, score: 0.02 }],
        answer: "The brochure says units start at AED 1,100,000.",
      });
      const priced = await desk.playgroundTurn(workspaceId, { text: "What does the brochure say about the payment plan?" });
      expect(priced.replies[0]).toMatchObject({ text: "Let me check that with an agent and come back to you.", grounding: "blocked" });
      expect(JSON.stringify(priced)).not.toContain("1,100,000");

      const id = await desk.playgroundTurn(workspaceId, { text: "Should I send you my Emirates ID number?" });
      expect(id.handoff).toBe(true);
      expect(id.events).toContain("handoff:id_document");

      await expect(desk.playgroundTurn(workspaceId, { text: "   " })).rejects.toMatchObject({ response: { code: "text_required" } });
      await expect(desk.playgroundTurn(workspaceId, { text: "x".repeat(1001) })).rejects.toMatchObject({ response: { code: "text_too_long" } });
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });
});

function deskOf(db: ReturnType<typeof tenantDb>) {
  return new DeskService(
    db as unknown as PrismaService,
    {} as WhatsAppService,
    new GeminiService(),
    { context: async () => null } as unknown as OnboardingService,
  );
}

function matchConversationWhere(row: Record<string, unknown>, where?: Record<string, unknown>): boolean {
  if (!where) return true;
  if (where.systemThread === false && row.systemThread === true) return false;
  if (Array.isArray(where.AND) && !where.AND.every((item) => matchConversationWhere(row, item as Record<string, unknown>))) {
    return false;
  }
  if (Array.isArray(where.OR) && !where.OR.some((item) => matchConversationWhere(row, item as Record<string, unknown>))) {
    return false;
  }
  for (const [key, value] of Object.entries(where)) {
    if (key === "AND" || key === "OR" || key === "systemThread") continue;
    if (!matchConversationField(row[key], value)) return false;
  }
  return true;
}

function matchConversationField(raw: unknown, value: unknown): boolean {
  if (value === null) return raw == null;
  if (value instanceof Date || typeof value !== "object") return raw === value;
  const filter = value as { gte?: Date; lte?: Date; not?: unknown };
  if ("not" in filter) return filter.not === null ? raw != null : raw !== filter.not;
  if (raw == null) return false;
  const at = new Date(raw as string).getTime();
  if (filter.gte != null && at < new Date(filter.gte).getTime()) return false;
  if (filter.lte != null && at > new Date(filter.lte).getTime()) return false;
  return true;
}

function tenantDb() {
  let seq = 0;
  const next = (prefix: string) => `${prefix}-${++seq}`;
  const settings = {
    id: 1,
    brokerageName: "Meridian Properties",
    slaMinutes: 10,
    shadowMode: false,
    managerName: "Hana",
    managerPhone: "+971500000099",
    rrCursor: 0,
    beforeMedianMinutes: 78,
    beforeUnansweredPct: 19,
    beforeSlowPct: 30,
    beforeLeadsPerMonth: 600,
    beforeCostPerLeadAed: 60,
    updatedAt: new Date(),
  };
  const workspaces: Array<Record<string, unknown>> = [];
  const users: Array<Record<string, unknown>> = [];
  const agents: Array<Record<string, unknown>> = [];
  const listings: Array<Record<string, unknown>> = [];
  const conversations: Array<Record<string, unknown>> = [];
  const messages: Array<Record<string, unknown>> = [];
  const consentEvents: Array<Record<string, unknown>> = [];
  const costs: Array<Record<string, unknown>> = [];
  const connections: Array<Record<string, unknown>> = [];
  const templates: Array<Record<string, unknown>> = [];
  const authTokens: Array<Record<string, unknown>> = [];
  const analyticsEvents: Array<Record<string, unknown>> = [];

  function memberRows(): Array<{ id: string; userId: string; workspaceId: string; role: string }> {
    return users.flatMap((user) =>
      ((user.memberships as Array<{ id: string; workspaceId: string; role: string }> | undefined) ?? []).map((row) => ({
        ...row,
        userId: String(user.id),
      })),
    );
  }

  function conversationBy(where: {
    id?: string;
    leadPhone?: string;
    workspaceId_leadPhone?: { workspaceId: string; leadPhone: string };
  }) {
    if (where.workspaceId_leadPhone) {
      const key = where.workspaceId_leadPhone;
      return conversations.find((row) => row.workspaceId === key.workspaceId && row.leadPhone === key.leadPhone) ?? null;
    }
    if (where.leadPhone) return conversations.find((row) => row.leadPhone === where.leadPhone) ?? null;
    if (where.id) return conversations.find((row) => row.id === where.id) ?? null;
    return null;
  }

  function withInclude(
    row: Record<string, unknown>,
    include?: { messages?: { orderBy?: { createdAt?: string }; take?: number } | boolean; assignedAgent?: boolean; costs?: boolean },
    select?: Record<string, boolean>,
  ) {
    if (select) {
      const picked: Record<string, unknown> = {};
      for (const [key, on] of Object.entries(select)) if (on) picked[key] = row[key];
      return picked;
    }
    if (!include) return row;
    const related = messages.filter((message) => message.conversationId === row.id);
    const ordered = [...related].sort(
      (a, b) => new Date(String(a.createdAt)).getTime() - new Date(String(b.createdAt)).getTime(),
    );
    const messageQuery = include.messages && typeof include.messages === "object" ? include.messages : null;
    const shown = messageQuery?.orderBy?.createdAt === "desc" ? [...ordered].reverse() : ordered;
    const limited = messageQuery?.take ? shown.slice(0, messageQuery.take) : shown;
    return {
      ...row,
      assignedAgent: include.assignedAgent ? agents.find((agent) => agent.id === row.assignedAgentId) ?? null : undefined,
      messages: include.messages ? limited : undefined,
      costs: include.costs ? costs.filter((cost) => cost.conversationId === row.id) : undefined,
    };
  }

  const api = {
    lastConversationFindMany: null as null | {
      where?: Record<string, unknown>;
      take?: number;
      orderBy?: Record<string, string>;
    },
    users,
    connections,
    analyticsEvents,
    costs,
    workspaceRows: () => workspaces,
    consentEvents,
    lastGroupBy: null as null | { by?: string[]; where?: { workspaceId?: string; systemThread?: boolean; status?: { in?: string[] } } },
    messageQueries: [] as Array<{ where?: { phone?: string; direction?: string; conversation?: { workspaceId?: string } } }>,
    settings: {
      findUnique: async () => settings,
      findUniqueOrThrow: async () => settings,
      create: async ({ data }: { data: Record<string, unknown> }) => Object.assign(settings, data),
      update: async ({ data }: { data: Record<string, unknown> }) => Object.assign(settings, data),
    },
    workspace: {
      findUnique: async ({ where }: { where: { id?: string; slug?: string } }) =>
        workspaces.find((row) => (where.id ? row.id === where.id : row.slug === where.slug)) ?? null,
      findMany: async () => [...workspaces],
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: data.id ?? next("ws"), createdAt: new Date(), updatedAt: new Date(), ...data };
        workspaces.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = workspaces.find((item) => item.id === where.id);
        if (!row) throw new Error("missing workspace");
        for (const [key, value] of Object.entries(data)) {
          if (value !== undefined) row[key] = value;
        }
        return row;
      },
    },
    user: {
      findUnique: async ({ where }: { where: { email?: string; id?: string } }) =>
        users.find((row) => (where.id ? row.id === where.id : row.email === where.email)) ?? null,
      findMany: async ({ where }: { where?: { workspaceId?: string } } = {}) =>
        users.filter((row) => !where?.workspaceId || row.workspaceId === where.workspaceId),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const { memberships: nested, ...fields } = data as { memberships?: { create: { workspaceId: string; role: string } } };
        const row: Record<string, unknown> = { id: next("user"), createdAt: new Date(), sessionVersion: 0, ...fields };
        if (nested?.create) row.memberships = [{ id: next("mb"), ...nested.create }];
        users.push(row as (typeof users)[number]);
        return row;
      },
      update: async ({ where, data }: { where: { email?: string; id?: string }; data: Record<string, unknown> }) => {
        const row = users.find((item) => (where.id ? item.id === where.id : item.email === where.email));
        if (!row) throw new Error("missing user");
        Object.assign(row, data);
        return row;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const index = users.findIndex((item) => item.id === where.id);
        if (index < 0) throw new Error("missing user");
        return users.splice(index, 1)[0];
      },
      upsert: async ({
        where,
        update,
        create,
      }: {
        where: { email: string };
        update: Record<string, unknown>;
        create: Record<string, unknown>;
      }) => {
        const existing = users.find((row) => row.email === where.email);
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const row = { id: next("user"), ...create };
        users.push(row);
        return row;
      },
    },
    membership: {
      findUnique: async ({ where }: { where: { userId_workspaceId: { userId: string; workspaceId: string } } }) =>
        memberRows().find(
          (row) => row.userId === where.userId_workspaceId.userId && row.workspaceId === where.userId_workspaceId.workspaceId,
        ) ?? null,
      findMany: async ({ where, include }: { where: { userId?: string; workspaceId?: string; role?: string }; include?: { user?: unknown } }) =>
        memberRows()
          .filter(
            (row) =>
              (where.userId === undefined || row.userId === where.userId) &&
              (where.workspaceId === undefined || row.workspaceId === where.workspaceId) &&
              (where.role === undefined || row.role === where.role),
          )
          .map((row) => (include?.user ? { ...row, user: users.find((item) => item.id === row.userId) ?? null } : row)),
      count: async ({ where }: { where: { workspaceId: string; role?: string } }) =>
        memberRows().filter((row) => row.workspaceId === where.workspaceId && (where.role === undefined || row.role === where.role)).length,
      create: async ({ data }: { data: { userId: string; workspaceId: string; role: string } }) => {
        const owner = users.find((row) => row.id === data.userId) as Record<string, unknown> | undefined;
        if (!owner) throw new Error("missing user");
        const row = { id: next("mb"), workspaceId: data.workspaceId, role: data.role };
        owner.memberships = [...((owner.memberships as unknown[]) ?? []), row];
        return { ...row, userId: data.userId };
      },
      delete: async ({ where }: { where: { id: string } }) => {
        for (const user of users as Array<Record<string, unknown>>) {
          const rows = (user.memberships as Array<{ id: string }> | undefined) ?? [];
          if (rows.some((row) => row.id === where.id)) user.memberships = rows.filter((row) => row.id !== where.id);
        }
        return { id: where.id };
      },
    },
    agent: {
      count: async ({ where }: { where?: { workspaceId?: string } } = {}) =>
        agents.filter((row) => !where?.workspaceId || row.workspaceId === where.workspaceId).length,
      findMany: async ({ where }: { where?: { workspaceId?: string } } = {}) =>
        agents
          .filter((row) => !where?.workspaceId || row.workspaceId === where.workspaceId)
          .sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder)),
      findUnique: async ({ where }: { where: { id: string } }) => agents.find((row) => row.id === where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = agents.find((item) => item.id === where.id);
        if (!row) throw new Error("missing agent");
        Object.assign(row, Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)));
        return row;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: next("agent"), active: true, sortOrder: agents.length + 1, ...data };
        agents.push(row);
        return row;
      },
      createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
        for (const row of data) agents.push({ ...row });
        return { count: data.length };
      },
      deleteMany: async ({ where }: { where?: { workspaceId?: string } } = {}) => {
        for (let i = agents.length - 1; i >= 0; i -= 1) {
          if (!where?.workspaceId || agents[i].workspaceId === where.workspaceId) agents.splice(i, 1);
        }
        return { count: 0 };
      },
    },
    listing: {
      count: async ({ where }: { where?: { workspaceId?: string } } = {}) =>
        listings.filter((row) => !where?.workspaceId || row.workspaceId === where.workspaceId).length,
      findMany: async ({ where }: { where?: { workspaceId?: string; active?: boolean } } = {}) =>
        listings
          .filter((row) => !where?.workspaceId || row.workspaceId === where.workspaceId)
          .filter((row) => where?.active === undefined || row.active === where.active)
          .sort((a, b) => String(a.ref).localeCompare(String(b.ref))),
      findFirst: async ({ where }: { where: { workspaceId?: string; ref?: string } }) =>
        listings.find((row) => row.workspaceId === where.workspaceId && row.ref === where.ref) ?? null,
      findUnique: async ({ where }: { where: { ref?: string; id?: string } }) =>
        listings.find((row) => (where.id ? row.id === where.id : row.ref === where.ref)) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: next("lst"), active: true, ...data };
        listings.push(row);
        return row;
      },
      createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
        for (const row of data) listings.push({ id: next("lst"), active: true, ...row });
        return { count: data.length };
      },
      update: async ({ where, data }: { where: { id?: string; ref?: string }; data: Record<string, unknown> }) => {
        const row = listings.find((item) => (where.id ? item.id === where.id : item.ref === where.ref));
        if (!row) throw new Error("missing listing");
        Object.assign(row, Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)));
        return row;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { workspaceId?: string; ref?: string };
        data: Record<string, unknown>;
      }) => {
        for (const row of listings) {
          if (where.workspaceId && row.workspaceId !== where.workspaceId) continue;
          if (where.ref && row.ref !== where.ref) continue;
          Object.assign(row, data);
        }
        return { count: 0 };
      },
      deleteMany: async ({ where }: { where?: { workspaceId?: string } } = {}) => {
        for (let i = listings.length - 1; i >= 0; i -= 1) {
          if (!where?.workspaceId || listings[i].workspaceId === where.workspaceId) listings.splice(i, 1);
        }
        return { count: 0 };
      },
    },
    conversation: {
      findUnique: async ({
        where,
        include,
        select,
      }: {
        where: { id?: string; leadPhone?: string; workspaceId_leadPhone?: { workspaceId: string; leadPhone: string } };
        include?: { messages?: boolean; costs?: boolean; assignedAgent?: boolean };
        select?: Record<string, boolean>;
      }) => {
        const row = conversationBy(where);
        if (!row) return null;
        return withInclude(row, include, select);
      },
      findMany: async (args: {
        where?: Record<string, unknown>;
        include?: { messages?: { orderBy?: { createdAt?: string }; take?: number }; assignedAgent?: boolean };
        orderBy?: { createdAt?: "asc" | "desc" };
        take?: number;
      } = {}) => {
        api.lastConversationFindMany = args;
        let rows = conversations.filter((row) => matchConversationWhere(row, args.where));
        rows =
          args.orderBy?.createdAt === "asc"
            ? [...rows].sort((a, b) => new Date(String(a.createdAt)).getTime() - new Date(String(b.createdAt)).getTime())
            : [...rows].sort((a, b) => new Date(String(b.updatedAt)).getTime() - new Date(String(a.updatedAt)).getTime());
        if (typeof args.take === "number") rows = rows.slice(0, args.take);
        return rows.map((row) => withInclude(row, args.include));
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: next("conv"),
          firstInboundAt: null,
          firstReplyAt: null,
          handedOffAt: null,
          agentAckAt: null,
          slaAlertedAt: null,
          leadName: null,
          assignedAgentId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        conversations.push(row);
        return row;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where?: { id?: string; workspaceId?: string; slaAlertedAt?: null };
        data: Record<string, unknown>;
      }) => {
        let count = 0;
        for (const row of conversations) {
          if (where?.id && row.id !== where.id) continue;
          if (where?.workspaceId && row.workspaceId !== where.workspaceId) continue;
          if (where?.slaAlertedAt === null && row.slaAlertedAt != null) continue;
          Object.assign(row, data, { updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = conversations.find((item) => item.id === where.id);
        if (!row) {
          const error = new Error("P2025") as Error & { code: string };
          error.code = "P2025";
          throw error;
        }
        Object.assign(row, data, { updatedAt: new Date() });
        return row;
      },
      deleteMany: async ({ where }: { where?: { workspaceId?: string } } = {}) => {
        for (let i = conversations.length - 1; i >= 0; i -= 1) {
          if (!where?.workspaceId || conversations[i].workspaceId === where.workspaceId) conversations.splice(i, 1);
        }
        return { count: 0 };
      },
      groupBy: async (args: {
        by?: string[];
        where?: { workspaceId?: string; systemThread?: boolean; status?: { in?: string[] }; assignedAgentId?: { not: null } };
      }) => {
        api.lastGroupBy = args;
        const rows = conversations.filter((row) => {
          if (args.where?.workspaceId && row.workspaceId !== args.where.workspaceId) return false;
          if (args.where?.systemThread === false && row.systemThread === true) return false;
          if (args.where?.status?.in && !args.where.status.in.includes(String(row.status))) return false;
          if (!row.assignedAgentId) return false;
          return true;
        });
        const counts = new Map<string, number>();
        for (const row of rows) counts.set(String(row.assignedAgentId), (counts.get(String(row.assignedAgentId)) ?? 0) + 1);
        return [...counts.entries()].map(([assignedAgentId, count]) => ({ assignedAgentId, _count: { _all: count } }));
      },
    },
    message: {
      findUnique: async ({ where }: { where: { waMessageId?: string; id?: string } }) =>
        messages.find((row) => (where.waMessageId ? row.waMessageId === where.waMessageId : row.id === where.id)) ?? null,
      findFirst: async (args: { where?: { phone?: string; direction?: string; conversation?: { workspaceId?: string } } } = {}) => {
        api.messageQueries.push(args);
        return null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (!conversations.some((row) => row.id === data.conversationId)) {
          const error = new Error("P2003") as Error & { code: string };
          error.code = "P2003";
          throw error;
        }
        const row = { id: next("msg"), createdAt: new Date(), ...data };
        messages.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = messages.find((item) => item.id === where.id);
        if (!row) throw new Error("missing message");
        Object.assign(row, data);
        return row;
      },
      deleteMany: async ({ where }: { where?: { conversation?: { workspaceId?: string } } } = {}) => {
        const workspaceId = where?.conversation?.workspaceId;
        const drop = new Set(
          conversations.filter((row) => !workspaceId || row.workspaceId === workspaceId).map((row) => row.id),
        );
        for (let i = messages.length - 1; i >= 0; i -= 1) {
          if (!workspaceId || drop.has(messages[i].conversationId)) messages.splice(i, 1);
        }
        return { count: 0 };
      },
    },
    costEvent: {
      findMany: async ({ where }: { where?: { workspaceId?: string; createdAt?: { gte?: Date; lt?: Date } } } = {}) =>
        costs.filter((row) => {
          if (where?.workspaceId && row.workspaceId !== where.workspaceId) return false;
          const at = new Date(String(row.createdAt ?? new Date()));
          if (where?.createdAt?.gte && at < where.createdAt.gte) return false;
          if (where?.createdAt?.lt && at >= where.createdAt.lt) return false;
          return true;
        }),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: next("cost"), usd: 0, inputTokens: 0, outputTokens: 0, kind: "whatsapp", createdAt: new Date(), ...data };
        costs.push(row);
        return row;
      },
      aggregate: async () => ({ _sum: { usd: 0 } }),
      deleteMany: async ({ where }: { where?: { workspaceId?: string } } = {}) => {
        for (let i = costs.length - 1; i >= 0; i -= 1) {
          if (!where?.workspaceId || costs[i].workspaceId === where.workspaceId) costs.splice(i, 1);
        }
        return { count: 0 };
      },
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(api),
    analyticsEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        analyticsEvents.push(data);
        return data;
      },
    },
    whatsAppConnection: {
      findUnique: async ({
        where,
      }: {
        where: { id?: string; phoneNumberId?: string; wabaId?: string; workspaceId?: string; settingsId?: number };
      }) =>
        connections.find((row) => {
          if (where.id) return row.id === where.id;
          if (where.phoneNumberId) return row.phoneNumberId === where.phoneNumberId;
          if (where.wabaId) return row.wabaId === where.wabaId;
          if (typeof where.settingsId === "number") return row.settingsId === where.settingsId;
          if (where.workspaceId) return row.workspaceId === where.workspaceId;
          return false;
        }) ?? null,
      findMany: async ({ where }: { where?: { workspaceId?: string; wabaId?: string } } = {}) =>
        connections.filter(
          (row) => (!where?.workspaceId || row.workspaceId === where.workspaceId) && (!where?.wabaId || row.wabaId === where.wabaId),
        ),
      update: async ({ where, data }: { where: { id?: string; workspaceId?: string }; data: Record<string, unknown> }) => {
        const row = connections.find((item) => (where.id ? item.id === where.id : item.workspaceId === where.workspaceId));
        if (!row) throw new Error("missing connection");
        Object.assign(row, data);
        return row;
      },
      deleteMany: async ({ where }: { where?: { workspaceId?: string; id?: string } } = {}) => {
        let count = 0;
        for (let i = connections.length - 1; i >= 0; i -= 1) {
          if (where?.workspaceId && connections[i].workspaceId !== where.workspaceId) continue;
          if (where?.id && connections[i].id !== where.id) continue;
          connections.splice(i, 1);
          count += 1;
        }
        return { count };
      },
    },
    whatsAppTemplate: {
      findMany: async ({ where }: { where?: { workspaceId?: string } } = {}) =>
        templates.filter((row) => !where?.workspaceId || row.workspaceId === where.workspaceId),
      findUnique: async ({
        where,
      }: {
        where: { id?: string; workspaceId_name_language?: { workspaceId: string; name: string; language: string } };
      }) => {
        const key = where.workspaceId_name_language;
        if (key) {
          return (
            templates.find((row) => row.workspaceId === key.workspaceId && row.name === key.name && row.language === key.language) ??
            null
          );
        }
        return templates.find((row) => row.id === where.id) ?? null;
      },
    },
    authToken: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: next("tok"), usedAt: null, createdAt: new Date(), ...data };
        authTokens.push(row);
        return row;
      },
      findUnique: async ({ where }: { where: { tokenHash?: string; id?: string } }) =>
        authTokens.find((row) => (where.tokenHash ? row.tokenHash === where.tokenHash : row.id === where.id)) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = authTokens.find((item) => item.id === where.id);
        if (!row) throw new Error("missing token");
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }: { where: { id?: string; email?: string; kind?: string; usedAt?: null }; data: Record<string, unknown> }) => {
        const rows = authTokens.filter((item) => {
          if (where.id !== undefined && item.id !== where.id) return false;
          if (where.email !== undefined && item.email !== where.email) return false;
          if (where.kind !== undefined && item.kind !== where.kind) return false;
          return where.usedAt !== null || item.usedAt === null;
        });
        for (const row of rows) Object.assign(row, data);
        return { count: rows.length };
      },
      findMany: async ({ where }: { where?: { workspaceId?: string } } = {}) =>
        authTokens.filter((row) => !where?.workspaceId || row.workspaceId === where.workspaceId),
    },
    consentEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: next("consent"), createdAt: new Date(), language: null, conversationId: null, ...data };
        consentEvents.push(row);
        return row;
      },
      findMany: async ({
        where,
        take,
      }: {
        where?: { workspaceId?: string };
        take?: number;
      } = {}) => {
        const rows = consentEvents
          .filter((row) => !where?.workspaceId || row.workspaceId === where.workspaceId)
          .sort((a, b) => new Date(String(a.createdAt)).getTime() - new Date(String(b.createdAt)).getTime());
        return typeof take === "number" ? rows.slice(0, take) : rows;
      },
    },
    knowledgeSource: {
      findMany: async () => [],
    },
  };
  return Object.assign(api, { templates, authTokens, costs, conversations, messages });
}
