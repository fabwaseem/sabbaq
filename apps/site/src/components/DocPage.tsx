import { Rich } from "./Rich";
import { Shell } from "./Shell";
import { TrackedLink } from "./TrackedLink";
import { JsonLd } from "./JsonLd";
import {
  answerText,
  hubCopy,
  isViewable,
  lastCheckedLine,
  linkedComparison,
  pathFor,
  relatedFaqs,
} from "@/content/seo";
import type { SeoDocument } from "@/content/seo/types";
import { getCopy } from "@/lib/copy";
import type { Locale } from "@/lib/config";
import { site } from "@/lib/config";
import { breadcrumbNode, faqNode, languageSwitchHref, organizationNode, webPageNode, websiteNode } from "@/lib/seo";

const UI = {
  en: {
    home: "Home",
    faq: "FAQ",
    compare: "Compare",
    details: "The details",
    sources: "Sources",
    demo: "See it in the demo",
    watch: "Watch the 75-second demo",
    request: "Request a demo",
    related: "Related questions",
    comparison: "Comparison",
    fair: "When the other option is the better choice",
  },
  ar: {
    home: "الرئيسية",
    faq: "الأسئلة",
    compare: "المقارنة",
    details: "التفاصيل",
    sources: "المصادر",
    demo: "شاهدوه في العرض",
    watch: "شاهدوا العرض في 75 ثانية",
    request: "اطلبوا عرضاً",
    related: "أسئلة ذات صلة",
    comparison: "مقارنة",
    fair: "متى يكون الخيار الآخر أنسب",
  },
} as const;

export function DocPage({ locale, doc }: { locale: Locale; doc: SeoDocument }) {
  const copy = doc[locale];
  const ui = UI[locale];
  const siteCopy = getCopy(locale);
  const other: Locale = locale === "en" ? "ar" : "en";
  const langHref = languageSwitchHref(locale, pathFor(doc), doc[other].status === "published");
  const hub = hubCopy(doc.kind, locale);
  const hubVisible = isViewable(hub.status);
  const crumbs = [
    { name: ui.home, path: "" },
    ...(hubVisible ? [{ name: doc.kind === "faq" ? ui.faq : ui.compare, path: doc.kind === "faq" ? "/faq" : "/compare" }] : []),
    { name: plainTitle(copy.h1), path: pathFor(doc) },
  ];
  const related = relatedFaqs(doc, locale);
  const comparison = doc.kind === "faq" ? linkedComparison(doc, locale) : undefined;
  const graph = [
    organizationNode(site.siteUrl),
    websiteNode(site.siteUrl),
    webPageNode({
      siteUrl: site.siteUrl,
      locale,
      path: pathFor(doc),
      name: copy.title,
      description: copy.description,
      dateModified: doc.lastChecked,
    }),
    breadcrumbNode(site.siteUrl, locale, crumbs),
  ];
  if (doc.kind === "faq") {
    graph.push(
      faqNode({
        siteUrl: site.siteUrl,
        locale,
        path: pathFor(doc),
        questions: [{ name: plainTitle(copy.h1), text: answerText(doc, locale) }],
      }),
    );
  }
  return (
    <Shell locale={locale} copy={siteCopy} suffix={pathFor(doc)} langHref={langHref} legal>
      <JsonLd graph={graph} />
      <main id="content" className="wrap doc">
        <nav className="crumbs" aria-label={locale === "ar" ? "مسار التنقل" : "Breadcrumb"}>
          {crumbs.map((crumb, index) => (
            <span key={crumb.path}>
              {index > 0 ? <span aria-hidden="true"> · </span> : null}
              {index < crumbs.length - 1 ? (
                <a href={`/${locale}${crumb.path}`}>{crumb.name}</a>
              ) : (
                <span>{crumb.name}</span>
              )}
            </span>
          ))}
        </nav>
        <h1>
          <Rich html={copy.h1} />
        </h1>
        <p className="answer">
          <Rich html={copy.answer} />
        </p>
        {doc.lastChecked ? (
          <p className="checked">
            <Rich html={lastCheckedLine(locale, doc.lastChecked)} />
          </p>
        ) : null}
        {copy.table ? (
          <div className="table-wrap">
            <table>
              <caption>
                <Rich html={copy.table.caption} />
              </caption>
              <thead>
                <tr>
                  {copy.table.columns.map((column) => (
                    <th key={column || "label"} scope="col">
                      <Rich html={column} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {copy.table.rows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">
                      <Rich html={row.label} />
                    </th>
                    {row.cells.map((cell, index) => (
                      <td key={`${row.label}-${index}`}>
                        <Rich html={cell} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {copy.sections.map((section) => (
          <section key={section.h2}>
            <h2>
              <Rich html={section.h2} />
            </h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph}>
                <Rich html={paragraph} />
              </p>
            ))}
          </section>
        ))}
        {copy.fair ? (
          <section>
            <h2>
              <Rich html={copy.fair.h2 || ui.fair} />
            </h2>
            {copy.fair.paragraphs.map((paragraph) => (
              <p key={paragraph}>
                <Rich html={paragraph} />
              </p>
            ))}
          </section>
        ) : null}
        {copy.sources.length ? (
          <section>
            <h2>{ui.sources}</h2>
            <ul className="sources">
              {copy.sources.map((source) => (
                <li key={source.href}>
                  <a href={source.href}>
                    <Rich html={source.label} />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <section className="cta">
          <h2>{ui.demo}</h2>
          <p>
            {site.videoUrl ? (
              <TrackedLink href={site.videoUrl} event="cta_watch_video" eventParams={{ section: "doc", locale }}>
                {ui.watch}
              </TrackedLink>
            ) : null}
            {site.videoUrl ? <span aria-hidden="true"> · </span> : null}
            <TrackedLink href={`/${locale}#request`} event="cta_book_demo" eventParams={{ section: "doc", locale }}>
              {ui.request}
            </TrackedLink>
          </p>
        </section>
        {related.length ? (
          <section>
            <h2>{ui.related}</h2>
            <ul className="sources">
              {related.map((item) => (
                <li key={item.slug}>
                  <a href={`/${locale}${pathFor(item)}`}>
                    <Rich html={item[locale].h1} />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {comparison ? (
          <section>
            <h2>{ui.comparison}</h2>
            <p>
              <a href={`/${locale}${pathFor(comparison)}`}>
                <Rich html={comparison[locale].h1} />
              </a>
            </p>
          </section>
        ) : null}
      </main>
    </Shell>
  );
}

function plainTitle(value: string): string {
  return value.replace(/<[^>]+>/g, "");
}
