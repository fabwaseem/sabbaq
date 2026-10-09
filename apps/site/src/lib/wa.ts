export const WA_INTRO = {
  en: "Hi Sabbaq, I run a brokerage in Dubai and want to see how you answer our portal leads.",
  ar: "مرحباً سبّاق، لدينا شركة وساطة عقارية في دبي ونريد أن نرى كيف تردّون على عملاء البوابات العقارية.",
} as const;

export function waLink(digits: string | null, text?: string): string | null {
  if (!digits) return null;
  const base = `https://wa.me/${digits}`;
  if (!text) return base;
  return `${base}?text=${encodeURIComponent(text)}`;
}
