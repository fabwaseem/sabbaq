import { AppLink } from "./AppLink";
import { Shell } from "./Shell";
import { legalDoc, type LegalKind } from "@/content/legal";
import type { Locale } from "@/lib/config";

export function LegalView({ locale, kind }: { locale: Locale; kind: LegalKind }) {
  const doc = legalDoc(kind, locale);
  const other: Locale = locale === "en" ? "ar" : "en";
  return (
    <Shell locale={locale} langHref={`/${other}/${kind}`}>
      <main id="content" className="page">
        <article className="wrap prose legal">
          <p className="crumbs">
            <AppLink href={`/${locale}`}>{locale === "ar" ? "الرئيسية" : "Home"}</AppLink>
            <span aria-hidden="true"> · </span>
            <span>{doc.title}</span>
          </p>
          <h1>{doc.title}</h1>
          <p className="fine">
            <bdi className="ltr">{doc.version}</bdi>
            {" · "}
            <bdi className="ltr">{doc.effective}</bdi>
          </p>
          {doc.toc.length ? (
            <nav className="toc" aria-label={locale === "ar" ? "المحتويات" : "Contents"}>
              {doc.toc.map((item) => (
                <a key={item.id} href={`#${item.id}`}>
                  {item.text}
                </a>
              ))}
            </nav>
          ) : null}
          <div dangerouslySetInnerHTML={{ __html: doc.html }} />
        </article>
      </main>
    </Shell>
  );
}
