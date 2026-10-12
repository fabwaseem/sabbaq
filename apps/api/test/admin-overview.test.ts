import { describe, expect, it } from "vitest";
import { AdminOverviewController } from "../src/modules/admin/admin-overview.controller";

describe("admin overview", () => {
  it("does not scan conversations and hides the kill url from support", async () => {
    const calls: string[] = [];
    const old = new Date(Date.now() - 40 * 60 * 60 * 1000);
    const prisma = {
      platformDay: { findFirst: async () => ({ day: old, mrrUsd: 406, leads: 3 }) },
      featureFlag: { findMany: async () => [] },
      conversation: { findMany: async () => { calls.push("conversation"); return []; } },
    };
    const controller = new AdminOverviewController(prisma as never);
    const support = await controller.overview({ adminActor: { adminUserId: "s", email: "s@x.com", role: "support", nav: [] } } as never);
    expect(calls).toEqual([]);
    expect(support.stale).toBe(true);
    expect(support.rollup).toMatchObject({ mrrUsd: 406 });
    expect(support).not.toHaveProperty("killUrl");
    const owner = await controller.overview({ adminActor: { adminUserId: "o", email: "o@x.com", role: "owner", nav: [] } } as never);
    expect(owner.killUrl).toBe("/v1/admin/kill");
  });

  it("says there is no rollup when the table is empty", async () => {
    const prisma = {
      platformDay: { findFirst: async () => null },
      featureFlag: { findMany: async () => [] },
    };
    const controller = new AdminOverviewController(prisma as never);
    const body = await controller.overview({ adminActor: { role: "owner" } } as never);
    expect(body.empty).toBe(true);
    expect(body.rollup).toBeNull();
  });
});
