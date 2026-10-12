import { allDocuments, hubCopy, isViewable, pathFor } from "@/content/seo";
import type { Locale } from "./config";
import { languageSwitchHref } from "./seo";

/** Path → language-switch href. Unpublished counterparts fall back to that locale's home. */
export function languageSwitchMap(locale: Locale): Record<string, string> {
  const other: Locale = locale === "en" ? "ar" : "en";
  const map: Record<string, string> = {};
  for (const kind of ["faq", "compare"] as const) {
    const path = kind === "faq" ? "/faq" : "/compare";
    map[path] = languageSwitchHref(locale, path, isViewable(hubCopy(kind, other).status));
  }
  for (const doc of allDocuments()) {
    const path = pathFor(doc);
    map[path] = languageSwitchHref(locale, path, isViewable(doc[other].status));
  }
  return map;
}
