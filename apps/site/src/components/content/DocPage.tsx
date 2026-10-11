import { AppLink } from "../chrome/AppLink";
import { Rich } from "./Rich";
import { Shell } from "../chrome/Shell";
import { TrackedLink } from "../chrome/TrackedLink";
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
import type { Section as SeoSection, SeoDocument } from "@/content/seo/types";
import { Container, Section } from "../ui/primitives";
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
    { name: copy.crumb || plainTitle(copy.h1), path: pathFor(doc) },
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
      aboutApp: doc.kind === "compare",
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
  if (doc.kind === "compare" && copy.faqs?.length) {
    graph.push(
      faqNode({
        siteUrl: site.siteUrl,
        locale,
        path: pathFor(doc),
        questions: copy.faqs.map((item) => ({ name: plainTitle(item.q), text: plainTitle(item.a) })),
      }),
    );
  }
  return (
    <Shell locale={locale} copy={siteCopy} suffix={pathFor(doc)} langHref={langHref} legal>
      <JsonLd graph={graph} />
      <main id="content" className="doc">
        <Section variant="prose">
        <Container>
        <nav className="crumbs" aria-label={locale === "ar" ? "مسار التنقل" : "Breadcrumb"}>
          {crumbs.map((crumb, index) => (
            <span key={crumb.path}>
              {index > 0 ? <span aria-hidden="true"> · </span> : null}
              {index < crumbs.length - 1 ? (
                <AppLink href={`/${locale}${crumb.path}`}>{crumb.name}</AppLink>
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
        {copy.checkedNote || doc.lastChecked ? (
          <p className="checked">
            <Rich html={copy.checkedNote || lastCheckedLine(locale, doc.lastChecked!)} />
          </p>
        ) : null}
        {blocks(copy.beforeTable)}
        {copy.table ? (
          <div className={doc.kind === "compare" ? "cmp-scroll" : undefined}>
            {doc.kind === "compare" ? <p className="cmp-hint">{locale === "ar" ? "مرّروا ←" : "scroll →"}</p> : null}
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
            {copy.table.note ? (
              <p>
                <Rich html={copy.table.note} />
              </p>
            ) : null}
          </div>
          </div>
        ) : null}
        {blocks(copy.sections)}
        {copy.fair ? (
          <Section variant="prose">
            <h2>
              <Rich html={copy.fair.h2 || ui.fair} />
            </h2>
            {copy.fair.paragraphs.map((paragraph) => (
              <p key={paragraph}>
                <Rich html={paragraph} />
              </p>
            ))}
            {copy.fair.items?.length ? (
              <ul className="points">
                {copy.fair.items.map((item) => (
                  <li key={item}>
                    <Rich html={item} />
                  </li>
                ))}
              </ul>
            ) : null}
          </Section>
        ) : null}
        {copy.faqs?.length ? (
          <Section variant="prose">
            <h2>{copy.faqHeading || (locale === "ar" ? "أسئلة" : "Questions brokerages ask")}</h2>
            {copy.faqs.map((item) => (
              <div key={item.q}>
                <h3>
                  <Rich html={item.q} />
                </h3>
                <p>
                  <Rich html={item.a} />
                </p>
              </div>
            ))}
          </Section>
        ) : null}
        {copy.cta ? (
          <Section variant="plain" className="cta">
            <h2>
              <Rich html={copy.cta.h2} />
            </h2>
            {copy.cta.paragraphs.map((paragraph) => (
              <p key={paragraph}>
                <Rich html={paragraph} />
              </p>
            ))}
            <p>
              {copy.cta.links.map((link, index) => (
                <span key={link.href}>
                  {index > 0 ? <span aria-hidden="true"> · </span> : null}
                  <TrackedLink href={link.href} event="cta_book_demo" eventParams={{ section: "doc", locale }}>
                    {link.label}
                  </TrackedLink>
                </span>
              ))}
            </p>
          </Section>
        ) : (
          <Section variant="plain" className="cta">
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
          </Section>
        )}
        {copy.links?.length ? (
          <Section variant="prose">
            <h2>{copy.linksHeading || ui.related}</h2>
            <ul className="sources">
              {copy.links.map((link) => (
                <li key={link.href}>
                  <AppLink href={link.href}>
                    <Rich html={link.label} />
                  </AppLink>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        {copy.sources.length ? (
          <Section variant="prose">
            <h2>{copy.sourcesHeading || ui.sources}</h2>
            {copy.sourcesIntro ? (
              <p>
                <Rich html={copy.sourcesIntro} />
              </p>
            ) : null}
            <ul className="sources">
              {copy.sources.map((source) => (
                <li key={source.href}>
                  <AppLink href={source.href}>
                    <Rich html={source.label} />
                  </AppLink>
                </li>
              ))}
            </ul>
            {copy.disclaimer ? (
              <p className="disclaimer">
                <Rich html={copy.disclaimer} />
              </p>
            ) : null}
          </Section>
        ) : null}
        {copy.links?.length ? null : related.length ? (
          <Section variant="prose">
            <h2>{ui.related}</h2>
            <ul className="sources">
              {related.map((item) => (
                <li key={item.slug}>
                  <AppLink href={`/${locale}${pathFor(item)}`}>
                    <Rich html={item[locale].h1} />
                  </AppLink>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        {comparison ? (
          <Section variant="prose">
            <h2>{ui.comparison}</h2>
            <p>
              <AppLink href={`/${locale}${pathFor(comparison)}`}>
                <Rich html={comparison[locale].h1} />
              </AppLink>
            </p>
          </Section>
        ) : null}
        </Container>
        </Section>
      </main>
    </Shell>
  );
}

function blocks(sections: SeoSection[] | undefined) {
  if (!sections?.length) return null;
  return sections.map((section) => (
    <Section variant="prose" key={section.h2}>
      <h2>
        <Rich html={section.h2} />
      </h2>
      {section.paragraphs.map((paragraph) => (
        <p key={paragraph}>
          <Rich html={paragraph} />
        </p>
      ))}
      {section.items?.length ? (
        <ul className="points">
          {section.items.map((item) => (
            <li key={item}>
              <Rich html={item} />
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  ));
}

function plainTitle(value: string): string {
  return value.replace(/<[^>]+>/g, "");
}
