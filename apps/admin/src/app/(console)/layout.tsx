import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { ThemeProvider } from "next-themes";
import { CommandPalette } from "@/components/command-palette";
import { ConsoleTopbar } from "@/components/console-topbar";
import { Sidebar } from "@/components/sidebar";
import { loadAdminNav } from "@/lib/admin-nav";
import { ADMIN_THEME_COOKIE, parseAdminTheme } from "@/lib/theme";

export const dynamic = "force-dynamic";

export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  const email = (await headers()).get("x-sabbaq-email")?.trim() ?? "";
  const theme = parseAdminTheme((await cookies()).get(ADMIN_THEME_COOKIE)?.value);
  const nav = await loadAdminNav();
  return (
    <ThemeProvider attribute="class" forcedTheme={theme} enableSystem={false} disableTransitionOnChange>
      <div className="console flex h-screen flex-col bg-bg text-text lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
        <div className="hidden lg:block">
          <Sidebar nav={nav} email={email} />
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <ConsoleTopbar email={email} theme={theme} nav={nav} />
          <main className="min-h-0 flex-1 overflow-auto px-4 py-4 sm:px-5">{children}</main>
        </div>
      </div>
      <CommandPalette nav={nav} />
    </ThemeProvider>
  );
}
