/**
 * Public numbers. Batch 1 reads founding scope from here.
 * Home, pricing, FAQ, JSON-LD and llms.txt use the same object (B2-02).
 */
export const siteNumbers = {
  founding: {
    total: 10,
    endsAt: "2026-12-31T20:00:00.000Z",
    endsLabel: { en: "31 Dec 2026", ar: "31 ديسمبر 2026" },
  },
  trialDays: 14,
  foundingTrialDays: 30,
} as const;

export function foundingScope(locale: "en" | "ar"): string {
  const total = siteNumbers.founding.total;
  const date = siteNumbers.founding.endsLabel[locale];
  if (locale === "ar") return `لأول ${total} وكالات أو حتى ${date}، أيهما أسبق`;
  return `the first ${total} brokerages or until ${date}, whichever comes first`;
}
