import type { ReactNode } from "react";
import Image from "next/image";
import { AppLink } from "./AppLink";
import { CookieSettings } from "./CookieSettings";
import { publicAnalytics } from "@/lib/analytics";
import { legalHref, site, type Locale } from "@/lib/config";
import { slot, slotList } from "@/lib/deck";

const PRODUCT = ["/how-it-works", "/pricing", "/guarantee", "/pricing#founding"];
const RESOURCE = ["/faq", "/compare", "", "", "/llms.txt"];
const COMPANY = ["", "/security", "/book", "/book"];
const LEGAL = ["/privacy", "/terms", "/refund", "/dpa", "", "/cookies", "cookies", ""];

export function Footer({ locale, langHref }: { locale: Locale; langHref: string }) {
  const cols = slotList(locale, "home.s15.cols");
  const product = slotList(locale, "home.s15.product");
  const resources = slotList(locale, "home.s15.resources");
  const company = slotList(locale, "home.s15.company");
  const legal = slotList(locale, "home.s15.legal");
  const ga = publicAnalytics().gaId;
  const href = (path: string) => (path.startsWith("/llms") ? path : `/${locale}${path}`);
  const logo = locale === "ar" ? "/brand/logo-ar.svg" : "/brand/logo-en.svg";

  return (
    <footer className="site-footer">
      <div className="wrap foot-grid">
        <div className="foot-brand">
          <AppLink href={`/${locale}`} aria-label="Sabbaq">
            <Image src={logo} alt="" width={168} height={56} unoptimized />
          </AppLink>
          <p>{slot(locale, "home.s15.slogan")}</p>
        </div>
        <FooterCol title={cols[0] ?? ""}>
          {product.map((label, index) => (
            <li key={label}>
              <AppLink href={href(PRODUCT[index] ?? "/pricing")}>{label}</AppLink>
            </li>
          ))}
        </FooterCol>
        <FooterCol title={cols[1] ?? ""}>
          {resources.map((label, index) => {
            const path = RESOURCE[index];
            if (!path) return null;
            return (
              <li key={label}>
                {path.startsWith("/llms") ? <a href={path}>{label}</a> : <AppLink href={href(path)}>{label}</AppLink>}
              </li>
            );
          })}
        </FooterCol>
        <FooterCol title={cols[2] ?? ""}>
          {company.map((label, index) => {
            const path = COMPANY[index];
            if (!path || index === 0 || index === 3) return null;
            return (
              <li key={label}>
                <AppLink href={href(path)}>{label}</AppLink>
              </li>
            );
          })}
        </FooterCol>
        <FooterCol title={cols[3] ?? ""}>
          {legal.map((label, index) => {
            const path = LEGAL[index];
            if (!path) return null;
            if (path === "cookies") {
              return ga ? (
                <li key={label}>
                  <CookieSettings label={label} />
                </li>
              ) : null;
            }
            return (
              <li key={label}>
                <AppLink href={legalHref(locale, path)}>{label}</AppLink>
              </li>
            );
          })}
          <li>
            <AppLink href={langHref} hrefLang={locale === "ar" ? "en" : "ar"}>
              {slot(locale, "home.s02.lang")}
            </AppLink>
          </li>
        </FooterCol>
      </div>
      <div className="wrap foot-base">
        <span>{slot(locale, "home.s15.operator")}</span>
        {site.hostname ? <span className="ltr">{site.hostname}</span> : null}
        <span>{slot(locale, "home.s15.vat")}</span>
        <span>{slot(locale, "home.s15.tm")}</span>
      </div>
    </footer>
  );
}

function FooterCol({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h2>{title}</h2>
      <ul>{children}</ul>
    </div>
  );
}
