import type { ReactNode } from "react";
import { FoundingBar } from "./FoundingBar";
import { Nav } from "./Nav";
import { Footer } from "./Footer";
import type { Locale } from "@/lib/config";
import { slot } from "@/lib/deck";
import type { FoundingState } from "@/lib/founding";
import { foundingBar, foundingPlaces, siteNumbers } from "@/lib/site-numbers";
import { text, type Dict } from "@/lib/types";

export function Shell({
  locale,
  copy,
  suffix = "",
  langHref,
  children,
  legal = false,
  founding,
}: {
  locale: Locale;
  copy: Dict;
  suffix?: string;
  langHref?: string;
  children: ReactNode;
  /** Article layout (legal, FAQ, compare, 404). */
  legal?: boolean;
  founding?: FoundingState;
}) {
  const ui = copy.ui as Dict;
  const pageClass = ["page", legal ? "legal" : ""].filter(Boolean).join(" ");
  const open = founding ? founding.open : Date.now() < Date.parse(siteNumbers.founding.endsAt);
  const chip = founding?.spotsLeft != null ? foundingPlaces(locale, founding.spotsLeft) : null;
  return (
    <>
      <a className="skip" href="#content">
        {text(ui.skip)}
      </a>
      <div className={pageClass}>
        <div className="chrome">
          {open ? (
            <FoundingBar
              bar={foundingBar(locale)}
              chip={chip}
              linkLabel={slot(locale, "home.s01.link")}
              href={`/${locale}/pricing#founding`}
              closeLabel={slot(locale, "home.s01.close")}
            />
          ) : null}
          <Nav locale={locale} copy={copy} suffix={suffix} langHref={langHref} />
        </div>
        {children}
        <Footer locale={locale} copy={copy} suffix={suffix} langHref={langHref} sourcedFigures={suffix === ""} />
      </div>
    </>
  );
}
