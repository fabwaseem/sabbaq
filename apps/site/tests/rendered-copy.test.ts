import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pages = [
  ".next/server/app/en.html",
  ".next/server/app/ar.html",
  ".next/server/app/en/pricing.html",
  ".next/server/app/ar/pricing.html",
  ".next/server/app/en/privacy.html",
  ".next/server/app/ar/privacy.html",
  ".next/server/app/en/terms.html",
  ".next/server/app/ar/terms.html",
  ".next/server/app/en/refund.html",
  ".next/server/app/ar/refund.html",
  ".next/server/app/en/dpa.html",
  ".next/server/app/ar/dpa.html",
  ".next/server/app/en/cookies.html",
  ".next/server/app/ar/cookies.html",
  ".next/server/app/en/faq.html",
  ".next/server/app/en/faq/reply-time-property-finder-bayut-leads.html",
  ".next/server/app/en/faq/does-meta-charge-for-ai-replies-whatsapp.html",
  ".next/server/app/en/faq/ai-assistant-reply-buyers-arabic.html",
  ".next/server/app/en/faq/whatsapp-property-enquiries-dubai.html",
  ".next/server/app/en/faq/route-property-leads-by-area-language.html",
  ".next/server/app/en/faq/what-is-shadow-mode-ai-whatsapp.html",
  ".next/server/app/en/compare.html",
  ".next/server/app/en/compare/sabbaq-vs-tend.html",
  ".next/server/app/en/compare/sabbaq-vs-conversure.html",
  ".next/server/app/en/compare/sabbaq-vs-kendal-ai.html",
  ".next/server/app/en/compare/sabbaq-vs-ai-agency.html",
  ".next/server/app/en/faq/ai-assistant-wrong-answer-guardrails.html",
  ".next/server/app/_not-found.html",
];

function visibleText(html: string): string {
  const withoutEmbedded = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
  const meta = [...withoutEmbedded.matchAll(/<meta\b[^>]*\bcontent="([^"]*)"/gi)].map((match) => match[1]).join("\n");
  const text = withoutEmbedded.replace(/<[^>]+>/g, "");
  return `${text}\n${meta}`;
}

describe("rendered copy", () => {
  it("does not leave markup in the built page text", () => {
    for (const file of pages) {
      expect(existsSync(file), `${file} is missing; run the production build first`).toBe(true);
      const text = visibleText(readFileSync(file, "utf8"));
      expect(text, file).not.toContain("<bdi");
      expect(text, file).not.toContain("</");
      expect(text, file).not.toContain("&lt;");
    }
  });
});
