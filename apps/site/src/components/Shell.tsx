import type { ReactNode } from "react";
import { Nav } from "./Nav";
import { Footer } from "./Footer";
import { PlaceholderBanner } from "./PlaceholderBanner";
import { missingKeys, site, type Locale } from "@/lib/config";
import { text, type Dict } from "@/lib/types";

export function Shell({
  locale,
  copy,
  suffix = "",
  langHref,
  children,
  legal = false,
}: {
  locale: Locale;
  copy: Dict;
  suffix?: string;
  langHref?: string;
  children: ReactNode;
  legal?: boolean;
}) {
  const missing = site.showPlaceholderBanner ? missingKeys() : [];
  const ui = copy.ui as Dict;
  return (
    <>
      <a className="skip" href="#content">
        {text(ui.skip)}
      </a>
      {missing.length ? <PlaceholderBanner locale={locale} copy={copy} missing={missing} /> : null}
      <div className={legal ? "page legal" : "page"}>
        <Nav locale={locale} copy={copy} suffix={suffix} langHref={langHref} />
        {children}
        <Footer locale={locale} copy={copy} suffix={suffix} langHref={langHref} />
      </div>
    </>
  );
}
