"use client";

import { useParams } from "next/navigation";
import { AppLink } from "@/components/AppLink";
import { Shell } from "@/components/Shell";
import type { Locale } from "@/lib/config";

export default function NotFound() {
  const params = useParams<{ locale?: string }>();
  const locale: Locale = params?.locale === "ar" ? "ar" : "en";
  const other: Locale = locale === "ar" ? "en" : "ar";
  return (
    <Shell locale={locale} langHref={`/${other}`}>
      <main id="content" className="page">
        <div className="wrap prose">
          <p className="eyebrow">404</p>
          <h1>{locale === "ar" ? "الصفحة غير موجودة." : "Page not found."}</h1>
          <p className="lede">
            {locale === "ar" ? "قد يكون الرابط قديماً، أو نُقلت الصفحة." : "The link may be old, or the page has moved."}
          </p>
          <AppLink className="btn btn-forest" href={`/${locale}`}>
            {locale === "ar" ? "العودة إلى الرئيسية" : "Back to home"}
          </AppLink>
        </div>
      </main>
    </Shell>
  );
}
