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
      <div className="console flex min-h-screen bg-background text-foreground">
        <div className="sticky top-0 hidden h-screen md:block">
          <Sidebar nav={nav} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <ConsoleTopbar email={email} theme={theme} nav={nav} />
          <main className="flex-1 p-6">{children}</main>
        </div>
      </div>
      <CommandPalette nav={nav} />
    </ThemeProvider>
  );
}
