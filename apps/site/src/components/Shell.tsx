import type { ReactNode } from "react";
import { Nav } from "./Nav";
import { Footer } from "./Footer";
import type { Locale } from "@/lib/config";
import { text, type Dict } from "@/lib/types";

export function Shell({
  locale,
  copy,
  suffix = "",
  langHref,
  children,
  legal = false,
  navBand = false,
}: {
  locale: Locale;
  copy: Dict;
  suffix?: string;
  langHref?: string;
  children: ReactNode;
  legal?: boolean;
  /** Dark strip behind the absolute nav. Legal pages already paint one. */
  navBand?: boolean;
}) {
  const ui = copy.ui as Dict;
  const pageClass = ["page", legal ? "legal" : "", navBand ? "nav-band" : ""].filter(Boolean).join(" ");
  return (
    <>
      <a className="skip" href="#content">
        {text(ui.skip)}
      </a>
      <div className={pageClass}>
        <Nav locale={locale} copy={copy} suffix={suffix} langHref={langHref} />
        {children}
        <Footer locale={locale} copy={copy} suffix={suffix} langHref={langHref} />
      </div>
    </>
  );
}
