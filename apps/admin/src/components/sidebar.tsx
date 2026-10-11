"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BarChart3,
  Bot,
  Building2,
  CreditCard,
  Flag,
  Globe,
  HeartPulse,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  Mail,
  MessageCircle,
  Receipt,
  ScrollText,
  Settings,
  Shield,
  Star,
  Users,
  CircleDollarSign,
  Webhook,
} from "lucide-react";
import { Lockup } from "@/components/logo";
import { signOutAdmin } from "@/lib/admin-session";
import { visibleNav, type ConsoleNavItem } from "@/lib/nav";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  "/overview": LayoutDashboard,
  "/workspace-list": Building2,
  "/users": Users,
  "/users/invites": Mail,
  "/support": MessageCircle,
  "/whatsapp": MessageCircle,
  "/whatsapp/templates": ScrollText,
  "/whatsapp/webhooks": Webhook,
  "/billing": CreditCard,
  "/billing/transactions": Receipt,
  "/billing/refunds": CircleDollarSign,
  "/billing/founding": Star,
  "/billing/catalog": ListChecks,
  "/reports": BarChart3,
  "/ai": Bot,
  "/ai/review": ScrollText,
  "/ai/ingest": Activity,
  "/security": Shield,
  "/audit": ScrollText,
  "/system": HeartPulse,
  "/system/env": KeyRound,
  "/system/queues": Activity,
  "/flags": Flag,
  "/settings": Settings,
  "/sales": LayoutDashboard,
  "/sales/follow-ups": ListChecks,
  "/site": Globe,
  "/comms": Mail,
};

function initials(email: string): string {
  const local = email.split("@")[0] ?? "";
  const parts = local.split(/[._-]+/).filter(Boolean);
  const letters = (parts[0]?.[0] ?? "A") + (parts[1]?.[0] ?? "");
  return letters.toUpperCase();
}

export function Sidebar({ onNavigate, nav, email }: { onNavigate?: () => void; nav?: string[] | null; email?: string }) {
  const pathname = usePathname();
  const groups = visibleNav(nav);
  const hrefs = groups.flatMap((group) => group.items.map((item) => item.href));
  const active = hrefs
    .filter((href) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.length - a.length)[0];

  return (
    <aside className="flex h-screen w-[240px] shrink-0 flex-col border-e border-border bg-surface px-3.5 py-[18px]">
      <Link href="/overview" className="flex items-center px-2 pb-[18px] pt-1" aria-label="Sabbaq admin" onClick={onNavigate}>
        <Lockup />
      </Link>
      <div className="mb-4 flex items-center gap-2.5 rounded-md border border-border p-2.5">
        <div className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-inverse text-[11px] font-semibold text-inverse-fg">AD</div>
        <div className="min-w-0">
          <b className="block truncate text-[13px] font-semibold leading-4">Admin</b>
          <small className="text-[11px] text-text-muted">Internal console</small>
        </div>
      </div>
      <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto" aria-label="Console">
        {groups.map((group, index) => (
          <div key={group.label} className={cn("flex flex-col gap-0.5", index > 0 && "mt-3")}>
            <div className="sb-label mb-1.5 ms-2.5">{group.label}</div>
            {group.items.map((item) => (
              <NavItem key={item.href} item={item} on={item.href === active} onNavigate={onNavigate} />
            ))}
          </div>
        ))}
      </nav>
      <div className="mt-auto flex items-center gap-2.5 border-t border-border px-2.5 pt-3">
        <div className="grid h-8 w-8 place-items-center rounded-full border border-border bg-surface-sunken text-[12px] font-semibold">
          {initials(email || "admin")}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium">{email || "Signed in"}</div>
          <form action={signOutAdmin}>
            <button type="submit" className="text-[11.5px] text-text-muted hover:text-text">
              Sign out
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}

function NavItem({ item, on, onNavigate }: { item: ConsoleNavItem; on: boolean; onNavigate?: () => void }) {
  const Icon = ICONS[item.href] ?? LayoutDashboard;
  if (!item.enabled) {
    return (
      <span aria-disabled="true" className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-text-subtle">
        <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
        <span className="truncate">{item.label}</span>
      </span>
    );
  }
  return (
    <Link
      href={item.href}
      aria-current={on ? "page" : undefined}
      onClick={onNavigate}
      className={cn(
        "relative flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-text-muted no-underline transition duration-fast ease-standard hover:bg-surface-sunken hover:text-text",
        on && "bg-surface-sunken font-medium text-text",
      )}
    >
      {on ? <span className="absolute inset-y-2 -inset-s-3.5 w-[3px] rounded-e-[3px] bg-accent" /> : null}
      <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
      <span className="truncate">{item.label}</span>
    </Link>
  );
}
