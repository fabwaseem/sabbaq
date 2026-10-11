import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { Amiri, Geist, IBM_Plex_Sans_Arabic, Instrument_Serif } from "next/font/google";
import { headers } from "next/headers";
import Script from "next/script";
import { UMAMI_DOMAIN, PRODUCTION_SITE_URL } from "../../site.config";
import { gaBootstrapScript, publicAnalytics } from "@/lib/analytics";
import { site } from "@/lib/config";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", variable: "--font-serif", display: "swap" });
const plex = IBM_Plex_Sans_Arabic({
  subsets: ["arabic"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-ar",
  display: "swap",
});
const amiri = Amiri({ subsets: ["arabic", "latin"], weight: ["400", "700"], variable: "--font-amiri", display: "swap" });

export const viewport: Viewport = {
  themeColor: "#F7F5EF",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(PRODUCTION_SITE_URL),
  title: { default: "Sabbaq", template: "%s" },
  description: "WhatsApp lead desk for Dubai real-estate brokerages.",
  robots: site.allowIndexing ? { index: true, follow: true } : { index: false, follow: false },
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icon-192.png",
  },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = (await headers()).get("x-sabbaq-locale") === "ar" ? "ar" : "en";
  const analytics = publicAnalytics();
  return (
    <html
      lang={locale}
      dir={locale === "ar" ? "rtl" : "ltr"}
      className={`${geist.variable} ${serif.variable} ${plex.variable} ${amiri.variable}`}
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
          />
        ) : null}
        {children}
      </body>
    </html>
  );
}
