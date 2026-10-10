"use client";

import { Menu, Moon, Search, Sun } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setAdminTheme } from "@/app/theme-action";
import { Sidebar } from "@/components/sidebar";
import { btnGhost } from "@/components/ui";
import { consoleSection } from "@/lib/nav";
import type { AdminTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export function ConsoleTopbar({ email, theme, nav }: { email: string; theme: AdminTheme; nav?: string[] | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const section = consoleSection(pathname);
  const next = theme === "dark" ? "light" : "dark";

  return (
    <header className="sb-app-header flex h-[60px] shrink-0 items-center gap-2 border-b border-border bg-bg px-4 sm:px-5">
      <button type="button" className={cn(btnGhost, "h-9 w-9 px-0 lg:hidden")} aria-label="Open navigation" onClick={() => setOpen(true)}>
        <Menu className="h-4 w-4" strokeWidth={1.75} />
      </button>
      <h1 className="shrink-0 whitespace-nowrap text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">
        Admin <span className="font-medium text-text-muted">· {section}</span>
      </h1>
      <div className="flex-1" />
      <button
        type="button"
        className="hidden h-9 min-w-[9.5rem] max-w-[200px] flex-1 items-center gap-2 rounded-md border border-border-strong bg-surface px-2.5 text-text-subtle xl:flex"
        onClick={() => window.dispatchEvent(new Event("admin-palette"))}
      >
        <Search className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
        <span className="truncate text-[13px]">Jump to a page</span>
        <kbd className="ms-auto hidden shrink-0 rounded border border-border px-1 font-mono text-[10.5px] text-text-muted 2xl:inline">⌘K</kbd>
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            await setAdminTheme(next);
            router.refresh();
          })
        }
        className={cn(btnGhost, "h-9 w-9 shrink-0 px-0")}
        aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
      >
        {theme === "dark" ? <Sun className="h-4 w-4" strokeWidth={1.75} /> : <Moon className="h-4 w-4" strokeWidth={1.75} />}
      </button>
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" className="absolute inset-0 bg-inverse/30" aria-label="Close navigation" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 start-0 shadow-lg">
            <Sidebar nav={nav} email={email} onNavigate={() => setOpen(false)} />
          </div>
        </div>
      ) : null}
    </header>
  );
}
