"use client";

import { copy } from "@/lib/i18n";
import { usePrefs } from "@/components/preferences";
import { Seal } from "@/components/logo";

export default function PilotPage() {
  const { locale } = usePrefs();
  const t = copy(locale);
  return (
    <div className="h-full overflow-auto p-5 sm:p-6">
      <article className="flex min-h-[640px] flex-col justify-between rounded-xl bg-inverse px-8 py-10 text-inverse-fg">
        <div>
          <p className="sb-label text-sb-signal">{t.pilotKicker}</p>
          <h1 className="mt-3 text-[56px] font-semibold leading-none tracking-tight">{t.pilotPrice}</h1>
          <p className="mt-4 max-w-3xl text-2xl leading-snug">{t.pilotLead}</p>
        </div>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          <Point title={t.pilot1} body={t.pilot1b} />
          <Point title={t.pilot2} body={t.pilot2b} />
          <Point title={t.pilot3} body={t.pilot3b} />
        </div>
        <div className="mt-10 flex items-end justify-between gap-6">
          <p className="max-w-xl text-sm text-[color:color-mix(in_oklab,var(--sb-inverse-fg)_80%,transparent)]">{t.pilotFoot}</p>
          <div className="text-end">
            <div className="sb-label text-sb-signal">{t.replyWord}</div>
            <div className="font-mono text-5xl font-semibold tracking-tight">PILOT</div>
            <div className="mt-3 flex items-center justify-end gap-2 text-[11px] text-[color:color-mix(in_oklab,var(--sb-inverse-fg)_70%,transparent)]">
              <Seal className="h-4 w-4" />
              <span>{t.powered}</span>
            </div>
          </div>
        </div>
      </article>
    </div>
  );
}

function Point({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-lg bg-[color:color-mix(in_oklab,var(--sb-inverse-fg)_10%,transparent)] p-4">
      <h2 className="text-2xl font-semibold">{title}</h2>
      <p className="mt-2 text-sm text-[color:color-mix(in_oklab,var(--sb-inverse-fg)_85%,transparent)]">{body}</p>
    </div>
  );
}
