import { LogoArabic, LogoPrimary } from "./brand/Logo";
import { Rich } from "./Rich";
import { TrackedLink } from "./TrackedLink";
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
  const hrefs = ["#problem", "#how", "#demo", `/${locale}/pricing`];
  const ui = copy.ui as Dict;
  const section = (hash: string) => (hash.startsWith("/") ? hash : suffix ? `/${locale}${hash}` : hash);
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
        <TrackedLink className="btn btn-ghost-dark btn-sm" href={section("#request")} event="cta_book_demo" eventParams={{ section: "nav", locale }}>
          <Rich html={text(copy.nav_cta)} />
        </TrackedLink>
      </div>
    </header>
  );
}
