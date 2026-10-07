import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || Number.isNaN(ms)) return "—";
  const sign = ms < 0 ? "−" : "";
  const abs = Math.abs(ms);
  if (abs < 1000) return `${sign}<1s`;
  const seconds = Math.round(abs / 1000);
  if (seconds < 60) return `${sign}${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${sign}${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${sign}${hours}h ${minutes % 60}m`;
}

export function formatMoney(amount: number | null | undefined): string {
  if (amount == null) return "—";
  return `AED ${Math.round(amount).toLocaleString("en-US")}`;
}

export function budgetLabel(min: number | null, max: number | null): string {
  if (min == null && max == null) return "—";
  const short = (value: number) => {
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}m`;
    if (value >= 1000) return `${Math.round(value / 1000)}k`;
    return String(value);
  };
  if (min && max && min !== max) return `AED ${short(min)}–${short(max)}`;
  if (max != null && !min) return `up to AED ${short(max)}`;
  if (max != null) return `AED ${short(max)}`;
  return `AED ${short(min ?? 0)}+`;
}

export function hasArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

export function statusLabel(status: string): string {
  switch (status) {
    case "new":
      return "New";
    case "qualifying":
      return "Qualifying";
    case "qualified":
      return "Qualified";
    case "handed_off":
      return "Handed off";
    case "viewing_booked":
      return "Viewing booked";
    case "lost":
      return "Lost";
    default:
      return status;
  }
}
