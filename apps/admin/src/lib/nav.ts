export type ConsoleNavItem = {
  href: string;
  label: string;
  enabled: boolean;
};

export type ConsoleNavGroup = {
  label: string;
  items: ConsoleNavItem[];
};

/** Screens stay disabled until the task that builds them flips `enabled`. */
export const consoleNav: ConsoleNavGroup[] = [
  { label: "Overview", items: [{ href: "/overview", label: "Morning", enabled: true }] },
  { label: "Workspaces", items: [{ href: "/workspace-list", label: "All workspaces", enabled: true }] },
  {
    label: "Users",
    items: [
      { href: "/users", label: "People", enabled: true },
      { href: "/users/invites", label: "Invites", enabled: true },
    ],
  },
  { label: "Support", items: [{ href: "/support", label: "Search", enabled: true }] },
  {
    label: "WhatsApp",
    items: [
      { href: "/whatsapp", label: "Numbers", enabled: true },
      { href: "/whatsapp/templates", label: "Templates", enabled: true },
      { href: "/whatsapp/webhooks", label: "Webhooks", enabled: true },
    ],
  },
  {
    label: "AI",
    items: [
      { href: "/ai", label: "Models", enabled: true },
      { href: "/ai/review", label: "Review", enabled: true },
      { href: "/ai/ingest", label: "Ingest", enabled: true },
    ],
  },
  {
    label: "Billing",
    items: [
      { href: "/billing", label: "Subscriptions", enabled: true },
      { href: "/billing/transactions", label: "Transactions", enabled: true },
      { href: "/billing/refunds", label: "Refunds", enabled: false },
      { href: "/billing/founding", label: "Founding", enabled: false },
      { href: "/billing/catalog", label: "Catalog", enabled: false },
    ],
  },
  { label: "Audit", items: [{ href: "/audit", label: "Events", enabled: true }] },
  {
    label: "Sales",
    items: [
      { href: "/sales", label: "Demo desk", enabled: false },
      { href: "/sales/follow-ups", label: "Follow-ups", enabled: false },
      { href: "/site", label: "Site", enabled: false },
      { href: "/comms", label: "Mail", enabled: false },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/system", label: "Health", enabled: false },
      { href: "/system/queues", label: "Queues", enabled: false },
      { href: "/reports", label: "Reports", enabled: false },
      { href: "/flags", label: "Flags", enabled: true },
    ],
  },
  {
    label: "Settings",
    items: [
      { href: "/settings", label: "Defaults", enabled: false },
      { href: "/security", label: "Security", enabled: false },
    ],
  },
];
