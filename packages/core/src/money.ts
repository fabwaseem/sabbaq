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
  if (min != null && max != null && min > 0 && min !== max) {
    return `${formatPriceShort(min)}–${formatPriceShort(max)}`;
  }
  if (max != null && (min == null || min === 0)) {
    return `up to ${formatPriceShort(max)}`;
  }
  if (min != null && max == null) return `${formatPriceShort(min)}+`;
  if (max != null) return formatPriceShort(max);
  return "—";
}
