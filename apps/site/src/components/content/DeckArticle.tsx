import type { ReactNode } from "react";
import { AppLink } from "../chrome/AppLink";
import { EmailText } from "./EmailText";
import { Check, Cross } from "../Icons";
import { JsonLd } from "./JsonLd";
import { Shell } from "../chrome/Shell";
import { TrackedLink } from "../chrome/TrackedLink";
import { balanceCols, Container, Section, SectionHeader } from "../ui/primitives";
import { getCopy } from "@/lib/copy";
import { signupHref, type Locale } from "@/lib/config";
import { slot } from "@/lib/deck";

function CtaPair({
  locale,
  path,
  label,
  section,
  ghost,
}: {
  locale: Locale;
  path: string;
  label: string;
  section: string;
  ghost: "btn-ghost" | "btn-ghost-dark";
}) {
  const parts = label.split(" · ").filter(Boolean);
  if (!parts.length) return null;
  return (
    <div className="ctas">
      {parts[0] ? (
        <TrackedLink className="btn btn-primary" href={signupHref(locale, undefined, { src: path })} event="cta_start_trial" eventParams={{ section, locale }}>
          {parts[0]}
        </TrackedLink>
      ) : null}
      {parts[1] ? (
        <TrackedLink className={`btn ${ghost}`} href={`/${locale}/book`} event="cta_book_demo" eventParams={{ section, locale }}>
          {parts[1]}
        </TrackedLink>
      ) : null}
    </div>
  );
}

export function DeckArticle({
  locale,
  path,
  h1,
  lede,
  eyebrow,
  graph,
  children,
  closeH,
  closeBody,
  closeCta,
  closeKicker,
  cta,
  pageClass,
}: {
  locale: Locale;
  path: string;
  h1: string;
  lede?: string;
  eyebrow?: string;
  graph: Record<string, unknown>[];
  children: ReactNode;
  closeH?: string;
  closeBody?: string;
  closeCta?: string;
  closeKicker?: string;
  /** Hero actions, split on " · " the same way as the closing CTA. */
  cta?: string;
  pageClass?: string;
}) {
  const copy = getCopy(locale);
  return (
    <Shell locale={locale} copy={copy} suffix={path}>
      <JsonLd graph={graph} />
      <main id="content" className={["story", pageClass].filter(Boolean).join(" ")}>
        <Section className="pricing-top" labelledBy="deck-h">
          <Container>
            <SectionHeader id="deck-h" as="h1" kicker={eyebrow} title={h1} lede={lede ? <EmailText text={lede} /> : undefined} />
            {cta ? <CtaPair locale={locale} path={path} label={cta} section={`${path}#hero`} ghost="btn-ghost" /> : null}
          </Container>
        </Section>
        {children}
        {closeH ? (
          <Section className="closing cta" labelledBy="close-h">
            <Container>
              <SectionHeader id="close-h" kicker={closeKicker} title={closeH} lede={closeBody ? <EmailText text={closeBody} /> : undefined} />
              {closeCta ? <CtaPair locale={locale} path={path} label={closeCta} section={path} ghost="btn-ghost-dark" /> : null}
            </Container>
          </Section>
        ) : null}
      </main>
    </Shell>
  );
}

export function SlotList({ items, icons = false, mark = "check" }: { items: string[]; icons?: boolean; mark?: "check" | "cross" }) {
  const visible = items.filter(Boolean);
  const Icon = mark === "cross" ? Cross : Check;
  return (
    <ul className={icons ? "points icons" : "points"} data-cols={icons ? balanceCols(visible.length) : 2}>
      {visible.map((item) => (
        <li key={item}>
          {icons ? <Icon className={mark === "cross" ? "ic is-no" : "ic"} /> : null}
          <span>
            <EmailText text={item} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function TextLink({ href, children }: { href: string; children: string }) {
  return <AppLink href={href}>{children}</AppLink>;
}

export function twin(locale: Locale, id: string): [string, string] {
  const parts = slot(locale, id).split(" · ");
  return [parts[0] ?? "", parts[1] ?? ""];
}
