"use client";

import { useParams } from "next/navigation";
import { Shell } from "@/components/Shell";
import { getCopy } from "@/lib/copy";
import type { Locale } from "@/lib/config";
import { text, type Dict } from "@/lib/types";

export default function NotFound() {
  const params = useParams<{ locale?: string }>();
  const locale: Locale = params?.locale === "ar" ? "ar" : "en";
  const copy = getCopy(locale);
  const ui = copy.ui as Dict;
  return (
    <Shell locale={locale} copy={copy} legal>
      <main id="content" className="wrap">
        <h1>{text(ui["404_h"])}</h1>
        <p className="stub">{text(ui["404_p"])}</p>
        <a className="back" href={`/${locale}`}>
          {text(ui["404_btn"])}
        </a>
      </main>
    </Shell>
  );
}
