import { CookieSettings } from "../chrome/CookieSettings";
import { Container, Section } from "../ui/primitives";
import { Shell } from "../chrome/Shell";
import { legalDoc, type LegalKind } from "@/content/legal";
import { getCopy } from "@/lib/copy";
import type { Locale } from "@/lib/config";

const CHROME = {
  en: { version: "Version", updated: "Last updated", toc: "On this page" },
  ar: { version: "الإصدار", updated: "آخر تحديث", toc: "في هذه الصفحة" },
} as const;

/** Renders an approved legal page. The markdown body is not edited. */
export function LegalPage({ kind, locale }: { kind: LegalKind; locale: Locale }) {
  const copy = getCopy(locale);
  const doc = legalDoc(kind, locale);
  const chrome = CHROME[locale];
  return (
    <Shell locale={locale} copy={copy} suffix={`/${kind}`} legal>
      <main id="content">
        <Section variant="prose">
        <Container>
        <p className="updated">
          {chrome.version} <bdi>{doc.version}</bdi>
          {" · "}
          {chrome.updated} <bdi dir="ltr">{doc.effective}</bdi>
        </p>
        {doc.toc.length ? (
          <nav className="legal-toc" aria-label={chrome.toc}>
            <p>{chrome.toc}</p>
            <ol>
              {doc.toc.map((item) => (
                <li key={item.id}>
                  <a href={`#${item.id}`}>{item.text}</a>
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
        <div className="prose" dir={doc.dir} dangerouslySetInnerHTML={{ __html: doc.html }} />
        {kind === "cookies" ? (
          <p className="updated">
            <CookieSettings locale={locale} />
          </p>
        ) : null}
        </Container>
        </Section>
      </main>
    </Shell>
  );
}

export function legalIndexable(): boolean {
  return true;
}
