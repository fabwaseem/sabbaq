import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppLink } from "@/components/AppLink";
import { BookForm } from "@/components/BookForm";
import { Shell } from "@/components/Shell";
import { isLocale, site } from "@/lib/config";
import { slot } from "@/lib/deck";
import { pageMetadata, webPageNode } from "@/lib/seo";
import { Rich } from "@/components/Rich";
import formCopy from "../../../../../../content/site/form.copy.json";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  return pageMetadata({ locale, path: "/book", title: slot(locale, "book.seo.title"), description: slot(locale, "book.seo.meta"), index: site.allowIndexing });
}

export default async function BookPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const other = locale === "en" ? "ar" : "en";
  return (
    <Shell locale={locale} langHref={`/${other}/book`}>
      <main id="content" className="page">
        <div className="wrap split align-start">
          <div>
            <h1>{slot(locale, "book.h1")}</h1>
            <p className="lede">{slot(locale, "book.sub")}</p>
            <ol className="points">
              {[1, 2, 3].map((n) => (
                <li key={n}>{slot(locale, `book.s${n}`)}</li>
              ))}
            </ol>
            <p><Rich html={formCopy[locale].pilot_line} /></p>
            {site.bookingUrl ? (
              <p>
                <a href={site.bookingUrl}>{slot(locale, "book.calendly.cta")}</a>
              </p>
            ) : null}
            <p className="fine">{slot(locale, "book.trial")}</p>
            <p className="fine"><AppLink href={`/${locale}/privacy`}>{slot(locale, "home.s14.consent")}</AppLink></p>
          </div>
          <BookForm locale={locale} pagePath={`/${locale}/book`} />
        </div>
      </main>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(webPageNode({ siteUrl: site.canonicalOrigin, locale, path: "/book", name: slot(locale, "book.seo.h1"), description: slot(locale, "book.seo.meta") })).replace(/</g, "\\u003c"),
        }}
      />
    </Shell>
  );
}
