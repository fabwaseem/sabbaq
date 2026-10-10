import type { LocalePage, Source } from "@/content/seo/types";
import { site } from "./config";
import { slot } from "./deck";

export const ARABIC_FAQ_SLUGS = [
  "reply-time-property-finder-bayut-leads",
  "whatsapp-property-enquiries-dubai",
  "ai-assistant-reply-buyers-arabic",
  "does-meta-charge-for-ai-replies-whatsapp",
  "what-is-shadow-mode-ai-whatsapp",
  "route-property-leads-by-area-language",
  "ai-assistant-wrong-answer-guardrails",
] as const;

export function arabicFaqPage(slug: string, storedSources: Source[] = []): LocalePage | null {
  if (!ARABIC_FAQ_SLUGS.includes(slug as (typeof ARABIC_FAQ_SLUGS)[number])) return null;
  const text = (leaf: string) => slot("ar", `faqar.${slug}.${leaf}`);
  if (!text("h1")) return null;
  const sections = [];
  for (let n = 1; n <= 5; n += 1) {
    const h2 = text(`h2_${n}`);
    const paragraph = text(`p${n}`);
    if (h2 && paragraph) sections.push({ h2, paragraphs: [paragraph] });
  }
  const sourcesLine = text("sources");
  const colon = sourcesLine.indexOf(":");
  const sourcesHeading = colon >= 0 ? sourcesLine.slice(0, colon).trim() : sourcesLine;
  const labels = (colon >= 0 ? sourcesLine.slice(colon + 1) : "")
    .split(" · ")
    .map((label) => label.trim())
    .filter(Boolean);
  const sources =
    labels.length === storedSources.length
      ? labels.map((label, index) => ({ label, href: storedSources[index].href }))
      : storedSources;
  const demo = text("demo").split(" · ").filter(Boolean);
  const watch = site.videoUrl ?? "/ar/how-it-works#demo";
  return {
    status: "published",
    title: text("title"),
    description: text("meta"),
    h1: text("h1"),
    answer: text("answer"),
    checkedNote: text("checked"),
    sections,
    sources,
    sourcesHeading,
    linksHeading: text("related"),
    cta: demo.length
      ? {
          h2: demo[0],
          paragraphs: [],
          links: [
            { label: demo[0], href: watch },
            ...(demo[1] ? [{ label: demo[1], href: "/ar/book" }] : []),
          ],
        }
      : undefined,
  };
}
