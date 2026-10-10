export type ConsoleNavItem = {
  href: string;
  label: string;
  enabled: boolean;
  /** Permission group from /v1/admin/me. Visual section labels can differ. */
  access: string;
};

export type ConsoleNavGroup = {
  label: string;
  items: ConsoleNavItem[];
};

/** Screens stay disabled until the task that builds them flips `enabled`. */
export const consoleNav: ConsoleNavGroup[] = [
  { label: "Overview", items: [{ href: "/overview", label: "Morning", enabled: true, access: "Overview" }] },
  { label: "Workspaces", items: [{ href: "/workspace-list", label: "All workspaces", enabled: true, access: "Workspaces" }] },
  {
    label: "Users",
    items: [
      { href: "/users", label: "People", enabled: true, access: "Users" },
      { href: "/users/invites", label: "Invites", enabled: true, access: "Users" },
    ],
  },
  { label: "Support", items: [{ href: "/support", label: "Search", enabled: true, access: "Support" }] },
  {
    label: "WhatsApp",
    items: [
      { href: "/whatsapp", label: "Numbers", enabled: true, access: "WhatsApp" },
      { href: "/whatsapp/templates", label: "Templates", enabled: true, access: "WhatsApp" },
      { href: "/whatsapp/webhooks", label: "Webhooks", enabled: true, access: "WhatsApp" },
    ],
  },
  {
    label: "Billing",
    items: [
      { href: "/billing", label: "Subscriptions", enabled: true, access: "Billing" },
      { href: "/billing/transactions", label: "Transactions", enabled: true, access: "Billing" },
      { href: "/billing/refunds", label: "Refunds", enabled: true, access: "Billing" },
      { href: "/billing/founding", label: "Founding", enabled: true, access: "Billing" },
      { href: "/billing/catalog", label: "Catalog", enabled: true, access: "Billing" },
    ],
  },
  { label: "Reports", items: [{ href: "/reports", label: "Reports", enabled: true, access: "System" }] },
  {
    label: "AI",
    items: [
      { href: "/ai", label: "Models", enabled: true, access: "AI" },
      { href: "/ai/review", label: "Review", enabled: true, access: "AI" },
      { href: "/ai/ingest", label: "Ingest", enabled: true, access: "AI" },
    ],
  },
  {
    label: "Security",
    items: [
      { href: "/security", label: "Security", enabled: true, access: "Settings" },
      { href: "/audit", label: "Audit", enabled: true, access: "Audit" },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/system", label: "Health", enabled: true, access: "System" },
      { href: "/system/env", label: "Env", enabled: true, access: "System" },
      { href: "/system/queues", label: "Queues", enabled: true, access: "System" },
      { href: "/flags", label: "Flags", enabled: true, access: "System" },
    ],
  },
  { label: "Settings", items: [{ href: "/settings", label: "Defaults", enabled: true, access: "Settings" }] },
  {
    label: "Sales",
    items: [
      { href: "/sales", label: "Demo desk", enabled: true, access: "Sales" },
      { href: "/sales/follow-ups", label: "Follow-ups", enabled: true, access: "Sales" },
      { href: "/site", label: "Site", enabled: true, access: "Sales" },
      { href: "/comms", label: "Mail", enabled: true, access: "Sales" },
    ],
  },
];

export function visibleNav(nav: string[] | null | undefined): ConsoleNavGroup[] {
  if (!nav) return consoleNav;
  return consoleNav
    .map((group) => ({ ...group, items: group.items.filter((item) => nav.includes(item.access)) }))
    .filter((group) => group.items.length > 0);
}

export function consoleSection(pathname: string): string {
  const items = consoleNav.flatMap((group) => group.items);
  const matches = items.filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
  matches.sort((a, b) => b.href.length - a.href.length);
  if (matches[0]) return matches[0].label;
  if (pathname.startsWith("/workspaces/")) return "Workspace";
  if (pathname.startsWith("/users/")) return "Person";
  if (pathname.startsWith("/support/")) return "Conversation";
  return "Admin";
}
