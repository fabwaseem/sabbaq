"use client";

import { PrefsToggle } from "./prefs-toggle";
import { Lockup, StackedMark } from "../logo";
import { usePrefs } from "../preferences";
import { copy } from "@/lib/i18n";
import { labelClass } from "../ui";

/**
 * Desktop splits the form from a quiet brand panel. Mobile is the form only,
 * so the login card stays above the fold. The sadu band sits on the panel, not under the form.
 */
export function AuthPanel({
  title,
  lede,
  children,
}: {
  title: string;
  lede?: string;
  /** Accepted so older call sites compile. The language toggle lives on the form side. */
  corner?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { locale } = usePrefs();
  const t = copy(locale);
  const otherLang = locale === "ar" ? "en" : "ar";
  const otherDir = locale === "ar" ? "ltr" : "rtl";

  return (
    <main className="min-h-dvh bg-bg text-text lg:grid lg:grid-cols-2">
      <aside className="relative hidden flex-col justify-between overflow-hidden border-e border-border bg-surface px-12 py-10 lg:flex">
        <Lockup />
        <div className="max-w-md pb-6">
          <p className="text-[40px] font-semibold leading-[1.15] tracking-tight">{t.loginTagline}</p>
          <p className="mt-3 text-[15px] text-text-muted" lang={otherLang} dir={otherDir}>
            {t.loginOther}
          </p>
          <p className="mt-8 max-w-sm text-sm leading-6 text-text">{t.authProof}</p>
        </div>
        <img src="/brand/sadu-band_light.svg" alt="" className="sb-theme-light pointer-events-none absolute inset-x-0 bottom-0 h-3 w-full object-cover sb-no-flip" />
        <img src="/brand/sadu-band_dark.svg" alt="" className="sb-theme-dark pointer-events-none absolute inset-x-0 bottom-0 h-3 w-full object-cover sb-no-flip" />
      </aside>
      <section className="relative flex min-h-dvh flex-col">
        <PrefsToggle />
        <div className="flex flex-1 items-center justify-center px-5 py-6">
          <div className="w-full max-w-[400px]">
            <div className="mb-3 flex justify-center lg:hidden">
              <StackedMark className="h-11" />
            </div>
            <h1 className="text-center text-xl font-semibold tracking-tight lg:text-start">{title}</h1>
            {lede ? <p className="mt-1 text-center text-sm leading-5 text-text-muted lg:text-start">{lede}</p> : null}
            <div className="mt-4">{children}</div>
          </div>
        </div>
      </section>
    </main>
  );
}

export function AuthField({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className={labelClass} htmlFor={id}>
        {label}
      </label>
      <div className="mt-1">{children}</div>
    </div>
  );
}
