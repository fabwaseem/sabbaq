/** Keeps the currency on the same line as the amount, including in WhatsApp. */
const NBSP = "\u00A0";

export function formatAed(amount: number): string {
  return `AED${NBSP}${Math.round(amount).toLocaleString("en-US")}`;
}

export function formatPriceShort(amount: number): string {
  if (amount >= 1_000_000) {
    const millions = amount / 1_000_000;
    const text =
      millions % 1 === 0
        ? millions.toFixed(0)
        : millions.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
    return `AED${NBSP}${text}m`;
  }
  if (amount >= 10_000) {
    return `AED${NBSP}${Math.round(amount / 1000)}k`;
  }
  return formatAed(amount);
}

export function formatBudgetRange(
  min: number | null,
  max: number | null,
): string {
  if (min == null && max == null) return "—";
  if (min != null && max != null && min > 0 && max > min) {
    const stated = statedBudgetAmount(min, max);
    if (stated != null) return `about ${formatPriceShort(stated)}`;
    return `${formatPriceShort(min)}–${formatPriceShort(max).replace(/^AED\s/, "")}`;
  }
  if (max != null && (min == null || min === 0)) {
    return `up to ${formatPriceShort(max)}`;
  }
  if (min != null && max == null) return `${formatPriceShort(min)}+`;
  if (max != null) return formatPriceShort(max);
  return "—";
}

/** Sale and rent tap bands. A pair that matches one stays a range. */
const TAP_BANDS: Array<[number, number]> = [
  [1_000_000, 2_000_000],
  [2_000_000, 4_000_000],
  [80_000, 120_000],
  [120_000, 180_000],
];

/**
 * The amount a lead actually said, when min/max is the synthetic window we
 * store around it. Null for tap bands and for a range they named both ends of.
 * An 0.8 floor displays as the top ("1.7m", not "1.36m–1.7m"). ±10% displays
 * as the center. A 1–4 thousand residue on a round 10k figure is a bedroom
 * count that leaked in before ألف ("ثلاث غرف" + "٢٠٠ ألف" stored as 203).
 */
export function statedBudgetAmount(min: number, max: number): number | null {
  if (!(min > 0 && max > min)) return null;
  if (TAP_BANDS.some(([lo, hi]) => lo === min && hi === max)) return null;
  if (Math.abs(min - Math.round(max * 0.8)) <= 1) return snapCountLeak(max);
  const center = Math.round((min + max) / 2);
  if (Math.abs(Math.round(center * 0.9) - min) <= 1 && Math.abs(Math.round(center * 1.1) - max) <= 1) {
    return snapCountLeak(center);
  }
  return null;
}

function snapCountLeak(amount: number): number {
  if (amount < 10_000 || amount >= 1_000_000) return amount;
  const thousands = Math.round(amount / 1000);
  const residue = thousands % 10;
  if (residue >= 1 && residue <= 4) return (thousands - residue) * 1000;
  return amount;
}
