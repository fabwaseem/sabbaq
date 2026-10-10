import { AppLink } from "./AppLink";
import { LogoArabic, LogoPrimary } from "./brand/Logo";
import { MobileMenu } from "./MobileMenu";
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
  const links = nav.map((label, i) => ({ href: section(hrefs[i]), label }));
  const ctaHref = section("#request");
  return (
    <header className="nav">
      <div className="wrap">
        <AppLink className="logo" href={`/${locale}`} aria-label="Sabbaq">
          {locale === "ar" ? <LogoArabic /> : <LogoPrimary />}
        </AppLink>
        <nav className="links" aria-label={locale === "ar" ? "الأقسام" : "Sections"}>
          {links.map((link) => (
            <AppLink key={link.href} href={link.href} aria-current={link.href === `/${locale}${suffix}` ? "page" : undefined}>
              {link.label}
            </AppLink>
          ))}
        </nav>
        <AppLink className="lang" href={langHref ?? `/${other}${suffix}`} hrefLang={other} aria-label={text(ui.lang_aria)}>
          <span lang={other}>{text(copy.other_label)}</span>
        </AppLink>
        <TrackedLink className="btn btn-ghost-dark btn-sm" href={ctaHref} event="cta_book_demo" eventParams={{ section: "nav", locale }}>
          <Rich html={text(copy.nav_cta)} />
        </TrackedLink>
        <MobileMenu
          locale={locale}
          links={links}
          ctaHref={ctaHref}
          ctaLabel={text(copy.nav_cta)}
          openLabel={locale === "ar" ? "القائمة" : "Menu"}
          closeLabel={locale === "ar" ? "إغلاق" : "Close"}
        />
      </div>
    </header>
  );
}
