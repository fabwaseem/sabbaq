import type { Locale } from "@/lib/config";
import cookiesAr from "../../../../content/site/legal/cookies.ar.md";
import cookiesEn from "../../../../content/site/legal/cookies.en.md";
import dpaAr from "../../../../content/site/legal/dpa.ar.md";
import dpaEn from "../../../../content/site/legal/dpa.en.md";
import privacyAr from "../../../../content/site/legal/privacy.ar.md";
import privacyEn from "../../../../content/site/legal/privacy.en.md";
import refundAr from "../../../../content/site/legal/refund.ar.md";
import refundEn from "../../../../content/site/legal/refund.en.md";
import termsAr from "../../../../content/site/legal/terms.ar.md";
import termsEn from "../../../../content/site/legal/terms.en.md";

/** Approved legal pages, inlined by the bundler. Request time must not read these from disk. */
export const LEGAL_MARKDOWN: Record<"privacy" | "terms" | "refund" | "dpa" | "cookies", Record<Locale, string>> = {
  privacy: { en: privacyEn, ar: privacyAr },
  terms: { en: termsEn, ar: termsAr },
  refund: { en: refundEn, ar: refundAr },
  dpa: { en: dpaEn, ar: dpaAr },
  cookies: { en: cookiesEn, ar: cookiesAr },
};
