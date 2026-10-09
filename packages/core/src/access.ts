export type DeskAction = "inbox" | "reply" | "settings" | "billing" | "whatsapp" | "users" | "workspaces";

export type MemberRole = "owner" | "manager" | "agent";

export const MEMBER_ROLES: readonly MemberRole[] = ["owner", "manager", "agent"];

const AGENT: ReadonlySet<DeskAction> = new Set(["inbox", "reply"]);
const MANAGER: ReadonlySet<DeskAction> = new Set(["inbox", "reply", "settings"]);
const OWNER: ReadonlySet<DeskAction> = new Set(["inbox", "reply", "settings", "billing", "whatsapp", "users"]);

export function isMemberRole(role: unknown): role is MemberRole {
  return role === "owner" || role === "manager" || role === "agent";
}

/** Owner, manager (shown as Admin), agent, and superadmin. Superadmin is a flag, not a stored role. */
export function canPerform(
  actor: { role?: string | null; superadmin?: boolean | null },
  action: DeskAction,
): boolean {
  if (actor.superadmin) return true;
  if (actor.role === "owner") return OWNER.has(action);
  if (actor.role === "manager") return MANAGER.has(action);
  if (actor.role === "agent") return AGENT.has(action);
  return false;
}
