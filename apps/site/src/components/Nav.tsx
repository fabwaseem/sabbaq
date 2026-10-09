import { LogoArabic, LogoPrimary } from "./brand/Logo";
import { Arrow } from "./Icons";
import type { Locale } from "@/lib/config";
import { text, type Dict } from "@/lib/types";

export function Nav({
  locale,
  copy,
  suffix = "",
  langHref,
}: {
  locale: Locale;
  copy: Dict;
  suffix?: string;
  langHref?: string;
}) {
  const other = locale === "en" ? "ar" : "en";
  const nav = copy.nav as string[];
  const hrefs = ["#problem", "#how", "#demo", "#pilot"];
  const ui = copy.ui as Dict;
  const section = (hash: string) => (suffix ? `/${locale}${hash}` : hash);
  return (
    <header className="nav">
      <div className="wrap">
        <a className="logo" href={`/${locale}`} aria-label="Sabbaq">
          {locale === "ar" ? <LogoArabic /> : <LogoPrimary />}
        </a>
        <nav className="links">
          {nav.map((label, i) => (
            <a key={hrefs[i]} href={section(hrefs[i])}>
              {label}
            </a>
          ))}
        </nav>
        <a className="lang" href={langHref ?? `/${other}${suffix}`} hrefLang={other} aria-label={text(ui.lang_aria)}>
          <span lang={other}>{text(copy.other_label)}</span>
        </a>
        <a className="btn btn-ghost-dark btn-sm" href={section("#request")}>
          {text(copy.nav_cta)}
        </a>
      </div>
    </header>
  );
}
