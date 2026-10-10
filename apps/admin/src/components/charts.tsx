"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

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
    return <p className="text-sm text-muted-foreground">{emptyLabel}</p>;
  }
  return (
    <div className="h-48 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points ?? []} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} />
          <YAxis tickLine={false} axisLine={false} width={40} />
          <Tooltip />
          <Line type="monotone" dataKey="value" stroke="var(--primary)" strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Stat({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight">{formatStat(value)}</p>
    </div>
  );
}
