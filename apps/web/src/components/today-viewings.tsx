"use client";

import Link from "next/link";
import { usePoll } from "@/lib/use-poll";
import { copy } from "@/lib/i18n";
import { usePrefs } from "./preferences";

interface TodayViewing {
  conversationId: string;
  leadName: string | null;
  leadPhone: string;
  startsAt: string;
}

interface TodayGroup {
  agentId: string | null;
  agentName: string | null;
  viewings: TodayViewing[];
}

interface TodayViewings {
  date: string;
  timezone: string;
  groups: TodayGroup[];
}

export function TodayViewingsBoard() {
  const { locale } = usePrefs();
  const t = copy(locale);
  const { data, error } = usePoll<TodayViewings>("/api/desk/viewings/today", 8000);

  if (!data) {
    return (
      <div className="h-full p-6" aria-busy="true">
        <div className="h-8 w-64 animate-pulse rounded bg-surface-sunken" />
        <p className="sb-label mt-4">{error || t.loading}</p>
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto p-5 sm:p-6">
      <article className="overflow-hidden rounded-2xl border border-border shadow-sm bg-surface">
        <header className="border-b border-border px-6 py-5">
          <h1 className="text-[32px] font-semibold tracking-tight">{t.todaysViewings}</h1>
          <p className="text-sm text-text-muted">{t.todaysViewingsHelp}</p>
          <p className="mt-2 text-sm text-text-muted">
            <bdi dir="ltr" className="font-mono text-text">
              {data.date}
            </bdi>
          </p>
        </header>
        {data.groups.length === 0 ? (
          <p className="px-6 py-8 text-sm text-text-muted">{t.noViewingsToday}</p>
        ) : (
          <div className="flex flex-col gap-6 px-6 py-5">
            {data.groups.map((group) => (
              <section key={group.agentId ?? "unassigned"}>
                <h2 className="text-sm font-semibold">{group.agentName || t.unassigned}</h2>
                <ul className="mt-2 flex flex-col gap-2">
                  {group.viewings.map((viewing) => (
                    <li key={viewing.conversationId}>
                      <Link
                        href={`/leads/${viewing.conversationId}`}
                        className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm hover:bg-surface-sunken"
                      >
                        <span>{viewing.leadName || viewing.leadPhone}</span>
                        <bdi dir="ltr" className="font-mono text-text-muted">
                          {clock(viewing.startsAt, data.timezone, locale)}
                        </bdi>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </article>
    </div>
  );
}

function clock(startsAt: string, timeZone: string, locale: "en" | "ar"): string {
  const instant = new Date(startsAt);
  if (Number.isNaN(instant.getTime())) return startsAt;
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-AE-u-nu-latn" : "en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
}
