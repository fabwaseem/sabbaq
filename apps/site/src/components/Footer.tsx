import { LogoArabic, LogoPrimary } from "./brand/Logo";
import { Rich } from "./Rich";
import { hubCopy, isViewable } from "@/content/seo";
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
  const product = ["#how", "#demo", "#pilot", "#request"];
  const other = locale === "en" ? "ar" : "en";
  const section = (hash: string) => (suffix ? `/${locale}${hash}` : hash);
  const wa = waLink(site.whatsappNumber);
  const privacy = legalHref(locale, site.privacyUrl);
  const terms = legalHref(locale, site.termsUrl);
  return (
    <footer className="foot">
      <div className="wrap top">
        <div>
          <a className="logo" href={`/${locale}`} aria-label="Sabbaq">
            {locale === "ar" ? <LogoArabic /> : <LogoPrimary />}
          </a>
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
                <a href={section(product[i])}>
                  <Rich html={label} />
                </a>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="foot-h">{text(foot.h2)}</h2>
          <ul>
            {wa ? (
              <li>
                <a href={wa}>{l2[0]}</a>
              </li>
            ) : null}
            <li>
              <a href={privacy}>{l2[1]}</a>
            </li>
            <li>
              <a href={terms}>{l2[2]}</a>
            </li>
            <li>
              <a href={langHref ?? `/${other}${suffix}`} hrefLang={other}>
                {l2[3]}
              </a>
            </li>
            {isViewable(hubCopy("faq", locale).status) ? (
              <li>
                <a href={`/${locale}/faq`}>{locale === "ar" ? "الأسئلة" : "FAQ"}</a>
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
