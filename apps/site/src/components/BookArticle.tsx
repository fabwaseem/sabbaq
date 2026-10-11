import { BookForm } from "./BookForm";
import { JsonLd } from "./JsonLd";
import { Shell } from "./Shell";
import { Container, Section } from "./ui/primitives";
import { Seal } from "./brand/Seal";
import { TrackedLink } from "./TrackedLink";
import { getCopy } from "@/lib/copy";
import { signupHref, site, type Locale } from "@/lib/config";
import { slot } from "@/lib/deck";
import { webPageNode } from "@/lib/seo";

const CALENDLY = "https://calendly.com/waseemaofficial/sabbaq-15-min-lead-response-review";

export function BookArticle({ locale }: { locale: Locale }) {
  const fields = (["name", "brokerage", "phone", "agents", "leads"] as const).map((name) => ({
    name,
    label: slot(locale, `home.s14.f.${name}`),
  }));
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
                {slot(locale, "book.h1")}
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
            <BookForm
              locale={locale}
              fields={fields}
              submit={slot(locale, "home.s14.f.submit")}
              success={slot(locale, "home.s14.success")}
              phoneHelp={slot(locale, "home.s14.f.phone.help")}
              consentHref={`/${locale}/privacy`}
              consentLabel={slot(locale, "home.s14.consent")}
            />
          </Container>
        </Section>
      </main>
    </Shell>
  );
}
