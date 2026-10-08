import type { Locale, MissingKey } from "@/lib/config";
import type { Dict } from "@/lib/types";

export function PlaceholderBanner({ locale, copy, missing }: { locale: Locale; copy: Dict; missing: MissingKey[] }) {
  if (!missing.length) return null;
  const items = copy.ui as Dict;
  const names = items.ph_items as Record<string, string>;
  const lead = locale === "ar" ? "بيانات مؤقتة" : "PLACEHOLDER";
  const label = [lead, ...missing.map((key) => names[key])].join(" · ");
  return <div className="ph-banner">{label}</div>;
}
