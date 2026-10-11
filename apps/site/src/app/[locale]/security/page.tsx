import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppLink } from "@/components/AppLink";
import { Article, SlotList } from "@/components/Article";
import { EmailText } from "@/components/EmailText";
import { isLocale, site } from "@/lib/config";
import { slot, TRUST_YES_ORDER, trustYes } from "@/lib/deck";
import { pageMetadata, webPageNode } from "@/lib/seo";
import { backupLine, hostingLine } from "../../../../../../content/site/site-numbers";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  return pageMetadata({ locale, path: "/security", title: slot(locale, "sec.seo.title"), description: slot(locale, "sec.seo.meta"), index: site.allowIndexing });
}

export default async function SecurityPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <Article
      locale={locale}
      path="/security"
      h1={slot(locale, "sec.h1")}
      lede={slot(locale, "sec.sub")}
      graph={[webPageNode({ siteUrl: site.canonicalOrigin, locale, path: "/security", name: slot(locale, "sec.seo.h1"), description: slot(locale, "sec.seo.meta") })]}
      closeH={slot(locale, "sec.close.h2")}
      closeBody={slot(locale, "sec.close.body")}
      closeCta={slot(locale, "sec.close.cta")}
    >
      <section className="section">
        <div className="wrap">
          <h2>{slot(locale, "sec.host.h2")}</h2>
          <SlotList items={[hostingLine(locale, "primary"), hostingLine(locale, "knowledge"), backupLine(locale), ...[3, 4, 7, 5, 6].map((n) => slot(locale, `sec.host.${n}`))]} />
          <p><AppLink href={`/${locale}/privacy`}>{slot(locale, "sec.host.link")}</AppLink></p>
          <h2>{slot(locale, "sec.ops.h2")}</h2>
          <p>{slot(locale, "sec.ops.incident")}</p>
          <p><EmailText text={slot(locale, "sec.ops.disclose")} /></p>
          <h2>{slot(locale, "sec.enc.h2")}</h2>
          <SlotList items={[1, 2, 3, 4, 5].map((n) => slot(locale, `sec.enc.${n}`))} />
          <h2>{slot(locale, "sec.data.h2")}</h2>
          <SlotList items={[1, 2, 3, 4, 5, 6].map((n) => slot(locale, `sec.data.${n}`))} />
          <h2>{slot(locale, "sec.ai.h2")}</h2>
          <p>{slot(locale, "sec.ai.body")}</p>
          <p className="fine">{slot(locale, "sec.ai.train")}</p>
          <div className="split">
            <div>
              <h2>{slot(locale, "sec.check.col1")}</h2>
              <ul className="points">{TRUST_YES_ORDER.map((n) => <li key={n}>{trustYes(locale, n)}</li>)}</ul>
            </div>
            <div>
              <h2>{slot(locale, "sec.check.col2")}</h2>
              <SlotList items={[1, 2, 3, 4, 5].map((n) => slot(locale, `sec.check.n${n}`))} />
            </div>
          </div>
          <h2>{slot(locale, "sec.no.h2")}</h2>
          <SlotList items={[1, 2, 3].map((n) => slot(locale, `sec.no.${n}`))} />
        </div>
      </section>
    </Article>
  );
}
