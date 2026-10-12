import { BadRequestException, ConflictException, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ADMIN_LIMITS } from "../src/modules/admin/admin-demo";
import { AdminConsoleController } from "../src/modules/admin/admin-console.controller";
import { isAdjustmentId, parseRefund } from "../src/modules/admin/admin-console";
import { AuditLog } from "../src/modules/common/audit";
import { BillingService, GUARANTEE_MEDIAN_MS, guaranteeFacts } from "../src/modules/billing/billing";
import type { DeskService } from "../src/modules/desk/desk.service";
import type { PrismaService } from "../src/modules/common/prisma.service";
import { permissionFor } from "../src/modules/auth/product-auth";

const KEY = "k".repeat(ADMIN_LIMITS.keyMin);
const ACTOR = "waseem@example.com";
const PHONE = "+971501234567";
const ADJ = "adj_01h8z3k4m5n6p7q8r9s0t1v2w3";
const LIVE = new Date("2026-10-01T00:00:00.000Z");

function req(headers: Record<string, string> = {}) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { ip: "10.0.0.5", header: (name: string) => lower[name.toLowerCase()] } as never;
}

const authed = () => req({ authorization: `Bearer ${KEY}`, "x-admin-actor": ACTOR });

interface Lead {
  id: string;
  workspaceId: string;
  phone: string;
  status: string;
  channel: string;
  isTest: boolean;
  systemThread: boolean;
  createdAt: Date;
  firstInboundAt: Date | null;
  firstReplyAt: Date | null;
  sourceReceivedAt?: Date | null;
  source?: string | null;
}

function paced(count: number, replyAfterMs: number | null): Lead[] {
  return Array.from({ length: count }, (_, index) => lead(`p${index}`, new Date(Date.UTC(2026, 9, 2, 8, index)).toISOString(), replyAfterMs));
}

function lead(id: string, inbound: string, replyAfterMs: number | null, extra: Partial<Lead> = {}): Lead {
  const at = new Date(inbound);
  return {
    id,
    workspaceId: "ws-1",
    phone: PHONE,
    status: "qualifying",
    channel: "whatsapp",
    isTest: false,
    systemThread: false,
    createdAt: at,
    firstInboundAt: at,
    firstReplyAt: replyAfterMs === null ? null : new Date(at.getTime() + replyAfterMs),
    ...extra,
  };
}

function fakeDb(leads: Lead[] = []) {
  const audits: Array<Record<string, unknown> & { id: string; createdAt: Date }> = [];
  const locks: string[] = [];
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>): boolean =>
    Object.entries(where).every(([key, value]) => {
      if (key === "OR") return (value as Array<Record<string, unknown>>).some((clause) => matches(row, clause));
      return row[key] === value;
    });
  const client = {
    workspace: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === "ws-1"
          ? { id: "ws-1", slug: "palm", brandName: "Palm", plan: "growth", billingStatus: "active", liveSince: LIVE, timezone: "Asia/Dubai" }
          : null,
    },
    conversation: {
      findMany: async ({
        where,
      }: {
        where: {
          workspaceId: string;
          channel: string;
          firstInboundAt?: { gte: Date; lte: Date };
          OR?: Array<{ firstInboundAt?: { gte: Date; lte: Date }; sourceReceivedAt?: { gte: Date; lte: Date } }>;
        };
      }) =>
        leads.filter((row) => {
          if (row.workspaceId !== where.workspaceId || row.channel !== where.channel || row.isTest || row.systemThread) return false;
          const ranges = where.OR ?? [{ firstInboundAt: where.firstInboundAt }];
          return ranges.some((clause) => {
            const range = clause.sourceReceivedAt ?? clause.firstInboundAt;
            const at = clause.sourceReceivedAt ? row.sourceReceivedAt : row.firstInboundAt;
            return Boolean(range && at && at >= range.gte && at <= range.lte);
          });
        }),
    },
    auditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `aud-${audits.length + 1}`, createdAt: new Date("2026-11-05T10:00:00.000Z"), ...data };
        audits.push(row);
        return row;
      },
      findMany: async ({ where }: { where: Record<string, unknown> }) => audits.filter((row) => matches(row, where)),
    },
    $queryRawUnsafe: async (sql: string) => {
      locks.push(sql);
      return [{ locked: "" }];
    },
    $transaction: async <T>(run: (tx: unknown) => Promise<T>) => await run(client),
  };
  return { client, audits, locks };
}

