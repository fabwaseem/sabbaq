import { formatBudgetRange } from "@sabbaq/core";
import { leadStatusLabel } from "@sabbaq/core/labels";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { formatReplyTime } from "@/lib/sla";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || Number.isNaN(ms)) return "—";
  const text = formatReplyTime(Math.abs(ms), "en").text;
  return ms < 0 ? `−${text}` : text;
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
