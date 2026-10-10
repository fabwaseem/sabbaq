import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { geist, geistMono, readex } from "@/fonts";
import { ADMIN_THEME_COOKIE, parseAdminTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sabbaq admin",
  description: "Internal admin",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#F5F5F2",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const theme = parseAdminTheme((await cookies()).get(ADMIN_THEME_COOKIE)?.value);
  return (
    <html lang="en" dir="ltr" className={cn(geist.variable, geistMono.variable, readex.variable, theme === "dark" && "dark")} data-theme={theme} suppressHydrationWarning>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
