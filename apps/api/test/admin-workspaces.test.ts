import { ConflictException, NotFoundException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { AdminWorkspacesController } from "../src/admin/admin-workspaces.controller";
import { presentWorkspaceIdentity } from "../src/admin/workspace-detail";
import { filterWorkspaces } from "../src/admin/workspaces";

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
    const controller = new AdminWorkspacesController(
      {} as never,
      { record: async () => undefined } as never,
      {} as never,
      { workspace: { findUnique: async () => null }, conversation: { count: async () => 0 } } as never,
    );
    await expect(controller.detail("missing")).rejects.toBeInstanceOf(NotFoundException);
  });
});
