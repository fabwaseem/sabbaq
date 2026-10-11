import "reflect-metadata";
import { ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { BillingService } from "../src/modules/billing/billing";
import { LlmService } from "../src/modules/llm/llm";
import { safeAuditMeta } from "../src/modules/common/audit";
import { authorizeAdmin } from "../src/modules/admin/admin-perm";
import { type AdminSessionStore } from "../src/modules/admin/admin-session";
import { signAdminSession, type AdminUserRow, type AdminUserStore } from "../src/modules/admin/admin-users";
import { checkoutOpen, flagEnabled, flagSetAudit, killOn, sendUnlessKilled, setFlag, type FlagRow, type FlagStore } from "../src/modules/admin/flags";

const SECRET = "test-secret";

function memory() {
  const rows: FlagRow[] = [];
  const store: FlagStore = {
    featureFlag: {
      findMany: async ({ where }) => rows.filter((row) => !where.key || row.key === where.key),
      create: async ({ data }) => {
        const row: FlagRow = { id: `flag_${rows.length + 1}`, updatedAt: new Date(), ...data };
        rows.push(row);
        return row;
      },
      update: async ({ where, data }) => {
        const row = rows.find((item) => item.id === where.id);
        if (!row) throw new Error("missing");
        row.enabled = data.enabled;
        row.updatedBy = data.updatedBy;
        return row;
      },
    },
  };
  return { store, rows };
}

describe("admin kill switches", () => {
  it("skips Meta when sends are killed and sees a flip on the next read", async () => {
    const { store } = memory();
    expect(await killOn(store, "kill.sends")).toBe(false);
    const calls: string[] = [];
    const open = await sendUnlessKilled({ killed: false, send: async () => { calls.push("meta"); return "wamid"; } });
    expect(open).toEqual({ status: "sent", waMessageId: "wamid" });
    await setFlag(store, { key: "kill.sends", enabled: true, updatedBy: "owner@getsabbaq.com" });
    expect(await killOn(store, "kill.sends")).toBe(true);
    const paused = await sendUnlessKilled({ killed: true, send: async () => { calls.push("meta"); return "wamid"; } });
    expect(paused).toEqual({ status: "not_sent", waMessageId: null, reason: "sends_paused" });
    expect(calls).toEqual(["meta"]);
    const audit = flagSetAudit("owner@getsabbaq.com", "kill.sends", true);
    expect(safeAuditMeta(audit.meta)).toEqual({ key: "kill.sends", enabled: true });
  });

  it("closes checkout while the env is on, and a flag cannot open it while the env is off", async () => {
    const { store } = memory();
    await setFlag(store, { key: "kill.checkout", enabled: true, updatedBy: "owner@getsabbaq.com" });
    expect(checkoutOpen(true, await killOn(store, "kill.checkout"))).toBe(false);
    expect(checkoutOpen(false, false)).toBe(false);
    const previous = process.env.BILLING_CHECKOUT_ENABLED;
    process.env.BILLING_CHECKOUT_ENABLED = "true";
    try {
      const billing = new BillingService(store as never);
      await expect(billing.checkout("ws_1", { plan: "growth", interval: "month" })).rejects.toBeInstanceOf(ServiceUnavailableException);
      process.env.BILLING_CHECKOUT_ENABLED = "false";
      await setFlag(store, { key: "billing.checkout", enabled: true, updatedBy: "owner@getsabbaq.com" });
      expect(await flagEnabled(store, "billing.checkout")).toBe(true);
      await expect(billing.checkout("ws_1", { plan: "growth", interval: "month" })).rejects.toBeInstanceOf(ServiceUnavailableException);
    } finally {
      if (previous === undefined) delete process.env.BILLING_CHECKOUT_ENABLED;
      else process.env.BILLING_CHECKOUT_ENABLED = previous;
    }
  });

  it("resolves the model to off when kill.llm is on and refuses ops on the kill route", async () => {
    const { store } = memory();
    await setFlag(store, { key: "kill.llm", enabled: true, updatedBy: "owner@getsabbaq.com" });
    const llm = new LlmService({} as never, {} as never, store as never);
    await expect(llm.providerNow()).resolves.toBe("off");
    const ops: AdminUserRow = { id: "adm_ops", email: "ops@getsabbaq.com", passwordHash: "x", role: "ops", sessionVersion: 0, disabledAt: null };
    const sessions: AdminUserStore & AdminSessionStore = {
      adminUser: { count: async () => 1, findUnique: async () => ops, create: async () => ops, update: async () => ops },
      adminSession: {
        create: async () => null,
        findUnique: async () => ({ sid: "sid_ops", adminUserId: ops.id, expiresAt: new Date(Date.now() + 60_000), ip: null, userAgent: null, createdAt: new Date() }),
        delete: async () => null,
      },
    };
    const cookie = `sabbaq_admin=${signAdminSession(ops, SECRET, { sid: "sid_ops" })}`;
    await expect(authorizeAdmin({ method: "POST", cookieHeader: cookie, action: "kill.write", secret: SECRET, store: sessions })).rejects.toBeInstanceOf(ForbiddenException);
  });
});
