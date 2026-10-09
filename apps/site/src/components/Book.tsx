import { Seal } from "./brand/Seal";
import { Calendar, WhatsApp } from "./Icons";
import { DemoRequestForm } from "./DemoRequestForm";
import { Rich } from "./Rich";
import { TrackedLink } from "./TrackedLink";
import { keywordIsArabic, legalHref, site, type Locale } from "@/lib/config";
import { waLink } from "@/lib/wa";
import { text, type Dict } from "@/lib/types";

function pilotHtml(locale: Locale, form: Dict): string {
  if (locale === "en" || !keywordIsArabic(site.replyKeywordAr)) {
    const latin = text(locale === "en" ? form.pilot_line : form.pilot_line_latin);
    return locale === "en" ? latin : latin.replaceAll("PILOT", site.replyKeywordAr);
  }
  return text(form.pilot_line);
}

export function Book({ locale, copy, form }: { locale: Locale; copy: Dict; form: Dict }) {
  const next = form.next as [string, string][];
  const wa = waLink(site.whatsappNumber);
  const booking = site.bookingUrl;
  const keyword = locale === "en" ? "PILOT" : site.replyKeywordAr;
  const waText = waLink(site.whatsappNumber, keyword);
  const onlyBooking = Boolean(booking) && !wa;
  const altLabel = onlyBooking ? text((copy.s5 as Dict).alt_h_booking_only) : text(form.alt_h);
  return (
    <section className="sec cta cta--form" id="book" aria-labelledby="book-h">
      <div className="wrap">
        <div className="copy">
          <Seal />
          <span className="kick on-dark">{text(form.kick)}</span>
          <h2 className="h2" id="book-h">
            {text(form.h)}
          </h2>
          <p className="lede">
            <Rich html={text(form.lede)} />
          </p>
          <ol className="next">
            {next.map(([title, body], index) => (
              <li key={title}>
                <span className="n">{String(index + 1).padStart(2, "0")}</span>
                <div>
                  <b>
                    <Rich html={title} />
                  </b>
                  <span>
                    <Rich html={body} />
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </div>
        {wa || booking ? (
          <div className="alt-wrap">
            <h3 className="alt-h">{altLabel}</h3>
            <div className="ctas">
              {wa ? (
                <TrackedLink className="btn btn-ghost-dark" href={wa} event="cta_whatsapp" eventParams={{ section: "book", locale }}>
                  <WhatsApp />
                  {text(form.wa)}
                </TrackedLink>
              ) : null}
              {booking ? (
                <TrackedLink
                  className="btn btn-ghost-dark"
                  href={booking}
                  target="_blank"
                  rel="noopener noreferrer"
                  event="cta_book_demo"
                  eventParams={{ section: "book", locale }}
                >
                  <Calendar />
                  {text(form.cal)}
                </TrackedLink>
              ) : null}
            </div>
            {waText ? (
              <p className="alt">
                <TrackedLink href={waText} event="cta_whatsapp" eventParams={{ section: "book", locale }}>
                  <Rich html={pilotHtml(locale, form)} />
                </TrackedLink>
              </p>
            ) : null}
          </div>
        ) : null}
        <DemoRequestForm
          locale={locale}
          form={form}
          apiUrl={site.apiUrl}
          whatsappNumber={site.whatsappNumber}
          privacyHref={legalHref(locale, site.privacyUrl)}
        />
      </div>
    </section>
  );
}
