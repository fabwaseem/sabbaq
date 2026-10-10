import { AppLink } from "./AppLink";
import { LogoArabic, LogoPrimary } from "./brand/Logo";
import { CookieSettings } from "./CookieSettings";
import { Rich } from "./Rich";
import { TrackedLink } from "./TrackedLink";
import { hubCopy, isViewable } from "@/content/seo";
import { publicAnalytics } from "@/lib/analytics";
import { legalHref, type Locale } from "@/lib/config";
import { site } from "@/lib/config";
import { waLink } from "@/lib/wa";
import { text, type Dict } from "@/lib/types";

export function Footer({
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
  const foot = copy.foot as Dict;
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
  return (
    <footer className="foot">
      <div className="wrap top">
        <div>
          <AppLink className="logo" href={`/${locale}`} aria-label="Sabbaq">
            {locale === "ar" ? <LogoArabic /> : <LogoPrimary />}
          </AppLink>
          <p className="tag">
            {text(foot.tag)}
            <span lang={locale === "ar" ? "en" : "ar"}>
              <bdi dir={locale === "ar" ? "ltr" : "rtl"}>{text(foot.tag2)}</bdi>
            </span>
          </p>
        </div>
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
            <li>
              <AppLink href={privacy}>{l2[1]}</AppLink>
            </li>
            {ga ? (
              <li>
                <CookieSettings locale={locale} />
              </li>
            ) : null}
            <li>
              <AppLink href={terms}>{l2[2]}</AppLink>
            </li>
            <li>
              <AppLink href={refund}>{locale === "ar" ? "سياسة الاسترداد" : "Refund policy"}</AppLink>
            </li>
            <li>
              <AppLink href={langHref ?? `/${other}${suffix}`} hrefLang={other}>
                {l2[3]}
              </AppLink>
            </li>
            {isViewable(hubCopy("faq", locale).status) ? (
              <li>
                <AppLink href={`/${locale}/faq`}>{locale === "ar" ? "الأسئلة الشائعة" : "FAQ"}</AppLink>
              </li>
            ) : null}
          </ul>
        </div>
      </div>
      <div className="wrap">
        <div className="bot">
          <span>
            <Rich html={text(foot.copy)} />
            {site.hostname ? (
              <>
                {" · "}
                <span className="ltr">{site.hostname}</span>
              </>
            ) : null}
          </span>
          <span>{text(foot.vat)}</span>
        </div>
      </div>
      <div className="band" />
    </footer>
  );
}
