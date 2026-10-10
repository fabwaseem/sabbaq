"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Seal } from "@/components/seal";
import { Separator } from "@/components/ui/separator";
import { consoleNav } from "@/lib/nav";
import { cn } from "@/lib/utils";

export function Sidebar({ onNavigate, nav }: { onNavigate?: () => void; nav?: string[] | null }) {
  const pathname = usePathname();
  return (
    <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-border bg-card">
      <div className="flex items-center gap-3 px-4 py-4">
        <Seal size={28} />
        <div>
          <p className="text-sm font-semibold tracking-tight text-foreground">
            Sabbaq <bdi lang="ar">سبّاق</bdi>
          </p>
          <p className="text-xs text-muted-foreground">Admin</p>
        </div>
      </div>
      <Separator />
      <nav className="flex flex-1 flex-col gap-4 overflow-y-auto px-3 py-4" aria-label="Console">
        {(nav ? consoleNav.filter((group) => nav.includes(group.label)) : consoleNav).map((group) => (
          <div key={group.label} className="flex flex-col gap-1">
            <p className="px-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{group.label}</p>
            {group.items.map((item) => {
              const current = item.enabled && (pathname === item.href || pathname.startsWith(`${item.href}/`));
              if (!item.enabled) {
                return (
                  <span
                    key={item.href}
                    aria-disabled="true"
                    className="rounded-md px-2 py-1.5 text-sm text-muted-foreground/50"
                  >
                    {item.label}
                  </span>
                );
              }
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={current ? "page" : undefined}
                  onClick={onNavigate}
                  className={cn(
                    "rounded-md px-2 py-1.5 text-sm text-foreground no-underline",
                    current ? "bg-accent text-accent-foreground" : "hover:bg-muted",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="border-t border-border p-3">
        <Link href="/" className="block rounded-md px-2 py-1.5 text-sm text-muted-foreground no-underline hover:bg-muted hover:text-foreground">
          Demo desk
        </Link>
      </div>
    </aside>
  );
}
