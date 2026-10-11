import type { ReactNode } from "react";
import { AppLink } from "./AppLink";
import { JsonLd } from "./JsonLd";
import { Shell } from "./Shell";
import { TrackedLink } from "./TrackedLink";
import type { Locale } from "@/lib/config";

export function Article({
  locale,
  path,
  h1,
  lede,
  eyebrow,
  graph,
  closeH,
  closeBody,
  closeCta,
  children,
}: {
  locale: Locale;
  path: string;
  h1: string;
  lede?: string;
  eyebrow?: string;
  graph?: Record<string, unknown>[];
  closeH?: string;
  closeBody?: string;
  closeCta?: string;
  children: ReactNode;
}) {
  const other: Locale = locale === "en" ? "ar" : "en";
  return (
    <Shell locale={locale} langHref={`/${other}${path}`}>
      {graph ? <JsonLd graph={graph} /> : null}
      <main id="content" className="page">
        <header className="page-hero wrap">
          <p className="crumbs">
            <AppLink href={`/${locale}`}>{locale === "ar" ? "الرئيسية" : "Home"}</AppLink>
            <span aria-hidden="true"> · </span>
            <span>{h1}</span>
          </p>
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          <h1>{h1}</h1>
          {lede ? <p className="lede">{lede}</p> : null}
        </header>
        {children}
        {closeH ? (
          <section className="section section-dark">
            <div className="wrap narrow">
              <h2>{closeH}</h2>
              {closeBody ? <p className="lede">{closeBody}</p> : null}
              {closeCta ? (
                <TrackedLink className="btn btn-gold" href={`/${locale}/book`} event="cta_book_demo" eventParams={{ section: path, locale }}>
                  {closeCta}
                </TrackedLink>
              ) : null}
            </div>
          </section>
        ) : null}
      </main>
    </Shell>
  );
}

export function SlotList({ items }: { items: string[] }) {
  const visible = items.filter(Boolean);
  if (!visible.length) return null;
  return (
    <ul className="points">
      {visible.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

export function FaqBlock({ items }: { items: { q: string; a: string }[] }) {
  const visible = items.filter((item) => item.q && item.a);
  if (!visible.length) return null;
  return (
    <div className="faq">
      {visible.map((item) => (
        <details key={item.q}>
          <summary>{item.q}</summary>
          <p>{item.a}</p>
        </details>
      ))}
    </div>
  );
}
