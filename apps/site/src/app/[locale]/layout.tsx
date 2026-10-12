import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { notFound } from "next/navigation";
import { ConsentBar } from "@/components/chrome/ConsentBar";
import { MotionRoot } from "@/components/chrome/MotionRoot";
import { SiteFrame } from "@/components/chrome/SiteFrame";
import { jakarta, plexArabic, plexMono } from "@/fonts";
import { gaBootstrapScript, publicAnalytics } from "@/lib/analytics";
import { isLocale, site } from "@/lib/config";
import { getCopy } from "@/lib/copy";
import { languageSwitchMap } from "@/lib/lang-hrefs";
import { UMAMI_DOMAIN } from "../../../site.config";
import "@/styles/globals.css";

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
  const copy = getCopy(locale);
  return (
    <html
      lang={locale}
      dir={locale === "ar" ? "rtl" : "ltr"}
      className={`${jakarta.variable} ${plexMono.variable}${locale === "ar" ? ` ${plexArabic.variable}` : ""}`}
      suppressHydrationWarning
    >
      <body className="font-sans">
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
        <MotionRoot>
          <SiteFrame locale={locale} copy={copy} langHrefs={languageSwitchMap(locale)}>
            {children}
          </SiteFrame>
        </MotionRoot>
        {analytics.gaId ? <ConsentBar locale={locale} measurementId={analytics.gaId} /> : null}
      </body>
    </html>
  );
}
