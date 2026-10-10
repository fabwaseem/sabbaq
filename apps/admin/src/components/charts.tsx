"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { statCard } from "@/components/ui";

export type SeriesPoint = { label: string; value: number };

export const EMPTY_SERIES = "No data";

export function seriesIsEmpty(points: SeriesPoint[] | null | undefined): boolean {
  if (!points || points.length === 0) return true;
  return points.some((point) => !Number.isFinite(point.value));
}

export function formatStat(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en").format(value);
}

export function TimeSeries({ points, emptyLabel = EMPTY_SERIES }: { points: SeriesPoint[] | null; emptyLabel?: string }) {
  if (seriesIsEmpty(points)) {
    return <p className="rounded-lg border border-dashed border-border-strong bg-surface px-4 py-8 text-center text-sm text-text-muted">{emptyLabel}</p>;
  }
  return (
    <div className="h-48 w-full rounded-lg border border-border bg-surface p-3 shadow-sm">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points ?? []} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--sb-border)" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--sb-text-muted)", fontSize: 11 }} />
          <YAxis tickLine={false} axisLine={false} width={40} tick={{ fill: "var(--sb-text-muted)", fontSize: 11 }} />
          <Tooltip />
          <Line type="monotone" dataKey="value" stroke="var(--sb-accent)" strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Stat({ label, value }: { label: string; value: number | null }) {
  return (
    <div className={statCard}>
      <p className="sb-label">{label}</p>
      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-text">{formatStat(value)}</p>
    </div>
  );
}
