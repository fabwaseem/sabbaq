import { Container } from "../ui/primitives";
import { AppLink } from "./AppLink";
import { LogoArabic, LogoPrimary } from "../brand/Logo";
import { CookieSettings } from "./CookieSettings";
import { Rich } from "../content/Rich";
import { TrackedLink } from "./TrackedLink";
import { hubCopy, isViewable } from "@/content/seo";
import { publicAnalytics } from "@/lib/analytics";
import { legalHref, type Locale } from "@/lib/config";
import { slot } from "@/lib/deck";
import { site } from "@/lib/config";
import { waLink } from "@/lib/wa";
import { text, type Dict } from "@/lib/types";

function vatNote(locale: Locale, vat: string) {
  const label = locale === "ar" ? "«تسرّب العملاء»" : "“The lead leak”";
  const index = vat.indexOf(label);
  if (index < 0) return vat;
  return (
    <>
      {vat.slice(0, index)}
      <AppLink href={`/${locale}#lead-leak`}>{label}</AppLink>
      {vat.slice(index + label.length)}
    </>
  );
}

function splitVat(locale: Locale, vat: string): { price: string; sourced: string } {
  const marker = locale === "ar" ? "الأرقام في هذه الصفحة" : "Figures on this page";
  const index = vat.indexOf(marker);
  if (index < 0) return { price: vat, sourced: "" };
  return { price: vat.slice(0, index).trim(), sourced: vat.slice(index).trim() };
}

export function Footer({
  locale,
  copy,
  suffix = "",
  langHref,
  sourcedFigures = false,
}: {
  locale: Locale;
  copy: Dict;
  suffix?: string;
  langHref?: string;
  /** The lead-leak sourcing line. Only pages that actually cite those figures. */
  sourcedFigures?: boolean;
}) {
  const foot = copy.foot as Dict;
  const vat = splitVat(locale, text(foot.vat));
  const l1 = foot.l1 as string[];
  const l2 = foot.l2 as string[];
  const product = ["#how", "#demo", `/${locale}/pricing`, "#request"];
  const other = locale === "en" ? "ar" : "en";
  const section = (hash: string) => (hash.startsWith("/") ? hash : suffix ? `/${locale}${hash}` : hash);
  const wa = waLink(site.whatsappNumber, site.replyKeywordAr);
  const ga = publicAnalytics().gaId;
  const privacy = legalHref(locale, site.privacyUrl);
  const terms = legalHref(locale, site.termsUrl);
  const refund = legalHref(locale, site.refundUrl);
  const dpa = legalHref(locale, "/dpa");
  const cookies = legalHref(locale, "/cookies");
  return (
    <footer className="foot">
      <Container className="top">
        <div className="foot-brand">
          <AppLink className="logo" href={`/${locale}`} aria-label="Sabbaq">
            {locale === "ar" ? <LogoArabic /> : <LogoPrimary />}
          </AppLink>
          <p className="tag">
            {locale === "ar" ? <bdi dir="rtl">{`${text(foot.tag)}\u200F`}</bdi> : text(foot.tag)}
            <span lang={locale === "ar" ? "en" : "ar"}>
              <bdi dir={locale === "ar" ? "ltr" : "rtl"}>{locale === "en" ? `${text(foot.tag2)}\u200F` : text(foot.tag2)}</bdi>
            </span>
          </p>
        </div>
        <div className="foot-nav">
          <div>
            <h2 className="foot-h">{text(foot.h1)}</h2>
            <ul>
              {l1.map((label, i) => (
                <li key={product[i]}>
                  {product[i] === "#request" ? (
                    <TrackedLink href={section(product[i])} event="cta_book_demo" eventParams={{ section: "footer", locale }}>
                      <Rich html={label} />
                    </TrackedLink>
                  ) : (
                    <AppLink href={section(product[i])}>
                      <Rich html={label} />
                    </AppLink>
                  )}
                </li>
              ))}
              <li>
                <AppLink href={`/${locale}/security`}>{slot(locale, "home.s02.nav.security")}</AppLink>
              </li>
            </ul>
          </div>
          <div>
            <h2 className="foot-h">{text(foot.h2)}</h2>
            <ul>
              {wa ? (
                <li>
                  <TrackedLink href={wa} event="cta_whatsapp" eventParams={{ section: "footer", locale }}>
                    {l2[0]}
                  </TrackedLink>
                </li>
              ) : null}
              {isViewable(hubCopy("faq", locale).status) ? (
                <li>
                  <AppLink href={`/${locale}/faq`}>{locale === "ar" ? "الأسئلة الشائعة" : "FAQ"}</AppLink>
                </li>
              ) : null}
              {isViewable(hubCopy("compare", locale).status) ? (
                <li>
                  <AppLink href={`/${locale}/compare`}>{locale === "ar" ? "المقارنة" : "Compare"}</AppLink>
                </li>
              ) : null}
              <li>
                <AppLink href={langHref ?? `/${other}${suffix}`} hrefLang={other}>
                  {l2[3]}
                </AppLink>
              </li>
              <li>
                <a href="/llms.txt">llms.txt</a>
              </li>
            </ul>
          </div>
          <div>
            <h2 className="foot-h">{locale === "ar" ? "قانوني" : "Legal"}</h2>
            <ul>
              <li>
                <AppLink href={privacy}>{l2[1]}</AppLink>
              </li>
              <li>
                <AppLink href={terms}>{l2[2]}</AppLink>
              </li>
              <li>
                <AppLink href={refund}>{locale === "ar" ? "شروط الضمان والاسترداد" : "Guarantee & Refund Terms"}</AppLink>
              </li>
              <li>
                <AppLink href={dpa}>{locale === "ar" ? "اتفاقية معالجة البيانات" : "Data Processing Agreement"}</AppLink>
              </li>
              <li>
                <AppLink href={cookies}>{locale === "ar" ? "سياسة ملفات تعريف الارتباط" : "Cookie Policy"}</AppLink>
              </li>
              {ga ? (
                <li>
                  <CookieSettings locale={locale} />
                </li>
              ) : null}
            </ul>
          </div>
        </div>
      </Container>
      <Container>
        <div className="bot">
          <span>
            <Rich html={text(foot.copy)} />
            {" · "}
            <span>{slot(locale, "home.s15.operator")}</span>
            {site.hostname ? (
              <>
                {" · "}
                <span className="ltr">{site.hostname}</span>
              </>
            ) : null}
          </span>
          <span>
            {vat.price}
            {sourcedFigures && vat.sourced ? (
              <>
                {" "}
                {vatNote(locale, vat.sourced)}
              </>
            ) : null}
          </span>
        </div>
      </Container>
      <div className="band" />
    </footer>
  );
}
