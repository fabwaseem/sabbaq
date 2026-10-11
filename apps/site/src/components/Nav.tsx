"use client";

import { useEffect, useState } from "react";
import { AppLink } from "./AppLink";
import { TrackedLink } from "./TrackedLink";
import type { Locale } from "@/lib/config";
import { loginHref } from "@/lib/config";
import { slot } from "@/lib/deck";

export function Nav({ locale, langHref }: { locale: Locale; langHref: string }) {
  const [solid, setSolid] = useState(false);
  const [open, setOpen] = useState(false);
  const href = (path: string) => `/${locale}${path}`;
  const product = [
    { href: href("/how-it-works"), label: slot(locale, "home.s02.nav.dd.how") },
    { href: href("/guarantee"), label: locale === "ar" ? "الضمان" : "Guarantee" },
    { href: href("/security"), label: slot(locale, "home.s02.nav.security") },
    { href: href("/property-finder-bayut-leads"), label: locale === "ar" ? "بروبرتي فايندر وبيوت" : "Property Finder & Bayut" },
    { href: href("/faq"), label: slot(locale, "home.s02.nav.faq") },
  ];
  const demo = slot(locale, "home.s02.demo");

  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <header className={solid || open ? "site-header is-solid" : "site-header"}>
      <a className="skip" href="#content">
        {locale === "ar" ? "تخطوا إلى المحتوى" : "Skip to content"}
      </a>
      <div className="nav-bar">
        <AppLink className="wordmark" href={href("")} aria-label="Sabbaq">
          <span className="mark" aria-hidden="true" />
          <span>{locale === "ar" ? "سبّاق" : "Sabbaq"}</span>
        </AppLink>
        <nav className="nav-desk" aria-label={locale === "ar" ? "الأقسام" : "Primary"}>
          <details className="nav-drop">
            <summary>{slot(locale, "home.s02.nav.product")}</summary>
            <div className="nav-menu">
              {product.map((item) => (
                <AppLink key={item.href} href={item.href}>
                  {item.label}
                </AppLink>
              ))}
            </div>
          </details>
          <AppLink href={href("/how-it-works")}>{slot(locale, "home.s02.nav.dd.how")}</AppLink>
          <AppLink href={href("/pricing")}>{slot(locale, "home.s02.nav.pricing")}</AppLink>
        </nav>
        <div className="nav-tools">
          <AppLink className="lang" href={langHref} hrefLang={locale === "ar" ? "en" : "ar"}>
            {slot(locale, "home.s02.lang")}
          </AppLink>
          <AppLink className="signin" href={loginHref(locale)}>
            {slot(locale, "home.s02.signin")}
          </AppLink>
          <TrackedLink className="btn btn-gold" href={href("/book")} event="cta_book_demo" eventParams={{ section: "nav", locale }}>
            {demo}
          </TrackedLink>
          <button
            className="menu-btn"
            type="button"
            aria-expanded={open}
            aria-controls="mobile-nav"
            onClick={() => setOpen((value) => !value)}
          >
            {open ? (locale === "ar" ? "إغلاق" : "Close") : locale === "ar" ? "القائمة" : "Menu"}
          </button>
        </div>
      </div>
      {open ? (
        <div id="mobile-nav" className="nav-mobile">
          {product.map((item) => (
            <AppLink key={item.href} href={item.href} onClick={() => setOpen(false)}>
              {item.label}
            </AppLink>
          ))}
          <AppLink href={href("/pricing")} onClick={() => setOpen(false)}>
            {slot(locale, "home.s02.nav.pricing")}
          </AppLink>
          <AppLink href={langHref} hrefLang={locale === "ar" ? "en" : "ar"} onClick={() => setOpen(false)}>
            {slot(locale, "home.s02.lang")}
          </AppLink>
          <TrackedLink className="btn btn-gold" href={href("/book")} event="cta_book_demo" eventParams={{ section: "nav-mobile", locale }}>
            {demo}
          </TrackedLink>
        </div>
      ) : null}
    </header>
  );
}
