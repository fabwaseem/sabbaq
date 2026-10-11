import { Container } from "./ui/primitives";
import { AppLink } from "./AppLink";
import { LogoArabic, LogoPrimary } from "./brand/Logo";
import { LangSwitch } from "./LangSwitch";
import { MobileMenu } from "./MobileMenu";
import { NavMotion } from "./NavMotion";
import { TrackedLink } from "./TrackedLink";
import { loginHref, signupHref, type Locale } from "@/lib/config";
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
  const trial = signupHref(locale, undefined, { src: "header" });
  const signIn = loginHref(locale);
  const trialLabel = slot(locale, "home.s02.cta");
  const signInLabel = slot(locale, "home.s02.signin");
  const languageHref = langHref ?? `/${other}${suffix}`;
  const languageLabel = text(ui.lang_aria);
  return (
    <header className="nav">
      <NavMotion />
      <Container>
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
        <AppLink className="btn btn-ghost-dark btn-sm nav-signin" href={signIn}>
          {signInLabel}
        </AppLink>
        <TrackedLink className="btn btn-primary btn-sm nav-cta" href={trial} event="cta_start_trial" eventParams={{ section: "nav", locale }}>
          {trialLabel}
        </TrackedLink>
        <MobileMenu
          locale={locale}
          links={links}
          ctaHref={trial}
          ctaLabel={trialLabel}
          signInHref={signIn}
          signInLabel={signInLabel}
          langHref={languageHref}
          langLabel={languageLabel}
          openLabel={locale === "ar" ? "القائمة" : "Menu"}
          closeLabel={locale === "ar" ? "إغلاق" : "Close"}
        />
      </Container>
    </header>
  );
}
