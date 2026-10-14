import { Container } from "../ui/primitives";
import { AppLink } from "./AppLink";
import { LogoArabic, LogoPrimary } from "../brand/Logo";
import { LangSwitch } from "./LangSwitch";
import { MobileMenu } from "./MobileMenu";
import { NavMotion } from "./NavMotion";
import { TrackedLink } from "./TrackedLink";
import { signupHref, site, type Locale } from "@/lib/config";
import { slot } from "@/lib/deck";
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
  const ui = copy.ui as Dict;
  const links = [
    { href: `/${locale}/how-it-works`, label: slot(locale, "home.s02.nav.dd.how") },
    { href: `/${locale}/pricing`, label: slot(locale, "home.s02.nav.pricing") },
    { href: `/${locale}/security`, label: slot(locale, "home.s02.nav.security") },
    { href: `/${locale}/faq`, label: slot(locale, "home.s02.nav.faq") },
  ];
  const trialOn = site.trialSignupEnabled;
  const ctaHref = trialOn ? signupHref(locale, undefined, { src: "header" }) : `/${locale}/book`;
  const ctaLabel = trialOn ? slot(locale, "home.s02.cta") : slot(locale, "home.s02.demo");
  const ctaEvent = trialOn ? "cta_start_trial" : "cta_book_demo";
  const languageHref = langHref ?? `/${other}${suffix}`;
  const languageLabel = text(ui.lang_aria);
  return (
    <header className="nav">
      <NavMotion />
      <Container style={{ backdropFilter: "blur(28px) saturate(1.6)", WebkitBackdropFilter: "blur(28px) saturate(1.6)" }}>
        <AppLink className="logo" href={`/${locale}`} aria-label="Sabbaq">
          {locale === "ar" ? <LogoArabic /> : <LogoPrimary />}
        </AppLink>
        <nav className="links" aria-label={locale === "ar" ? "الأقسام" : "Sections"}>
          <span className="nav-indicator" aria-hidden="true" />
          {links.map((link) => (
            <AppLink key={link.href} href={link.href} aria-current={link.href === `/${locale}${suffix}` ? "page" : undefined}>
              {link.label}
            </AppLink>
          ))}
        </nav>
        <LangSwitch locale={locale} href={languageHref} label={languageLabel} />
        {ctaLabel ? (
          <TrackedLink className="btn btn-primary btn-sm nav-cta" href={ctaHref} event={ctaEvent} eventParams={{ section: "nav", locale }}>
            {ctaLabel}
          </TrackedLink>
        ) : null}
        <MobileMenu
          locale={locale}
          links={links}
          ctaHref={ctaHref}
          ctaLabel={ctaLabel}
          ctaEvent={ctaEvent}
          langHref={languageHref}
          langLabel={languageLabel}
          openLabel={locale === "ar" ? "القائمة" : "Menu"}
          closeLabel={locale === "ar" ? "إغلاق" : "Close"}
        />
      </Container>
    </header>
  );
}
