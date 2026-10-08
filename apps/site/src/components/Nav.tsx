import { LogoArabic, LogoPrimary } from "./brand/Logo";
import { Arrow } from "./Icons";
import type { Locale } from "@/lib/config";
import { text, type Dict } from "@/lib/types";

export function Nav({ locale, copy, suffix = "" }: { locale: Locale; copy: Dict; suffix?: string }) {
  const other = locale === "en" ? "ar" : "en";
  const nav = copy.nav as string[];
  const hrefs = ["#problem", "#how", "#demo", "#pilot"];
  const ui = copy.ui as Dict;
  return (
    <header className="nav">
      <div className="wrap">
        <a className="logo" href={`/${locale}`} aria-label="Sabbaq">
          {locale === "ar" ? <LogoArabic /> : <LogoPrimary />}
        </a>
        <nav className="links">
          {nav.map((label, i) => (
            <a key={hrefs[i]} href={hrefs[i]}>
              {label}
            </a>
          ))}
        </nav>
        <a className="lang" href={`/${other}${suffix}`} hrefLang={other} aria-label={text(ui.lang_aria)}>
          <span lang={other}>{text(copy.other_label)}</span>
        </a>
        <a className="btn btn-ghost-dark btn-sm" href="#request">
          {text(copy.nav_cta)}
        </a>
      </div>
    </header>
  );
}
