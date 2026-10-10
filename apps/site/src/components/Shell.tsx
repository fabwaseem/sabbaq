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
  sticky = false,
  banner,
}: {
  locale: Locale;
  copy: Dict;
  suffix?: string;
  langHref?: string;
  children: ReactNode;
  /** Article layout (legal, FAQ, compare, 404). */
  legal?: boolean;
  sticky?: boolean;
  banner?: ReactNode;
}) {
  const ui = copy.ui as Dict;
  const pageClass = ["page", legal ? "legal" : "", sticky ? "has-sticky" : ""].filter(Boolean).join(" ");
  return (
    <>
      <a className="skip" href="#content">
        {text(ui.skip)}
      </a>
      <div className={pageClass}>
        {banner}
        <Nav locale={locale} suffix={suffix} langHref={langHref} sticky={sticky} />
        {children}
        <Footer locale={locale} copy={copy} suffix={suffix} langHref={langHref} />
      </div>
    </>
  );
}
