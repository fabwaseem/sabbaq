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
}: {
  locale: Locale;
  copy: Dict;
  suffix?: string;
  langHref?: string;
  children: ReactNode;
  /** Article layout (legal, FAQ, compare, 404). */
  legal?: boolean;
}) {
  const ui = copy.ui as Dict;
  const pageClass = ["page", legal ? "legal" : ""].filter(Boolean).join(" ");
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
        <Footer locale={locale} copy={copy} suffix={suffix} langHref={langHref} sourcedFigures={suffix === ""} />
      </div>
    </>
  );
}
