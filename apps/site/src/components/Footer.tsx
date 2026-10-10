import { AppLink } from "./AppLink";
import { LogoArabic, LogoPrimary } from "./brand/Logo";
import { CookieSettings } from "./CookieSettings";
import { publicAnalytics } from "@/lib/analytics";
import { legalHref, type Locale } from "@/lib/config";
import { site } from "@/lib/config";
import { slot, slotList } from "@/lib/deck";

const PRODUCT = ["/how-it-works", "/pricing", "/guarantee", "/pricing#founding"];
const RESOURCE = ["/faq", "/compare", "", "", "/llms.txt"];
const COMPANY = ["", "/security", "/book", "/book"];
const LEGAL = ["/privacy", "/terms", "/refund", "/dpa", "", "/cookies", "cookies", ""];

export function Footer({
  locale,
  suffix = "",
  langHref,
}: {
  locale: Locale;
  suffix?: string;
  langHref?: string;
  copy?: unknown;
}) {
  const other = locale === "en" ? "ar" : "en";
  const cols = slotList(locale, "home.s15.cols");
  const product = slotList(locale, "home.s15.product");
  const resources = slotList(locale, "home.s15.resources");
  const company = slotList(locale, "home.s15.company");
  const legal = slotList(locale, "home.s15.legal");
  const ga = publicAnalytics().gaId;
  const href = (path: string) => (path.startsWith("/llms") ? path : `/${locale}${path}`);
  return (
    <footer className="foot">
      <div className="wrap">
        <div className="foot-grid">
          <div>
            <AppLink className="logo" href={`/${locale}`} aria-label="Sabbaq">
              {locale === "ar" ? <LogoArabic /> : <LogoPrimary />}
            </AppLink>
            <p className="tag">{slot(locale, "home.s15.slogan")}</p>
          </div>
          <div>
            <h2>{cols[0]}</h2>
            <ul>
              {product.map((label, index) => (
                <li key={label}>
                  <AppLink href={href(PRODUCT[index])}>{label}</AppLink>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2>{cols[1]}</h2>
            <ul>
              {resources.map((label, index) => {
                const path = RESOURCE[index];
                if (!path) return null;
                return (
                  <li key={label}>
                    {path.startsWith("/llms") ? <a href={path}>{label}</a> : <AppLink href={href(path)}>{label}</AppLink>}
                  </li>
                );
              })}
            </ul>
          </div>
          <div>
            <h2>{cols[2]}</h2>
            <ul>
              {company.map((label, index) => {
                const path = COMPANY[index];
                if (!path || index === 0) return null;
                if (index === 3 && path === COMPANY[2]) return null;
                return (
                  <li key={label}>
                    <AppLink href={href(path)}>{label}</AppLink>
                  </li>
                );
              })}
            </ul>
          </div>
          <div>
            <h2>{cols[3]}</h2>
            <ul>
              {legal.map((label, index) => {
                const path = LEGAL[index];
                if (!path) return null;
                if (path === "cookies") {
                  return ga ? (
                    <li key={label}>
                      <CookieSettings locale={locale} />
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
                <AppLink href={langHref ?? `/${other}${suffix}`} hrefLang={other}>
                  {slot(locale, "home.s02.lang")}
                </AppLink>
              </li>
            </ul>
          </div>
        </div>
        <div className="bot">
          <span>{slot(locale, "home.s15.operator")}</span>
          {site.hostname ? <span className="ltr">{site.hostname}</span> : null}
          <span>{slot(locale, "home.s15.vat")}</span>
          <span>{slot(locale, "home.s15.tm")}</span>
        </div>
      </div>
      <div className="band" />
    </footer>
  );
}
