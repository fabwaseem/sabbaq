import { ConflictException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { AdminWorkspacesController } from "../src/admin/admin-workspaces.controller";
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
});
