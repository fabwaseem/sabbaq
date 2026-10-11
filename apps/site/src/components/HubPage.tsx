import { AppLink } from "./AppLink";
import { JsonLd } from "./JsonLd";
import { Rich } from "./Rich";
import { Shell } from "./Shell";
import { hubCopy, hubGroups, pathFor, publishedIn } from "@/content/seo";
import type { SeoKind } from "@/content/seo/types";
import { site, type Locale } from "@/lib/config";
import { applySiteNumbers } from "../../../../content/site/site-numbers";
import { breadcrumbNode, faqNode, languageSwitchHref, organizationNode, webPageNode, websiteNode } from "@/lib/seo";

const LABELS = {
  en: { home: "Home", faq: "FAQ", compare: "Compare", empty: "Published answers will be listed here." },
  ar: { home: "الرئيسية", faq: "الأسئلة", compare: "المقارنة", empty: "ستُدرج الإجابات المنشورة هنا." },
} as const;

export function HubPage({ locale, kind }: { locale: Locale; kind: SeoKind }) {
  const ui = LABELS[locale];
  const hub = hubCopy(kind, locale);
  const items = publishedIn(kind, locale);
  const groups = kind === "faq" ? hubGroups() : [];
  const path = kind === "faq" ? "/faq" : "/compare";
  const other: Locale = locale === "en" ? "ar" : "en";
  const langHref = languageSwitchHref(locale, path, hubCopy(kind, other).status === "published");
  const graph = [
    organizationNode(site.canonicalOrigin),
    websiteNode(site.canonicalOrigin),
    webPageNode({
      siteUrl: site.canonicalOrigin,
      locale,
      path,
      name: hub.title,
      description: hub.description,
      dateModified: hub.dateModified,
      aboutApp: kind === "compare",
    }),
    breadcrumbNode(site.canonicalOrigin, locale, [
      { name: ui.home, path: "" },
      { name: kind === "faq" ? ui.faq : ui.compare, path },
    ]),
  ];
  if (kind === "faq" && items.length) {
    graph.push(faqNode({ siteUrl: site.canonicalOrigin, locale, path, questions: items.map((doc) => ({ name: doc[locale].h1, text: applySiteNumbers(doc[locale].answer) })) }));
  }
  return (
    <Shell locale={locale} langHref={langHref}>
      <JsonLd graph={graph} />
      <main id="content" className="page">
        <div className="wrap prose">
          <p className="crumbs">
            <AppLink href={`/${locale}`}>{ui.home}</AppLink>
            <span aria-hidden="true"> · </span>
            <span>{kind === "faq" ? ui.faq : ui.compare}</span>
          </p>
          <h1>{hub.h1}</h1>
          <p className="lede">{hub.lede}</p>
          {kind === "faq"
            ? groups.map((group) => {
                const groupItems = items.filter((doc) => doc.group === group.id);
                if (!groupItems.length) return null;
                return (
                  <section key={group.id} className="hub-group">
                    <h2><Rich html={locale === "ar" ? group.ar : group.en} /></h2>
                    <ul className="cards">
                      {groupItems.map((doc) => (
                        <li key={doc.slug}>
                          <AppLink href={`/${locale}${pathFor(doc)}`}><Rich html={doc[locale].h1} /></AppLink>
                          <p><Rich html={applySiteNumbers(doc[locale].answer)} /></p>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })
            : (
              <ul className="cards">
                {items.map((doc) => (
                  <li key={doc.slug}>
                    <AppLink href={`/${locale}${pathFor(doc)}`}><Rich html={doc[locale].cardTitle || doc[locale].h1} /></AppLink>
                    <p><Rich html={applySiteNumbers(doc[locale].card || doc[locale].answer)} /></p>
                  </li>
                ))}
              </ul>
            )}
          {hub.closing ? (
            <p>
              <Rich html={hub.closing} />{" "}
              {hub.links?.map((link) => (
                <AppLink key={link.href} href={link.href}>{link.label}</AppLink>
              ))}
            </p>
          ) : null}
          {items.length === 0 ? <p>{ui.empty}</p> : null}
        </div>
      </main>
    </Shell>
  );
}