function setup(leads: Lead[] = []) {
  const db = fakeDb(leads);
  const billing = new BillingService(db.client as unknown as PrismaService);
  const controller = new AdminConsoleController(
    { guarantee: billing } as unknown as DeskService,
    new AuditLog(db.client as unknown as PrismaService),
    db.client as unknown as PrismaService,
  );
  return { ...db, billing, controller };
}

beforeEach(() => {
  process.env.ADMIN_API_KEY = KEY;
});

afterEach(() => {
  delete process.env.ADMIN_API_KEY;
});

describe("guarantee facts", () => {
  const minute = 60_000;

  it("uses the strict median over live WhatsApp leads in the Dubai month, unanswered counted as slowest", () => {
    const facts = guaranteeFacts(
      [
        { ...lead("a", "2026-10-03T08:00:00.000Z", 1 * minute), agentId: null, agentName: null, handedOffAt: null, agentAckAt: null, slaAlerted: false, viewingRequested: false, viewingConfirmed: false, handoffReason: null },
        { ...lead("b", "2026-10-04T08:00:00.000Z", 2 * minute), agentId: null, agentName: null, handedOffAt: null, agentAckAt: null, slaAlerted: false, viewingRequested: false, viewingConfirmed: false, handoffReason: null },
        { ...lead("c", "2026-10-05T08:00:00.000Z", null), agentId: null, agentName: null, handedOffAt: null, agentAckAt: null, slaAlerted: false, viewingRequested: false, viewingConfirmed: false, handoffReason: null },
      ],
      "2026-10",
      "Asia/Dubai",
      LIVE,
    );
    expect(facts).toMatchObject({ leads: 3, answered: 2, unanswered: 1, medianFirstReplyMs: 2 * minute, medianUnanswered: false, verdict: "keep", applies: false });
  });

  it("says refund when at least 20 leads have a median that is not under 5 minutes, or the median lead was never answered", async () => {
    const slow = setup(paced(20, GUARANTEE_MEDIAN_MS));
    expect(await slow.billing.guaranteeReport("ws-1", "2026-10")).toMatchObject({ verdict: "refund", applies: true, leads: 20 });

    const silent = setup(paced(20, null));
    const report = await silent.billing.guaranteeReport("ws-1", "2026-10");
    expect(report).toMatchObject({ verdict: "refund", medianUnanswered: true, medianFirstReplyMs: null, applies: true });
  });

  it("counts an approved email lead from receipt to the first WhatsApp message, once per contact", () => {
    const received = new Date("2026-10-03T08:00:00.000Z");
    const blank = {
      agentId: null,
      agentName: null,
      handedOffAt: null,
      agentAckAt: null,
      slaAlerted: false,
      viewingRequested: false,
      viewingConfirmed: false,
      handoffReason: null,
    };
    const email = {
      ...lead("email", received.toISOString(), null),
      ...blank,
      firstInboundAt: null,
      firstReplyAt: new Date(received.getTime() + 4 * minute),
      contactStartedAt: received,
      source: "property_finder",
    };
    expect(guaranteeFacts([email], "2026-10", "Asia/Dubai", LIVE, false).leads).toBe(0);
    expect(guaranteeFacts([email], "2026-10", "Asia/Dubai", LIVE, true)).toMatchObject({ leads: 1, medianFirstReplyMs: 4 * minute });

    const whatsappAt = new Date(received.getTime() + 10 * minute);
    const both = {
      ...lead("both", whatsappAt.toISOString(), null),
      ...blank,
      firstReplyAt: new Date(whatsappAt.getTime() + 2 * minute),
      contactStartedAt: received,
      source: "bayut",
    };
    expect(guaranteeFacts([both], "2026-10", "Asia/Dubai", LIVE, true).medianFirstReplyMs).toBe(12 * minute);
    expect(guaranteeFacts([both], "2026-10", "Asia/Dubai", LIVE, false).medianFirstReplyMs).toBe(2 * minute);
  });

  it("does not qualify a shadow-only month, and ignores test, simulator and out-of-month leads", async () => {
    const { billing } = setup([
      lead("shadow", "2026-09-20T08:00:00.000Z", null),
      lead("test", "2026-10-03T08:00:00.000Z", null, { isTest: true }),
      lead("sim", "2026-10-03T08:00:00.000Z", null, { channel: "simulator" }),
      lead("next", "2026-10-31T20:30:00.000Z", null),
    ]);
    const report = await billing.guaranteeReport("ws-1", "2026-10");
    expect(report).toMatchObject({ leads: 0, verdict: "no_live_leads", from: "2026-09-30T20:00:00.000Z", to: "2026-10-31T19:59:59.999Z" });
    const september = await billing.guaranteeReport("ws-1", "2026-09");
    expect(september.verdict).toBe("no_live_leads");
  });

  it("never returns the lead's phone", async () => {
    const { billing } = setup([lead("a", "2026-10-03T08:00:00.000Z", 1000)]);
    expect(JSON.stringify(await billing.guaranteeReport("ws-1", "2026-10"))).not.toContain(PHONE);
  });
});

