import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { notFound } from "next/navigation";
import { MotionRoot } from "@/components/MotionRoot";
import { geist, geistMono, readex } from "@/fonts";
import { isLocale, site } from "@/lib/config";
import "@/styles/sabbaq.css";
import "@/styles/landing.css";
import "@/styles/request-form.css";
import "@/styles/tablet-fixes.css";
import "@/styles/motion.css";

export const dynamicParams = false;

export const viewport: Viewport = {
  themeColor: "#0B0C0E",
  width: "device-width",
  initialScale: 1,
};

export function generateStaticParams() {
  return [{ locale: "en" }, { locale: "ar" }];
}

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(site.siteUrl),
    robots: site.allowIndexing ? { index: true, follow: true } : { index: false, follow: false },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <html
      lang={locale}
      dir={locale === "ar" ? "rtl" : "ltr"}
      className={`${geist.variable} ${geistMono.variable}${locale === "ar" ? ` ${readex.variable}` : ""}`}
      suppressHydrationWarning
    >
      <body>
        <Script id="motion-flag" strategy="beforeInteractive">
          {`try{if(!matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.setAttribute("data-motion","on")}catch(e){}`}
        </Script>
        <MotionRoot>{children}</MotionRoot>
      </body>
    </html>
  );
}
