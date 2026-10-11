import { describe, expect, it } from "vitest";
import { ADMIN_ACTIONS, ADMIN_ROLES, adminCan, adminNav, type AdminAction, type AdminRole } from "../src/access/admin-access";

const ALLOWED: Record<AdminRole, readonly AdminAction[]> = {
  owner: ADMIN_ACTIONS,
  ops: ADMIN_ACTIONS.filter((action) => !["workspace.delete", "billing.write", "system.write", "settings.write", "kill.write"].includes(action)),
  support: ["overview.read", "workspace.read", "user.read", "support.read", "support.write", "whatsapp.read", "sales.read"],
  finance: ["overview.read", "workspace.read", "billing.read", "billing.write", "audit.read"],
  readonly: ["overview.read", "workspace.read", "user.read", "support.read", "whatsapp.read", "ai.read", "billing.read", "sales.read", "system.read", "audit.read"],
};

describe("admin roles", () => {
  it("matches the permission table, including finance without support and ops without kill", () => {
    for (const role of ADMIN_ROLES) {
      for (const action of ADMIN_ACTIONS) {
        if (action === "export.csv") continue;
        expect(adminCan(role, action)).toBe(ALLOWED[role].includes(action));
      }
    }
    expect(adminCan("finance", "support.read")).toBe(false);
    expect(adminCan("ops", "kill.write")).toBe(false);
    expect(adminCan("ops", "flags.write")).toBe(true);
    expect(adminCan("readonly", "workspace.write")).toBe(false);
    expect(adminCan("owner", "workspace.delete")).toBe(true);
    expect(adminCan("stranger", "overview.read")).toBe(false);
  });

  it("limits finance csv export to billing", () => {
    expect(adminCan("finance", "export.csv")).toBe(false);
    expect(adminCan("finance", "export.csv", "billing")).toBe(true);
    expect(adminCan("finance", "export.csv", "users")).toBe(false);
    expect(adminCan("owner", "export.csv", "users")).toBe(true);
    expect(adminCan("ops", "export.csv")).toBe(true);
    expect(adminCan("support", "export.csv", "billing")).toBe(false);
    expect(adminCan("readonly", "export.csv", "billing")).toBe(false);
  });

  it("hides nav groups a role cannot read", () => {
    expect(adminNav("support")).toEqual(["Overview", "Workspaces", "Users", "Support", "WhatsApp", "Sales"]);
    expect(adminNav("finance")).toEqual(["Overview", "Workspaces", "Billing", "Audit"]);
    expect(adminNav("readonly")).not.toContain("Settings");
    expect(adminNav("owner")).toContain("Settings");
  });
});
