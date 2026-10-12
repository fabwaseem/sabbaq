import type { Metadata } from "next";
import { cookies } from "next/headers";
import localFont from "next/font/local";
import { productMode } from "@sabbaq/core";
import { PreferencesProvider, type Locale, type Theme } from "@/components/preferences";
import { ProductModeProvider } from "@/components/product-mode";
import "./globals.css";

const geistSans = localFont({
  src: "../fonts/Geist-Variable.ttf",
  variable: "--font-geist-sans",
  weight: "100 900",
  display: "swap",
});

const geistMono = localFont({
  src: "../fonts/GeistMono-Variable.ttf",
  variable: "--font-geist-mono",
  weight: "100 900",
  display: "swap",
});

const cairo = localFont({
  src: "../fonts/Cairo-Arabic.woff2",
  variable: "--font-cairo",
  weight: "200 900",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: { default: "Sabbaq", template: "%s — Sabbaq" },
  description: "Not one enquiry left unanswered.",
  applicationName: "Sabbaq",
  manifest: "/site.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: [{ url: "/apple-icon.png", sizes: "180x180" }],
  },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const theme: Theme = jar.get("sb-theme")?.value === "dark" ? "dark" : "light";
  const locale: Locale = jar.get("sb-locale")?.value === "ar" ? "ar" : "en";

  return (
    <html
      lang={locale === "ar" ? "ar" : "en"}
      dir={locale === "ar" ? "rtl" : "ltr"}
      className={theme === "dark" ? "dark" : undefined}
      data-theme={theme}
      suppressHydrationWarning
    >
      <body className={`${geistSans.variable} ${geistMono.variable} ${cairo.variable} font-sans antialiased`}>
        <PreferencesProvider initialLocale={locale} initialTheme={theme}>
          <ProductModeProvider enabled={productMode()}>{children}</ProductModeProvider>
        </PreferencesProvider>
      </body>
    </html>
  );
}
