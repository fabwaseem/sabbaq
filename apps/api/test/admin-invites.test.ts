import { describe, expect, it } from "vitest";
import { AdminInvitesController } from "../src/modules/admin/invites.controller";
import { inviteAcceptable, presentInvites } from "../src/modules/admin/invites";
import { isAdminKeyPath } from "../src/modules/desk/desk.guard";

describe("admin invites", () => {
  it("hides impersonate tokens and makes a revoked invite unacceptable", async () => {
    const shown = presentInvites([
      { id: "a", email: "a@b.c", kind: "invite", expiresAt: new Date("2026-10-20T00:00:00Z"), usedAt: null, tokenHash: "hash" },
      { id: "b", email: "a@b.c", kind: "impersonate", expiresAt: new Date("2026-10-20T00:00:00Z"), usedAt: null, tokenHash: "secret" },
    ]);
    expect(shown.map((row) => row.kind)).toEqual(["invite"]);
    expect(JSON.stringify(shown)).not.toContain("hash");
    const updates: Array<{ usedAt: Date }> = [];
    const controller = new AdminInvitesController(
      {
        authToken: {
          update: async (args: { data: { usedAt: Date } }) => { updates.push(args.data); },
          findUnique: async () => ({ id: "a", kind: "invite", usedAt: null }),
        },
      } as never,
      { record: async () => undefined } as never,
    );
    await controller.revoke({ adminActor: { email: "ops@getsabbaq.com" } } as never, "a");
    expect(inviteAcceptable({ usedAt: updates[0]?.usedAt ?? null, expiresAt: new Date("2026-10-20T00:00:00Z") }, new Date("2026-10-10T00:00:00Z"))).toBe(false);
    expect(isAdminKeyPath("/v1/admin/invites/a/revoke")).toBe(true);
  });
});
