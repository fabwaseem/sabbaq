import type { Locale } from "@/lib/config";
import cookiesAr from "./legal/cookies.ar.md";
import cookiesEn from "./legal/cookies.en.md";
import dpaAr from "./legal/dpa.ar.md";
import dpaEn from "./legal/dpa.en.md";
import privacyAr from "./legal/privacy.ar.md";
import privacyEn from "./legal/privacy.en.md";
import refundAr from "./legal/refund.ar.md";
import refundEn from "./legal/refund.en.md";
import termsAr from "./legal/terms.ar.md";
import termsEn from "./legal/terms.en.md";

/** Approved legal pages, inlined by the bundler. Request time must not read these from disk. */
export const LEGAL_MARKDOWN: Record<"privacy" | "terms" | "refund" | "dpa" | "cookies", Record<Locale, string>> = {
  privacy: { en: privacyEn, ar: privacyAr },
  terms: { en: termsEn, ar: termsAr },
  refund: { en: refundEn, ar: refundAr },
  dpa: { en: dpaEn, ar: dpaAr },
  cookies: { en: cookiesEn, ar: cookiesAr },
};
