import { formatBudgetRange } from "@awwal/core";
import { leadStatusLabel } from "@awwal/core/labels";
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
  return formatBudgetRange(min, max);
}

export function statusLabel(status: string): string {
  return leadStatusLabel(status);
}
