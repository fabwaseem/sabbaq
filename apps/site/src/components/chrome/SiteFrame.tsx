"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { Locale } from "@/lib/config";
import { text, type Dict } from "@/lib/types";
import { Footer } from "./Footer";
import { Nav } from "./Nav";

const MARKETING = new Set([
  "",
  "/pricing",
  "/how-it-works",
  "/security",
  "/guarantee",
  "/book",
  "/property-finder-bayut-leads",
]);

export function SiteFrame({
  locale,
  copy,
  langHrefs,
  children,
}: {
  locale: Locale;
  copy: Dict;
  langHrefs: Record<string, string>;
  children: ReactNode;
}) {
  const pathname = usePathname() || `/${locale}`;
  const prefix = `/${locale}`;
  const suffix = pathname === prefix || pathname === `${prefix}/` ? "" : pathname.startsWith(`${prefix}/`) ? pathname.slice(prefix.length) : "";
  const other = locale === "en" ? "ar" : "en";
  const langHref = langHrefs[suffix] ?? `/${other}${suffix}`;
  const ui = copy.ui as Dict;
  const pageClass = MARKETING.has(suffix) ? "page" : "page legal";
  return (
    <>
      <a className="skip" href="#content">
        {text(ui.skip)}
      </a>
      <div className={pageClass}>
        <div className="chrome">
          <Nav locale={locale} copy={copy} suffix={suffix} langHref={langHref} />
        </div>
        {children}
        <Footer locale={locale} copy={copy} suffix={suffix} langHref={langHref} />
      </div>
    </>
  );
}
