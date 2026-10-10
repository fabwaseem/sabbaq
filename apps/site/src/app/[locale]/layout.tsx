import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { notFound } from "next/navigation";
import { ConsentBar } from "@/components/ConsentBar";
import { MotionRoot } from "@/components/MotionRoot";
import { geist, geistMono, readex } from "@/fonts";
import { gaBootstrapScript, publicAnalytics } from "@/lib/analytics";
import { isLocale, site } from "@/lib/config";
import { UMAMI_DOMAIN } from "../../../site.config";
import "@/styles/sabbaq.css";
import "@/styles/site.css";
import "@/styles/landing.css";
import "@/styles/form.css";
import "@/styles/pages.css";
import "@/styles/motion.css";
import "@/styles/consent.css";
import "@/styles/revamp.css";

export const dynamicParams = false;

export const viewport: Viewport = {
  themeColor: "#F5F5F2",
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
  const analytics = publicAnalytics();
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
        {analytics.gaId ? (
          <Script id="ga-consent" strategy="beforeInteractive">
            {gaBootstrapScript(analytics.gaId)}
          </Script>
        ) : null}
        {analytics.gaId ? (
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${analytics.gaId}`} strategy="afterInteractive" />
        ) : null}
        {analytics.umami ? (
          <Script
            src={analytics.umami.src}
            data-website-id={analytics.umami.websiteId}
            data-domains={UMAMI_DOMAIN}
            strategy="afterInteractive"
            defer
          />
        ) : null}
        <MotionRoot>{children}</MotionRoot>
        {analytics.gaId ? <ConsentBar locale={locale} measurementId={analytics.gaId} /> : null}
      </body>
    </html>
  );
}
