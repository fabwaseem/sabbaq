import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { AdminDemoDeskController } from "../src/admin-demo.controller";
import { AdminSalesController, presentDemo } from "../src/admin/sales.controller";

const row = {
  id: "abcd1234",
  createdAt: new Date("2026-10-01T00:00:00.000Z"),
  name: "A",
  brokerage: "B",
  whatsapp: "+971501112233",
  agents: "1-10",
  leadVolume: null,
  locale: "en",
  status: "new",
  notes: null,
  statusUpdatedAt: null,
  updatedAt: new Date("2026-10-01T00:00:00.000Z"),
  updatedBy: null,
  utm: { source: "site" },
};

describe("admin sales desk", () => {
  it("rejects a bad status, audits the change, and masks WhatsApp for readonly", async () => {
    expect(presentDemo({ whatsapp: "+971501112233" }, "readonly").whatsapp).toBe("••••2233");
    expect(presentDemo({ whatsapp: "+971501112233" }, "owner").whatsapp).toBe("+971501112233");
    const audits: string[] = [];
    const writes: unknown[] = [];
    const sales = new AdminSalesController(
      {
        demoRequest: {
          findUnique: async () => ({ id: row.id }),
          update: async (args: { data: unknown }) => {
            writes.push(args.data);
            return { ...row, status: "contacted" };
          },
        },
      } as never,
      { record: async (input: { action: string }) => { audits.push(input.action); } } as never,
    );
    await expect(sales.update({ adminActor: { email: "ops@getsabbaq.com", role: "ops" } } as never, row.id, { status: "nope" })).rejects.toBeInstanceOf(BadRequestException);
    await sales.update({ adminActor: { email: "ops@getsabbaq.com", role: "ops" } } as never, row.id, { status: "contacted" });
    expect(audits).toEqual(["sales.status"]);
    expect(writes[0]).toMatchObject({ status: "contacted", updatedBy: "ops@getsabbaq.com" });
  });

  it("still updates a row on the old demo desk route", async () => {
    const key = "k".repeat(32);
    process.env.ADMIN_API_KEY = key;
    const writes: unknown[] = [];
    const desk = new AdminDemoDeskController({
      demoRequest: {
        findUnique: async () => ({ id: row.id }),
        update: async (args: { data: unknown }) => {
          writes.push(args.data);
          return row;
        },
      },
    } as never);
    const headers: Record<string, string> = { authorization: `Bearer ${key}`, "x-admin-actor": "ops@getsabbaq.com" };
    await desk.update(row.id, { status: "booked" }, { header: (name: string) => headers[name] } as never);
    expect(writes[0]).toMatchObject({ status: "booked", updatedBy: "ops@getsabbaq.com" });
  });
});
