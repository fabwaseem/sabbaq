import { Container, Section } from "../ui/primitives";
import { AppLink } from "../chrome/AppLink";
import { Rich, plain } from "./Rich";
import { JsonLd } from "./JsonLd";
import { hubCopy, hubGroups, pathFor, publishedIn } from "@/content/seo";
import type { SeoKind } from "@/content/seo/types";
import { allowHref, bookDemoHref, site, type Locale } from "@/lib/config";
import { slot } from "@/lib/deck";
import { breadcrumbNode, faqNode, organizationNode, webPageNode, websiteNode } from "@/lib/seo";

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
  const crumbs = [
    { name: ui.home, path: "" },
    { name: kind === "faq" ? ui.faq : ui.compare, path },
  ];
  const graph = [
    organizationNode(site.siteUrl),
    websiteNode(site.siteUrl),
    webPageNode({
      siteUrl: site.siteUrl,
      locale,
      path,
      name: hub.title,
      description: hub.description,
      dateModified: hub.dateModified,
      aboutApp: kind === "compare",
    }),
    breadcrumbNode(site.siteUrl, locale, crumbs),
  ];
  if (kind === "faq" && items.length) {
    graph.push(
      faqNode({
        siteUrl: site.siteUrl,
        locale,
        path,
        questions: items.map((doc) => ({ name: plain(doc[locale].h1), text: plain(doc[locale].answer) })),
      }),
    );
  }
  return (
    <>
      <JsonLd graph={graph} />
      <main id="content" className="doc">
        <Section variant="prose">
        <Container>
        <h1>{hub.h1}</h1>
        <p className="answer">{hub.lede}</p>
        {kind === "faq"
          ? groups.map((group) => {
              const groupItems = items.filter((doc) => doc.group === group.id);
              if (!groupItems.length) return null;
              return (
                <Section variant="prose" key={group.id}>
                  <h2>
                    <Rich html={locale === "ar" ? group.ar : group.en} />
                  </h2>
                  <ul className="sources">
                    {groupItems.map((doc) => (
                      <li key={doc.slug}>
                        <AppLink href={`/${locale}${pathFor(doc)}`}>
                          <Rich html={doc[locale].h1} />
                        </AppLink>
                        <p>
                          <Rich html={doc[locale].answer} />
                        </p>
                      </li>
                    ))}
                  </ul>
                </Section>
              );
            })
          : null}
        {kind === "compare" ? (
          <ul className="sources">
            {items.map((doc) => (
              <li key={doc.slug}>
                <AppLink href={`/${locale}${pathFor(doc)}`}>
                  <Rich html={doc[locale].cardTitle || doc[locale].h1} />
                </AppLink>
                <p>
                  <Rich html={doc[locale].card || doc[locale].answer} />
                </p>
              </li>
            ))}
          </ul>
        ) : null}
        {hub.closing ? (
          <p>
            <Rich html={hub.closing} />
            <HubLinks locale={locale} links={hub.links ?? []} />
          </p>
        ) : null}
        {items.length === 0 ? <p className="stub">{ui.empty}</p> : null}
        </Container>
        </Section>
      </main>
    </>
  );
}

function HubLinks({ locale, links }: { locale: Locale; links: { href: string; label: string }[] }) {
  const kept = links.filter((link) => allowHref(link.href));
  const visible = kept.length || site.appLinksEnabled || !links.length
    ? kept
    : [{ href: bookDemoHref(locale), label: slot(locale, "home.s02.demo") }];
  if (!visible.length) return null;
  return (
    <>
      {visible.map((link, index) => (
        <span key={link.href}>
          {index === 0 ? " " : null}
          {index > 0 ? <span aria-hidden="true"> · </span> : null}
          <AppLink href={link.href}>{link.label}</AppLink>
        </span>
      ))}
    </>
  );
}
