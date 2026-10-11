"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { usePoll } from "@/lib/use-poll";
import type { Agent } from "@/lib/types";
import { copy, statusText } from "@/lib/i18n";
import { usePrefs } from "../preferences";
import { btnSecondary, inputClass, labelClass } from "../ui";

const STATUSES = ["new", "qualifying", "qualified", "handed_off", "viewing_booked", "lost"];

export function LeadExportBar() {
  const { locale } = usePrefs();
  const t = copy(locale);
  const { data: agents } = usePoll<Agent[]>("/api/desk/agents", 8000);
  const [filters, setFilters] = useState({ from: "", to: "", status: "", agent: "" });
  const params = new URLSearchParams();
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.status) params.set("status", filters.status);
  if (filters.agent) params.set("agent", filters.agent);
  const query = params.toString();

  return (
    <section className="rounded-lg border border-border bg-surface px-4 py-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold">{t.exportLeadsTitle}</h2>
          <p className="text-sm text-text-muted">{t.exportLeadsHelp}</p>
        </div>
        <a className={btnSecondary} href={`/api/desk/leads/export${query ? `?${query}` : ""}`}>
          <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
          {t.exportLeads}
        </a>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className={labelClass}>
          {t.dateFrom}
          <input
            className={`${inputClass} mt-1`}
            dir="ltr"
            type="date"
            value={filters.from}
            onChange={(event) => setFilters({ ...filters, from: event.target.value })}
          />
        </label>
        <label className={labelClass}>
          {t.dateTo}
          <input
            className={`${inputClass} mt-1`}
            dir="ltr"
            type="date"
            value={filters.to}
            onChange={(event) => setFilters({ ...filters, to: event.target.value })}
          />
        </label>
        <label className={labelClass}>
          {t.colStatus}
          <select
            className={`${inputClass} mt-1`}
            value={filters.status}
            onChange={(event) => setFilters({ ...filters, status: event.target.value })}
          >
            <option value="">{t.all}</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {statusText(status, locale)}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          {t.assignedAgent}
          <select
            className={`${inputClass} mt-1`}
            value={filters.agent}
            onChange={(event) => setFilters({ ...filters, agent: event.target.value })}
          >
            <option value="">{t.all}</option>
            <option value="unassigned">{t.unassigned}</option>
            {(agents ?? []).map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}
