"use client";

import { Menu } from "lucide-react";
import { useState } from "react";
import { Sidebar } from "@/components/sidebar";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { signOutAdmin } from "@/lib/admin-session";
import type { AdminTheme } from "@/lib/theme";

export function ConsoleTopbar({ email, theme, nav }: { email: string; theme: AdminTheme; nav?: string[] | null }) {
  const [open, setOpen] = useState(false);
  return (
    <header className="flex h-14 items-center justify-between gap-3 border-b border-border bg-card px-4">
      <div className="flex items-center gap-2">
        <Button variant="outline" size="icon" className="md:hidden" aria-label="Open navigation" onClick={() => setOpen(true)}>
          <Menu />
        </Button>
        <p className="text-sm text-muted-foreground">
          <span className="mr-2 text-[11px] font-medium uppercase tracking-wider">Access</span>
          <strong className="font-medium text-foreground">{email || "—"}</strong>
        </p>
      </div>
      <div className="flex items-center gap-2">
        <ThemeToggle theme={theme} />
        <form action={signOutAdmin}>
          <Button type="submit" variant="outline" size="sm">
            Sign out
          </Button>
        </form>
      </div>
      {open ? (
        <div className="fixed inset-0 z-40 md:hidden">
          <button type="button" className="absolute inset-0 bg-black/40" aria-label="Close navigation" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 shadow-lg">
            <Sidebar nav={nav} onNavigate={() => setOpen(false)} />
          </div>
        </div>
      ) : null}
    </header>
  );
}
