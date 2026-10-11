import { AppLink } from "./AppLink";
import { BookForm } from "./BookForm";
import { DeckArticle } from "./DeckArticle";
import { Container, Section, SectionHeader } from "./ui/primitives";
import { TrackedLink } from "./TrackedLink";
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
    <DeckArticle
      locale={locale}
      path="/book"
      h1={slot(locale, "book.h1")}
      lede={slot(locale, "book.sub")}
      graph={[
        webPageNode({
          siteUrl: site.siteUrl,
          locale,
          path: "/book",
          name: slot(locale, "book.seo.h1"),
          description: slot(locale, "book.seo.meta"),
        }),
      ]}
    >
      <Section>
        <Container>
          <ol className="timeline flow">
            {[1, 2, 3].map((n) => (
              <li key={n}>{slot(locale, `book.s${n}`)}</li>
            ))}
          </ol>
          <BookForm
            locale={locale}
            fields={fields}
            submit={slot(locale, "home.s14.f.submit")}
            success={slot(locale, "home.s14.success")}
            phoneHelp={slot(locale, "home.s14.f.phone.help")}
          />
          <p className="fine">
            <AppLink href={`/${locale}/privacy`}>{slot(locale, "home.s14.consent")}</AppLink>
          </p>
          <SectionHeader title={slot(locale, "book.calendly.h")} />
          <p>
            <a className="btn btn-dark" href={CALENDLY} target="_blank" rel="noopener noreferrer">
              {slot(locale, "book.calendly.cta")}
            </a>
          </p>
          <p className="fine">
            <TrackedLink href={signupHref(locale, undefined, { src: "book" })} event="cta_start_trial" eventParams={{ section: "book", locale }}>
              {slot(locale, "book.trial")}
            </TrackedLink>
          </p>
        </Container>
      </Section>
    </DeckArticle>
  );
}
