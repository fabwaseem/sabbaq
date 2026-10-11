import { AppLink } from "./AppLink";
import type { Locale } from "@/lib/config";

const LABELS: Record<Locale, string> = { en: "EN", ar: "عربي" };

/** Two-way language control. The current locale is marked; the other is the link. */
export function LangSwitch({
  locale,
  href,
  label,
}: {
  locale: Locale;
  href: string;
  label: string;
}) {
  const other: Locale = locale === "en" ? "ar" : "en";
  return (
    <div className="lang-switch" role="group" aria-label={label}>
      {(["en", "ar"] as const).map((code) =>
        code === locale ? (
          <span key={code} aria-current="true" lang={code}>
            {LABELS[code]}
          </span>
        ) : (
          <AppLink key={code} href={href} hrefLang={other} lang={code}>
            {LABELS[code]}
          </AppLink>
        ),
      )}
    </div>
  );
}
