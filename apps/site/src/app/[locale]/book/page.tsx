import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppLink } from "@/components/AppLink";
import { BookForm } from "@/components/BookForm";
import { DeckArticle } from "@/components/DeckArticle";
import { TrackedLink } from "@/components/TrackedLink";
import { isLocale, signupHref, site, type Locale } from "@/lib/config";
import { slot } from "@/lib/deck";
import { pageMetadata, webPageNode } from "@/lib/seo";

const CALENDLY = "https://calendly.com/waseemaofficial/sabbaq-15-min-lead-response-review";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  return pageMetadata({
    locale,
    path: "/book",
    title: slot(locale, "book.seo.title"),
    description: slot(locale, "book.seo.meta"),
    index: site.allowIndexing,
  });
}

export default async function BookPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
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
      <section className="sec">
        <div className="wrap">
          <ol className="timeline">
            {[1, 2, 3].map((n) => (
              <li key={n}>{slot(locale, `book.s${n}`)}</li>
            ))}
          </ol>
          <BookForm
            locale={locale as Locale}
            fields={fields}
            submit={slot(locale, "home.s14.f.submit")}
            success={slot(locale, "home.s14.success")}
            phoneHelp={slot(locale, "home.s14.f.phone.help")}
          />
          <p className="fine">
            <AppLink href={`/${locale}/privacy`}>{slot(locale, "home.s14.consent")}</AppLink>
          </p>
          <h2 className="h2">{slot(locale, "book.calendly.h")}</h2>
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
        </div>
      </section>
    </DeckArticle>
  );
}
