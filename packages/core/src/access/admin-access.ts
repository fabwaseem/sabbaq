export const ADMIN_ROLES = ["owner", "ops", "support", "finance", "readonly"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ADMIN_ACTIONS = [
  "overview.read",
  "workspace.read",
  "workspace.write",
  "workspace.delete",
  "user.read",
  "user.write",
  "support.read",
  "support.unmask",
  "support.write",
  "whatsapp.read",
  "whatsapp.write",
  "ai.read",
  "ai.write",
  "billing.read",
  "billing.write",
  "sales.read",
  "sales.write",
  "system.read",
  "system.write",
  "settings.write",
  "flags.write",
  "kill.write",
  "audit.read",
  "impersonate",
  "export.csv",
] as const;
export type AdminAction = (typeof ADMIN_ACTIONS)[number];

const READ_NAV: { group: string; action: AdminAction }[] = [
  { group: "Overview", action: "overview.read" },
  { group: "Workspaces", action: "workspace.read" },
  { group: "Users", action: "user.read" },
  { group: "Support", action: "support.read" },
  { group: "WhatsApp", action: "whatsapp.read" },
  { group: "AI", action: "ai.read" },
  { group: "Billing", action: "billing.read" },
  { group: "Audit", action: "audit.read" },
  { group: "Sales", action: "sales.read" },
  { group: "System", action: "system.read" },
  { group: "Settings", action: "settings.write" },
];

const GRANTS: Record<AdminRole, readonly AdminAction[]> = {
  owner: ADMIN_ACTIONS,
  ops: ADMIN_ACTIONS.filter(
    (action) => !["workspace.delete", "billing.write", "system.write", "settings.write", "kill.write"].includes(action),
  ),
  support: ["overview.read", "workspace.read", "user.read", "support.read", "support.write", "whatsapp.read", "sales.read"],
  finance: ["overview.read", "workspace.read", "billing.read", "billing.write", "audit.read"],
  readonly: [
    "overview.read",
    "workspace.read",
    "user.read",
    "support.read",
    "whatsapp.read",
    "ai.read",
    "billing.read",
    "sales.read",
    "system.read",
    "audit.read",
  ],
};

export function isAdminRole(value: string): value is AdminRole {
  return (ADMIN_ROLES as readonly string[]).includes(value);
}

export function isAdminAction(value: string): value is AdminAction {
  return (ADMIN_ACTIONS as readonly string[]).includes(value);
}

/** Finance may export billing rows only. Other roles ignore `resource`. */
export function adminCan(role: string, action: AdminAction, resource?: string): boolean {
  if (!isAdminRole(role)) return false;
  if (action === "export.csv") {
    if (role === "owner" || role === "ops") return true;
    if (role === "finance") return resource === "billing";
    return false;
  }
  return GRANTS[role].includes(action);
}

export function adminNav(role: string): string[] {
  return READ_NAV.filter((item) => adminCan(role, item.action)).map((item) => item.group);
}

export function adminMutatingMethod(method: string): boolean {
  const verb = method.toUpperCase();
  return verb !== "GET" && verb !== "HEAD";
}
