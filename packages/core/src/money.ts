export function formatAed(amount: number): string {
  return `AED ${Math.round(amount).toLocaleString("en-US")}`;
}

export function formatPriceShort(amount: number): string {
  if (amount >= 1_000_000) {
    const millions = amount / 1_000_000;
    const text =
      millions % 1 === 0
        ? millions.toFixed(0)
        : millions.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
    return `AED ${text}m`;
  }
  if (amount >= 10_000) {
    return `AED ${Math.round(amount / 1000)}k`;
  }
  return formatAed(amount);
}

export function formatBudgetRange(
  min: number | null,
  max: number | null,
): string {
  if (min == null && max == null) return "—";
  if (min != null && max != null && min > 0 && max > min) {
    const about = approximateCenter(min, max);
    if (about != null) return `about ${formatPriceShort(about)}`;
    return `${formatPriceShort(min)}–${formatPriceShort(max).replace(/^AED\s/, "")}`;
  }
  if (max != null && (min == null || min === 0)) {
    return `up to ${formatPriceShort(max)}`;
  }
  if (min != null && max == null) return `${formatPriceShort(min)}+`;
  if (max != null) return formatPriceShort(max);
  return "—";
}

/** ±10% around a spoken amount displays as "about AED 1.2m", not the raw ends. */
function approximateCenter(min: number, max: number): number | null {
  const center = Math.round((min + max) / 2);
  if (center <= 0) return null;
  if (Math.abs(Math.round(center * 0.9) - min) > 1) return null;
  if (Math.abs(Math.round(center * 1.1) - max) > 1) return null;
  return center;
}
