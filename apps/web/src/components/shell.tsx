"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { usePoll, deskSend } from "@/lib/use-poll";
import type { Settings } from "@/lib/types";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/", label: "Inbox" },
  { href: "/simulator", label: "Phones" },
  { href: "/metrics", label: "Leak report" },
  { href: "/settings", label: "Settings" },
  { href: "/pilot", label: "Pilot terms" },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { data: settings } = usePoll<Settings>("/api/desk/settings", 4000);

  async function toggleShadow() {
    if (!settings) return;
    await deskSend("/api/desk/settings", "PUT", { shadowMode: !settings.shadowMode });
  }

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const title = settings ? `${settings.brokerageName} Leads` : "Lead desk";

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-[#f7f4ee]/90 backdrop-blur">
        <div className="mx-auto max-w-[1400px] px-4 py-3 flex items-center gap-4">
          <Link href="/" className="leading-none">
            <span className="block text-[11px] tracking-[0.22em] uppercase text-clay font-semibold">Awwal</span>
            <span className="font-display text-xl text-navy">{title}</span>
          </Link>
          <nav className="flex flex-wrap gap-1 ml-2">
            {LINKS.map((link) => {
              const active = link.href === "/" ? path === "/" : path.startsWith(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={cn(
                    "rounded-full px-3 py-1.5 text-sm",
                    active ? "bg-navy text-white" : "text-ink hover:bg-white",
                  )}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <button
              type="button"
              onClick={() => void toggleShadow()}
              className={cn(
                "rounded-full px-3 py-1.5 text-sm border",
                settings?.shadowMode ? "bg-gold border-gold text-ink" : "bg-white border-line text-slate-600",
              )}
            >
              Shadow mode {settings?.shadowMode ? "on" : "off"}
            </button>
            <button type="button" onClick={() => void logout()} className="text-sm text-slate-500">
              Sign out
            </button>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-[1400px] px-4 py-5">{children}</div>
    </div>
  );
}
