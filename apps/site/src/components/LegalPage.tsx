import type { ReactNode } from "react";
import { Shell } from "./Shell";
import { LEGAL_EMAIL, legalDoc, legalMode, type LegalKind } from "@/content/legal";
import { getCopy } from "@/lib/copy";
import { site, type Locale } from "@/lib/config";
import { text, type Dict } from "@/lib/types";

const DRAFT: Record<Locale, string> = {
  en: "Draft. This is not yet the policy and is shown only on preview hosts.",
  ar: "مسودة. هذه ليست السياسة المعتمدة بعد، وتظهر على بيئات المعاينة فقط.",
};

const UPDATED: Record<Locale, string> = { en: "Last updated", ar: "آخر تحديث" };

function paragraph(line: string): ReactNode {
  const parts = line.split(LEGAL_EMAIL);
  return parts.flatMap((part, index) =>
    index === 0
      ? [part]
      : [
          <a key={index} href={`mailto:${site.billingEmail}`}>
            <bdi dir="ltr">{site.billingEmail}</bdi>
          </a>,
          part,
        ],
  );
}

/** Terms, privacy and refund share one layout. Unpublished text never renders on the production host. */
export function LegalPage({ kind, locale, extra }: { kind: LegalKind; locale: Locale; extra?: ReactNode }) {
  const copy = getCopy(locale);
  const ui = copy.ui as Dict;
  const doc = legalDoc(kind, locale);
  const mode = legalMode(doc, site);
  return (
    <Shell locale={locale} copy={copy} suffix={`/${kind}`} legal>
      <main id="content" className="wrap">
        <h1>{mode === "stub" ? text(ui.legal_h) : doc.title}</h1>
        {mode === "stub" ? <p className="stub">{text(ui.legal_p)}</p> : null}
        {mode === "draft" ? (
          <p className="draft" role="note">
            {DRAFT[locale]}
          </p>
        ) : null}
        {mode === "published" && doc.updated ? (
          <p className="updated">
            {UPDATED[locale]}: <bdi dir="ltr">{doc.updated}</bdi>
          </p>
        ) : null}
        {mode === "stub"
          ? null
          : doc.sections.map((section) => (
              <section key={section.h}>
                <h2>{section.h}</h2>
                {section.p.map((line) => (
                  <p key={line}>{paragraph(line)}</p>
                ))}
              </section>
            ))}
        {extra}
      </main>
    </Shell>
  );
}

export function legalIndexable(kind: LegalKind, locale: Locale): boolean {
  return legalMode(legalDoc(kind, locale), site) === "published";
}
