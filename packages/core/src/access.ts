export type DeskAction = "inbox" | "reply" | "settings" | "billing" | "whatsapp" | "users" | "workspaces";

const MANAGER: ReadonlySet<DeskAction> = new Set(["inbox", "reply", "settings"]);
const OWNER: ReadonlySet<DeskAction> = new Set(["inbox", "reply", "settings", "billing", "whatsapp", "users"]);

/** Owner, manager, and superadmin. Superadmin is a flag, not a stored role. */
export function canPerform(
  actor: { role?: string | null; superadmin?: boolean | null },
  action: DeskAction,
): boolean {
  if (actor.superadmin) return true;
  if (actor.role === "owner") return OWNER.has(action);
  if (actor.role === "manager") return MANAGER.has(action);
  return false;
}
