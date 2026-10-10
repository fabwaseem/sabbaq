import { LEGAL_KINDS, loadLegal, type LegalDocument, type LegalKind } from "./legal-markdown";
import type { Locale } from "@/lib/config";

export { LEGAL_EFFECTIVE, LEGAL_KINDS, type LegalKind } from "./legal-markdown";

export function legalDoc(kind: LegalKind, locale: Locale): LegalDocument {
  return loadLegal(kind, locale);
}

/** Every approved page is published in both locales. */
export function legalMode(): "published" {
  return "published";
}
