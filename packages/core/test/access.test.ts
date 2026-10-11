import { describe, expect, it } from "vitest";
import { MEMBER_ROLES, canPerform, isMemberRole } from "../src/access/access";

describe("desk roles", () => {
  const manager = { role: "manager", superadmin: false };
  const owner = { role: "owner", superadmin: false };
  const root = { role: "owner", superadmin: true };

  it("lets a manager use the inbox, reply, and settings", () => {
    expect(canPerform(manager, "inbox")).toBe(true);
    expect(canPerform(manager, "reply")).toBe(true);
    expect(canPerform(manager, "settings")).toBe(true);
  });

  it("keeps billing, WhatsApp connect, users, and workspaces off a manager", () => {
    expect(canPerform(manager, "billing")).toBe(false);
    expect(canPerform(manager, "whatsapp")).toBe(false);
    expect(canPerform(manager, "users")).toBe(false);
    expect(canPerform(manager, "workspaces")).toBe(false);
  });

  it("lets an owner manage billing, WhatsApp, and users, not every workspace", () => {
    expect(canPerform(owner, "billing")).toBe(true);
    expect(canPerform(owner, "whatsapp")).toBe(true);
    expect(canPerform(owner, "users")).toBe(true);
    expect(canPerform(owner, "settings")).toBe(true);
    expect(canPerform(owner, "workspaces")).toBe(false);
  });

  it("lets a superadmin do every action", () => {
    for (const action of ["inbox", "reply", "settings", "billing", "whatsapp", "users", "workspaces"] as const) {
      expect(canPerform(root, action)).toBe(true);
    }
  });

  it("limits an agent to the inbox and replies", () => {
    const agent = { role: "agent", superadmin: false };
    expect(canPerform(agent, "inbox")).toBe(true);
    expect(canPerform(agent, "reply")).toBe(true);
    for (const action of ["settings", "billing", "whatsapp", "users", "workspaces"] as const) {
      expect(canPerform(agent, action)).toBe(false);
    }
  });

  it("refuses an unknown or blank role", () => {
    for (const role of ["admin", "viewer", "", null, undefined]) {
      expect(canPerform({ role, superadmin: false }, "inbox")).toBe(false);
    }
  });

  it("knows the three stored member roles", () => {
    expect(MEMBER_ROLES).toEqual(["owner", "manager", "agent"]);
    expect(isMemberRole("agent")).toBe(true);
    expect(isMemberRole("admin")).toBe(false);
    expect(isMemberRole(undefined)).toBe(false);
  });
});