describe("guarantee refund record", () => {
  it("only an admin-key caller can post the adjustment id", async () => {
    const { controller, audits } = setup();
    const body = { workspaceId: "ws-1", month: "2026-10", medianMs: 400000, adjustmentId: ADJ };
    await expect(controller.recordRefund(req({ "x-admin-actor": ACTOR }), body)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      controller.recordRefund(req({ authorization: "Bearer wrong-key-wrong-key-wrong-key-xx", "x-admin-actor": ACTOR }), body),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(controller.recordRefund(req({ cookie: "sb_session=owner", "x-admin-actor": ACTOR }), body)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(controller.guarantee(req({ "x-admin-actor": ACTOR }), "ws-1", "2026-10")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(audits).toHaveLength(0);
    expect(permissionFor("POST", "/v1/billing/refund")).toBe("deny");
  });

  it("records billing.refund with the adjustment id and no lead data, and it shows in the list", async () => {
    const { controller, audits, locks } = setup([lead("a", "2026-10-03T08:00:00.000Z", 1000)]);
    const result = await controller.recordRefund(authed(), { workspaceId: "ws-1", month: "2026-10", medianMs: "400000", adjustmentId: ADJ.toUpperCase().replace("ADJ_", "adj_") });
    expect(result.refund).toMatchObject({ workspaceId: "ws-1", adjustmentId: ADJ, month: "2026-10", medianMs: 400000, actorEmail: ACTOR });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: "billing.refund", workspaceId: "ws-1", targetId: ADJ, ip: "10.0.0.5" });
    expect(audits[0].meta).toEqual({ adjustmentId: ADJ, month: "2026-10", medianMs: 400000, slug: "palm" });
    expect(JSON.stringify(audits[0])).not.toContain(PHONE);
    expect(locks).toHaveLength(1);
    const listed = await controller.refunds(authed());
    expect(listed.refunds.map((row) => row.adjustmentId)).toEqual([ADJ]);
    const report = await controller.guarantee(authed(), "ws-1", "2026-10");
    expect(report.report.refunds).toHaveLength(1);
  });

  it("refuses a second refund for the workspace and a reused adjustment id", async () => {
    const { controller, audits } = setup();
    await controller.recordRefund(authed(), { workspaceId: "ws-1", month: "2026-10", medianMs: 400000, adjustmentId: ADJ });
    await expect(
      controller.recordRefund(authed(), { workspaceId: "ws-1", month: "2026-11", medianMs: 400000, adjustmentId: "adj_01h8z3k4m5n6p7q8r9s0t1v2w4" }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(controller.recordRefund(authed(), { workspaceId: "ws-1", month: "2026-10", medianMs: null, adjustmentId: ADJ })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(audits).toHaveLength(1);
  });

  it("validates the body and the workspace", async () => {
    const { controller } = setup();
    await expect(controller.recordRefund(authed(), { workspaceId: "ws-1", month: "2026-13", adjustmentId: ADJ })).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.recordRefund(authed(), { workspaceId: "ws-1", month: "2026-10", adjustmentId: "txn_123" })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(controller.recordRefund(authed(), { workspaceId: "ws-1", month: "2026-10", medianMs: -1, adjustmentId: ADJ })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(controller.recordRefund(authed(), { workspaceId: "nope", month: "2026-10", adjustmentId: ADJ })).rejects.toBeInstanceOf(NotFoundException);
    await expect(controller.guarantee(authed(), "ws-1", "October")).rejects.toBeInstanceOf(BadRequestException);
    expect(isAdjustmentId(ADJ)).toBe(true);
    expect(isAdjustmentId("adj_short")).toBe(false);
    expect(parseRefund({ workspaceId: "ws-1", month: "2026-10", adjustmentId: ADJ, medianMs: "" })).toEqual({
      ok: true,
      value: { workspaceId: "ws-1", month: "2026-10", adjustmentId: ADJ, medianMs: null },
    });
  });
});
