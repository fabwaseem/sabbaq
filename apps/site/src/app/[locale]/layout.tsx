import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { notFound } from "next/navigation";
import { MotionRoot } from "@/components/MotionRoot";
import { geist, geistMono, readex } from "@/fonts";
import { getCopy } from "@/lib/copy";
import { isLocale, site } from "@/lib/config";
import { text } from "@/lib/types";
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

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  const copy = getCopy(locale);
  const title = text(copy.title);
  const description = text(copy.desc);
  return {
    metadataBase: new URL(site.siteUrl),
    title,
    description,
    alternates: {
      canonical: `/${locale}`,
      languages: { en: "/en", ar: "/ar", "x-default": "/en" },
    },
    robots: site.allowIndexing ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: {
      type: "website",
      siteName: "Sabbaq",
      locale: locale === "ar" ? "ar_AE" : "en_AE",
      alternateLocale: locale === "ar" ? ["en_AE"] : ["ar_AE"],
      url: `/${locale}`,
      title,
      description,
      images: [
        {
          url: locale === "ar" ? "/og-image-ar.png" : "/og-image.png",
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: { card: "summary_large_image", title, description },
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
      className={`${geist.variable} ${geistMono.variable} ${readex.variable}`}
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
