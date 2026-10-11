import { DemoRequestForm } from "../form/DemoRequestForm";
import { JsonLd } from "./JsonLd";
import { Shell } from "../chrome/Shell";
import { Container, Section } from "../ui/primitives";
import { Seal } from "../brand/Seal";
import { TrackedLink } from "../chrome/TrackedLink";
import { getCopy, getFormCopy } from "@/lib/copy";
import { signupHref, site, type Locale } from "@/lib/config";
import { slot } from "@/lib/deck";
import { webPageNode } from "@/lib/seo";

const CALENDLY = "https://calendly.com/waseemaofficial/sabbaq-15-min-lead-response-review";

function bookTitle(title: string) {
  const needle = "15-minute";
  const at = title.indexOf(needle);
  if (at < 0) return title;
  return (
    <>
      {title.slice(0, at)}
      <span className="nb">{"15\u2011minute"}</span>
      {title.slice(at + needle.length)}
    </>
  );
}

export function BookArticle({ locale }: { locale: Locale }) {
  return (
    <Shell locale={locale} copy={getCopy(locale)} suffix="/book">
      <JsonLd
        graph={[
          webPageNode({
            siteUrl: site.siteUrl,
            locale,
            path: "/book",
            name: slot(locale, "book.seo.h1"),
            description: slot(locale, "book.seo.meta"),
          }),
        ]}
      />
      <main id="content" className="story book">
        <Section className="cta cta--form" labelledBy="book-h">
          <Container>
            <div className="copy">
              <Seal />
              <h1 className="h2" id="book-h">
                {bookTitle(slot(locale, "book.h1"))}
              </h1>
              <p className="lede">{slot(locale, "book.sub")}</p>
              <ol className="next">
                {[1, 2, 3].map((n) => (
                  <li key={n}>
                    <span className="n">{String(n).padStart(2, "0")}</span>
                    <div>
                      <b>{slot(locale, `book.s${n}`)}</b>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="book-alt">
                <h2 className="alt-h">{slot(locale, "book.calendly.h")}</h2>
                <div className="ctas">
                  <a className="btn btn-ghost-dark" href={CALENDLY} target="_blank" rel="noopener noreferrer">
                    {slot(locale, "book.calendly.cta")}
                  </a>
                </div>
                <p className="alt">
                  <TrackedLink href={signupHref(locale, undefined, { src: "book" })} event="cta_start_trial" eventParams={{ section: "book", locale }}>
                    {slot(locale, "book.trial")}
                  </TrackedLink>
                </p>
              </div>
            </div>
            <DemoRequestForm
              locale={locale}
              form={getFormCopy(locale)}
              apiUrl={site.apiUrl}
              whatsappNumber={site.whatsappNumber}
              privacyHref={`/${locale}/privacy`}
              pagePath={`/${locale}/book`}
            />
          </Container>
        </Section>
      </main>
    </Shell>
  );
}
