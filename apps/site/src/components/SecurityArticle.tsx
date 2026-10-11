import { AppLink } from "./AppLink";
import { DeckArticle, SlotList } from "./DeckArticle";
import { EmailText } from "./EmailText";
import { site, type Locale } from "@/lib/config";
import { slot, slotList, TRUST_YES_ORDER, trustYes } from "@/lib/deck";
import { webPageNode } from "@/lib/seo";
import { backupLine, hostingLine } from "@/lib/site-numbers";

const HOST_SLOTS = [3, 4, 7, 5, 6] as const;

export function SecurityArticle({ locale }: { locale: Locale }) {
  const links = slotList(locale, "sec.links");
  const hrefs = [`/${locale}/privacy`, `/${locale}/dpa`, `/${locale}/privacy`];
  return (
    <DeckArticle
      locale={locale}
      path="/security"
      h1={slot(locale, "sec.h1")}
      lede={slot(locale, "sec.sub")}
      graph={[
        webPageNode({
          siteUrl: site.siteUrl,
          locale,
          path: "/security",
          name: slot(locale, "sec.seo.h1"),
          description: slot(locale, "sec.seo.meta"),
        }),
      ]}
      closeH={slot(locale, "sec.close.h2")}
      closeBody={slot(locale, "sec.close.body")}
      closeCta={slot(locale, "sec.close.cta")}
    >
      <section className="sec">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "sec.host.h2")}</h2>
          <SlotList items={[hostingLine(locale, "primary"), hostingLine(locale, "knowledge"), ...HOST_SLOTS.map((n) => slot(locale, `sec.host.${n}`))]} />
          <p className="fine">
            <AppLink href={`/${locale}/privacy`}>{slot(locale, "sec.host.link")}</AppLink>
          </p>
        </div>
      </section>
      <section className="sec">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "sec.ops.h2")}</h2>
          <p className="lede">{backupLine(locale)}</p>
          <p className="lede">{slot(locale, "sec.ops.incident")}</p>
          <p className="lede">
            <EmailText text={slot(locale, "sec.ops.disclose")} />
          </p>
        </div>
      </section>
      <section className="sec">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "sec.enc.h2")}</h2>
          <SlotList items={[1, 2, 3, 4, 5].map((n) => slot(locale, `sec.enc.${n}`))} />
        </div>
      </section>
      <section className="sec">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "sec.data.h2")}</h2>
          <SlotList items={[1, 2, 3, 4, 5, 6].map((n) => slot(locale, `sec.data.${n}`))} />
        </div>
      </section>
      <section className="sec">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "sec.ai.h2")}</h2>
          <p className="lede">{slot(locale, "sec.ai.body")}</p>
          <p className="fine">{slot(locale, "sec.ai.train")}</p>
        </div>
      </section>
      <section className="sec">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "sec.check.h2")}</h2>
          <div className="trust-grid">
            <article className="trust">
              <h3>{slot(locale, "sec.check.col1")}</h3>
              <ul>
                {TRUST_YES_ORDER.map((n) => {
                  const line = trustYes(locale, n);
                  return line ? <li key={n}>{line}</li> : null;
                })}
              </ul>
            </article>
            <article className="trust never">
              <h3>{slot(locale, "sec.check.col2")}</h3>
              <ul>
                {[1, 2, 3, 4, 5].map((n) => (
                  <li key={n}>{slot(locale, `sec.check.n${n}`)}</li>
                ))}
              </ul>
            </article>
          </div>
        </div>
      </section>
      <section className="sec">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "sec.no.h2")}</h2>
          <SlotList items={[1, 2, 3].map((n) => slot(locale, `sec.no.${n}`))} />
          <p className="fine">
            {links.map((label, index) => (
              <span key={label}>
                {index > 0 ? " · " : null}
                {index === 2 ? label : <AppLink href={hrefs[index]}>{label}</AppLink>}
              </span>
            ))}
          </p>
        </div>
      </section>
    </DeckArticle>
  );
}
