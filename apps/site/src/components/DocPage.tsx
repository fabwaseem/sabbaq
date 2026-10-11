import { AppLink } from "./AppLink";
import { JsonLd } from "./JsonLd";
import { Rich } from "./Rich";
import { Shell } from "./Shell";
import { TrackedLink } from "./TrackedLink";
import { answerText, hubCopy, isViewable, lastCheckedLine, pathFor, relatedFaqs } from "@/content/seo";
import type { Section, SeoDocument } from "@/content/seo/types";
import { site, type Locale } from "@/lib/config";
import { languageSwitchHref, breadcrumbNode, faqNode, organizationNode, webPageNode, websiteNode } from "@/lib/seo";
import { withNumbers } from "../../../../content/site/site-numbers";

const UI = {
  en: { home: "Home", faq: "FAQ", compare: "Compare", sources: "Sources", demo: "See it in the demo", watch: "Watch the 75-second demo", request: "Request a demo", related: "Related questions", fair: "When the other option is the better choice" },
  ar: { home: "الرئيسية", faq: "الأسئلة", compare: "المقارنة", sources: "المصادر", demo: "شاهدوه في العرض", watch: "شاهدوا العرض في 75 ثانية", request: "اطلبوا عرضاً", related: "أسئلة ذات صلة", fair: "متى يكون الخيار الآخر أنسب" },
} as const;

export function DocPage({ locale, doc }: { locale: Locale; doc: SeoDocument }) {
  const copy = withNumbers(doc[locale]);
  const ui = UI[locale];
  const other: Locale = locale === "en" ? "ar" : "en";
  const langHref = languageSwitchHref(locale, pathFor(doc), doc[other].status === "published");
  const hub = hubCopy(doc.kind, locale);
  const hubVisible = isViewable(hub.status);
  const crumbs = [
    { name: ui.home, path: "" },
    ...(hubVisible ? [{ name: doc.kind === "faq" ? ui.faq : ui.compare, path: doc.kind === "faq" ? "/faq" : "/compare" }] : []),
    { name: copy.crumb || copy.h1.replace(/<[^>]+>/g, ""), path: pathFor(doc) },
  ];
  const related = relatedFaqs(doc, locale);
  const graph = [
    organizationNode(site.canonicalOrigin),
    websiteNode(site.canonicalOrigin),
    webPageNode({
      siteUrl: site.canonicalOrigin,
      locale,
      path: pathFor(doc),
      name: copy.title,
      description: copy.description,
      dateModified: doc.lastChecked,
      aboutApp: doc.kind === "compare",
    }),
    breadcrumbNode(site.canonicalOrigin, locale, crumbs),
  ];
  if (doc.kind === "faq") {
    graph.push(faqNode({ siteUrl: site.canonicalOrigin, locale, path: pathFor(doc), questions: [{ name: copy.h1, text: answerText(doc, locale) }] }));
  }
  if (doc.kind === "compare" && copy.faqs?.length) {
    graph.push(faqNode({ siteUrl: site.canonicalOrigin, locale, path: pathFor(doc), questions: copy.faqs.map((item) => ({ name: item.q, text: item.a })) }));
  }
  return (
    <Shell locale={locale} langHref={langHref}>
      <JsonLd graph={graph} />
      <main id="content" className="page">
        <article className="wrap prose">
          <p className="crumbs">
            {crumbs.map((crumb, index) => (
              <span key={crumb.path}>
                {index > 0 ? <span aria-hidden="true"> · </span> : null}
                {index < crumbs.length - 1 ? <AppLink href={`/${locale}${crumb.path}`}>{crumb.name}</AppLink> : <span>{crumb.name}</span>}
              </span>
            ))}
          </p>
          <h1>
            <Rich html={copy.h1} />
          </h1>
          <p className="lede">
            <Rich html={copy.answer} />
          </p>
          {copy.checkedNote || doc.lastChecked ? <p className="fine"><Rich html={copy.checkedNote || lastCheckedLine(locale, doc.lastChecked!)} /></p> : null}
          {blocks(copy.beforeTable)}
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
          {copy.table?.note ? <p className="fine"><Rich html={copy.table.note} /></p> : null}
          {blocks(copy.sections)}
          {copy.fair ? (
            <section>
              <h2><Rich html={copy.fair.h2 || ui.fair} /></h2>
              {copy.fair.paragraphs.map((paragraph) => (
                <p key={paragraph}><Rich html={paragraph} /></p>
              ))}
              {copy.fair.items?.length ? (
                <ul className="points">
                  {copy.fair.items.map((item) => (
                    <li key={item}><Rich html={item} /></li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}
          {copy.faqs?.length ? (
            <section>
              <h2>{copy.faqHeading || (locale === "ar" ? "أسئلة" : "Questions brokerages ask")}</h2>
              {copy.faqs.map((item) => (
                <div key={item.q}>
                  <h3><Rich html={item.q} /></h3>
                  <p><Rich html={item.a} /></p>
                </div>
              ))}
            </section>
          ) : null}
          <section className="doc-cta">
            {copy.cta ? (
              <>
                <h2><Rich html={copy.cta.h2} /></h2>
                {copy.cta.paragraphs.map((paragraph) => (
                  <p key={paragraph}><Rich html={paragraph} /></p>
                ))}
                <p>
                  {copy.cta.links.map((link) => (
                    <TrackedLink key={link.href} href={link.href} event="cta_book_demo" eventParams={{ section: "doc", locale }}>
                      {link.label}
                    </TrackedLink>
                  ))}
                </p>
              </>
            ) : (
              <>
                <h2>{ui.demo}</h2>
                <p>
                  {site.videoUrl ? <a href={site.videoUrl}>{ui.watch}</a> : null}
                  {site.videoUrl ? " · " : null}
                  <AppLink href={`/${locale}/book`}>{ui.request}</AppLink>
                </p>
              </>
            )}
          </section>
          {copy.sources.length ? (
            <section>
              <h2>{copy.sourcesHeading || ui.sources}</h2>
              {copy.sourcesIntro ? <p><Rich html={copy.sourcesIntro} /></p> : null}
              <ul className="points">
                {copy.sources.map((source) => (
                  <li key={source.href}>
                    <AppLink href={source.href}><Rich html={source.label} /></AppLink>
                  </li>
                ))}
              </ul>
              {copy.disclaimer ? <p className="fine"><Rich html={copy.disclaimer} /></p> : null}
            </section>
          ) : null}
          {related.length ? (
            <section>
              <h2>{copy.linksHeading || ui.related}</h2>
              <ul className="points">
                {(copy.links?.length ? copy.links.map((link) => ({ href: link.href, label: link.label })) : related.map((item) => ({ href: `/${locale}${pathFor(item)}`, label: item[locale].h1 }))).map((item) => (
                  <li key={item.href}>
                    <AppLink href={item.href}><Rich html={item.label} /></AppLink>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </article>
      </main>
    </Shell>
  );
}

function blocks(sections: Section[] | undefined) {
  if (!sections?.length) return null;
  return sections.map((section) => (
    <section key={section.h2}>
      <h2><Rich html={section.h2} /></h2>
      {section.paragraphs.map((paragraph) => (
        <p key={paragraph}><Rich html={paragraph} /></p>
      ))}
      {section.items?.length ? (
        <ul className="points">
          {section.items.map((item) => (
            <li key={item}><Rich html={item} /></li>
          ))}
        </ul>
      ) : null}
    </section>
  ));
}
