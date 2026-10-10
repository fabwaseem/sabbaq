import { AppLink } from "./AppLink";
import { LogoArabic, LogoPrimary } from "./brand/Logo";
import { MobileMenu } from "./MobileMenu";
import { TrackedLink } from "./TrackedLink";
import { loginHref, signupHref, type Locale } from "@/lib/config";
import { slot } from "@/lib/deck";

export function Nav({
  locale,
  suffix = "",
  langHref,
  sticky = false,
}: {
  locale: Locale;
  suffix?: string;
  langHref?: string;
  sticky?: boolean;
  /** Kept so older call sites compile. Nav copy comes from the deck. */
  copy?: unknown;
}) {
  const other = locale === "en" ? "ar" : "en";
  const href = (path: string) => `/${locale}${path}`;
  const trial = signupHref(locale, undefined, { src: "header" });
  const links = [
    { href: href("/how-it-works"), label: slot(locale, "home.s02.nav.dd.how") },
    { href: href("/pricing"), label: slot(locale, "home.s02.nav.pricing") },
    { href: href("/security"), label: slot(locale, "home.s02.nav.security") },
    { href: href("/faq"), label: slot(locale, "home.s02.nav.faq") },
  ];
  const trialLabel = slot(locale, "home.s02.cta");
  const demoLabel = slot(locale, "home.s02.demo");
  const stickyParts = slot(locale, "home.s02.sticky").split(" · ");
  return (
    <header className="nav">
      <div className="wrap">
        <AppLink className="logo" href={`/${locale}`} aria-label="Sabbaq">
          {locale === "ar" ? <LogoArabic /> : <LogoPrimary />}
        </AppLink>
        <nav className="links" aria-label={locale === "ar" ? "الأقسام" : "Sections"}>
          <details className="nav-drop">
            <summary>{slot(locale, "home.s02.nav.product")}</summary>
            <div className="nav-menu">
              <AppLink href={href("/how-it-works")}>{slot(locale, "home.s02.nav.dd.how")}</AppLink>
            </div>
          </details>
          <AppLink href={href("/pricing")} aria-current={suffix === "/pricing" ? "page" : undefined}>
            {slot(locale, "home.s02.nav.pricing")}
          </AppLink>
          <AppLink href={href("/security")}>{slot(locale, "home.s02.nav.security")}</AppLink>
          <AppLink href={href("/faq")}>{slot(locale, "home.s02.nav.faq")}</AppLink>
        </nav>
        <AppLink className="lang" href={langHref ?? `/${other}${suffix}`} hrefLang={other}>
          <span lang={other}>{slot(locale, "home.s02.lang")}</span>
        </AppLink>
        <AppLink className="nav-signin" href={loginHref(locale)}>
          {slot(locale, "home.s02.signin")}
        </AppLink>
        <TrackedLink className="btn btn-ghost btn-sm nav-demo" href={href("/book")} event="cta_book_demo" eventParams={{ section: "nav", locale }}>
          {demoLabel}
        </TrackedLink>
        <TrackedLink className="btn btn-primary btn-sm" href={trial} event="cta_start_trial" eventParams={{ section: "nav", locale }}>
          {trialLabel}
        </TrackedLink>
        <MobileMenu
          locale={locale}
          links={links}
          ctaHref={trial}
          ctaLabel={trialLabel}
          openLabel={locale === "ar" ? "القائمة" : "Menu"}
          closeLabel={locale === "ar" ? "إغلاق" : "Close"}
        />
      </div>
      {sticky ? (
        <div className="sticky-cta">
          <TrackedLink className="btn btn-primary" href={trial} event="cta_start_trial" eventParams={{ section: "sticky", locale }}>
            {stickyParts[0] || trialLabel}
          </TrackedLink>
          <TrackedLink className="btn btn-ghost" href={href("/book")} event="cta_book_demo" eventParams={{ section: "sticky", locale }}>
            {stickyParts[1] || demoLabel}
          </TrackedLink>
        </div>
      ) : null}
    </header>
  );
}
