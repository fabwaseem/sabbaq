"use client";

import { forwardRef, useEffect, useImperativeHandle, useState } from "react";
import { X } from "lucide-react";
import { DEMO_AREAS, type GoLiveCheck } from "@sabbaq/core";
import type { Copy } from "@/lib/i18n";
import {
  errorDay,
  errorField,
  licenceInput,
  onboardingErrorCode,
  withArea,
  withHoliday,
  type AreaInput,
  type OnboardingErrorCode,
} from "@/lib/onboarding";
import type { Settings, Weekday } from "@/lib/types";
import { usePoll } from "@/lib/use-poll";
import { cn } from "@/lib/utils";
import { btnSecondary, inputClass, labelClass } from "../ui";

const DAYS: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DEFAULT_DAY = { open: "09:00", close: "18:00" };

type Hours = Record<Weekday, { open: string; close: string } | null>;

interface ProfileForm {
  name: string;
  brandName: string;
  licence: string;
  deferred: boolean;
  areas: AreaInput[];
  languages: Array<"en" | "ar">;
  hours: Hours;
  holidays: string[];
}

export interface StepFormHandle {
  /** Saves the form. False, or the error, keeps the user on the step. */
  save(): Promise<boolean | FieldError>;
}

export interface FieldError {
  code: OnboardingErrorCode;
  field: string | null;
  limit?: number;
  missing?: GoLiveCheck[];
  /** Meta's redacted reason, for signup failures only. */
  detail?: string;
  /** API sentence when the code has no desk copy, or the body nested the real error. */
  message?: string;
}

function formOf(settings: Settings): ProfileForm {
  const hours = Object.fromEntries(DAYS.map((day) => [day, settings.businessHours?.[day] ?? null])) as Hours;
  const languages = (["en", "ar"] as const).filter((lang) => (settings.languages ?? ["en", "ar"]).includes(lang));
  return {
    name: settings.name ?? settings.brokerageName,
    brandName: settings.brokerageName,
    licence: settings.licenceNumber ?? "",
    deferred: settings.licenceDeferred === true,
    areas: settings.areas ?? [],
    languages: languages.length ? [...languages] : ["en", "ar"],
    hours,
    holidays: settings.closedDates?.dates ?? [],
  };
}

function clientError(form: ProfileForm): FieldError | null {
  for (const [field, value] of [
    ["name", form.name],
    ["brokerageName", form.brandName],
  ] as const) {
    const length = value.trim().length;
    if (length < 2 || length > 120) return { code: "invalid_name", field };
  }
  if (!licenceInput(form.licence).valid) return { code: "invalid_licence", field: "licenceNumber" };
  if (form.languages.length === 0) return { code: "invalid_languages", field: "languages" };
  for (const day of DAYS) {
    const value = form.hours[day];
    if (value && !(value.open && value.close && value.open < value.close)) return { code: "invalid_hours", field: `businessHours.${day}` };
  }
  return null;
}

export const ProfileStep = forwardRef<StepFormHandle, { t: Copy; external: FieldError | null }>(function ProfileStep({ t, external }, ref) {
  const p = t.onboarding.profile;
  const settings = usePoll<Settings>("/api/desk/settings", 60000);
  const [form, setForm] = useState<ProfileForm | null>(null);
  const [error, setError] = useState<FieldError | null>(null);
  const [areaName, setAreaName] = useState("");
  const [areaNameAr, setAreaNameAr] = useState("");
  const [holiday, setHoliday] = useState("");

  useEffect(() => {
    if (!form && settings.data) setForm(formOf(settings.data));
  }, [form, settings.data]);

  useEffect(() => {
    setError(external);
  }, [external]);

  useImperativeHandle(
    ref,
    () => ({
      async save() {
        if (!form) return false;
        const local = clientError(form);
        if (local) {
          setError(local);
          return false;
        }
        setError(null);
        try {
          const response = await fetch("/api/desk/settings", {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              name: form.name.trim(),
              brokerageName: form.brandName.trim(),
              licenceNumber: licenceInput(form.licence).digits,
              licenceDeferred: form.deferred,
              areas: form.areas,
              languages: form.languages,
              businessHours: form.hours,
              closedDates: { dates: form.holidays },
            }),
          });
          if (response.ok) return true;
          const payload = await response.json().catch(() => null);
          setError({ code: onboardingErrorCode(response.status, payload), field: (payload as { field?: string } | null)?.field ?? null });
          return false;
        } catch {
          setError({ code: "generic", field: null });
          return false;
        }
      },
    }),
    [form],
  );

  if (!form) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        {[0, 1, 2].map((row) => (
          <div key={row} className="h-16 animate-pulse rounded-lg bg-surface-sunken" />
        ))}
      </div>
    );
  }

  const section = errorField(error?.field);
  const badDay = errorDay(error?.field);
  const message = error ? t.onboarding.errors[error.code] : "";
  const fieldMessage = (name: string) =>
    section === name ? (
      <p role="alert" className="mt-1.5 text-[13px] text-danger">
        {message}
      </p>
    ) : null;
  const suggestions = DEMO_AREAS.filter((area) => !form.areas.some((item) => item.name.toLowerCase() === area.name.toLowerCase())).slice(0, 8);
  const set = (patch: Partial<ProfileForm>) => setForm({ ...form, ...patch });

  function addArea(name: string, nameAr?: string) {
    set({ areas: withArea(form!.areas, name, nameAr) });
    if (section === "areas") setError(null);
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="grid gap-4 rounded-lg border border-border bg-surface p-5 sm:grid-cols-2">
        <label className={labelClass}>
          {p.legalName}
          <input className={cn(inputClass, "mt-1.5")} maxLength={120} autoComplete="organization" value={form.name} onChange={(event) => set({ name: event.target.value })} />
          {fieldMessage("name")}
        </label>
        <label className={labelClass}>
          {p.brandName}
          <input className={cn(inputClass, "mt-1.5")} maxLength={120} value={form.brandName} onChange={(event) => set({ brandName: event.target.value })} />
          <span className="mt-1 block text-[12px] font-normal text-text-muted">{p.brandHint}</span>
          {fieldMessage("brokerageName")}
        </label>
        <div className="sm:col-span-2">
          <label className={labelClass} htmlFor="licence">
            {p.licence}
          </label>
          <input
            id="licence"
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            maxLength={40}
            className={cn(inputClass, "mt-1.5 max-w-xs font-mono")}
            value={form.licence}
            aria-invalid={section === "licenceNumber"}
            onChange={(event) => set({ licence: event.target.value.replace(/[^\d\s]/g, "") })}
          />
          <p className="mt-1 text-[12px] text-text-muted">{p.licenceHint}</p>
          <label className="mt-2.5 flex items-start gap-2.5 text-sm">
            <input type="checkbox" checked={form.deferred} onChange={(event) => set({ deferred: event.target.checked })} className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {p.licenceDefer}
              {form.deferred ? <span className="mt-0.5 block text-[12px] text-text-muted">{p.licenceDeferNote}</span> : null}
            </span>
          </label>
          {fieldMessage("licenceNumber")}
        </div>
      </section>

      <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="areas-title">
        <h2 id="areas-title" className="text-[15px] font-semibold">
          {p.areas}
        </h2>
        <p className="mt-0.5 text-[13px] text-text-muted">{p.areasHint}</p>
        {form.areas.length ? (
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {form.areas.map((area) => (
              <li key={area.name} className="inline-flex items-center gap-1 rounded-full border border-border-strong bg-bg py-1 pe-1 ps-3 text-[13px]">
                <span lang="en">{area.name}</span>
                {area.nameAr ? <span className="text-text-muted" lang="ar">· {area.nameAr}</span> : null}
                <button
                  type="button"
                  className="grid h-5 w-5 place-items-center rounded-full text-text-muted hover:bg-surface-sunken hover:text-text"
                  aria-label={`${p.remove} ${area.name}`}
                  onClick={() => set({ areas: form.areas.filter((item) => item.name !== area.name) })}
                >
                  <X className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-[13px] text-text-muted">{p.noAreas}</p>
        )}
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            addArea(areaName, areaNameAr);
            setAreaName("");
            setAreaNameAr("");
          }}
        >
          <label className={cn(labelClass, "min-w-40 flex-1")}>
            {p.areaName}
            <input className={cn(inputClass, "mt-1.5")} dir="ltr" maxLength={80} value={areaName} onChange={(event) => setAreaName(event.target.value)} />
          </label>
          <label className={cn(labelClass, "min-w-40 flex-1")}>
            {p.areaNameAr}
            <input className={cn(inputClass, "mt-1.5")} dir="rtl" lang="ar" maxLength={80} value={areaNameAr} onChange={(event) => setAreaNameAr(event.target.value)} />
          </label>
          <button type="submit" className={btnSecondary} disabled={!areaName.trim()}>
            {p.addArea}
          </button>
        </form>
        {suggestions.length ? (
          <div className="mt-3">
            <p className="sb-label">{p.suggestions}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {suggestions.map((area) => (
                <button
                  key={area.name}
                  type="button"
                  className="rounded-full border border-dashed border-border-strong px-2.5 py-1 text-[12.5px] text-text-muted hover:border-solid hover:text-text"
                  onClick={() => addArea(area.name, area.nameAr)}
                >
                  + {area.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {fieldMessage("areas")}
      </section>

      <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="hours-title">
        <h2 id="hours-title" className="text-[15px] font-semibold">
          {p.hours}
        </h2>
        <p className="mt-0.5 text-[13px] text-text-muted">{p.hoursHint}</p>
        <ul className="mt-3 flex flex-col divide-y divide-border">
          {DAYS.map((day) => {
            const value = form.hours[day];
            const wrong = badDay === day;
            return (
              <li key={day} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
                <span className="w-24 text-sm font-medium">{t.onboarding.weekdays[day]}</span>
                <label className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={value !== null}
                    onChange={(event) => set({ hours: { ...form.hours, [day]: event.target.checked ? { ...DEFAULT_DAY } : null } })}
                    className="h-4 w-4"
                  />
                  {value ? p.open : p.closed}
                </label>
                {value ? (
                  <div className="flex items-center gap-2" dir="ltr">
                    <input
                      type="time"
                      aria-label={`${t.onboarding.weekdays[day]} ${p.opens}`}
                      aria-invalid={wrong}
                      className={cn(inputClass, "h-9 w-30", wrong && "border-danger")}
                      value={value.open}
                      onChange={(event) => set({ hours: { ...form.hours, [day]: { ...value, open: event.target.value } } })}
                    />
                    <span className="text-text-muted">–</span>
                    <input
                      type="time"
                      aria-label={`${t.onboarding.weekdays[day]} ${p.closes}`}
                      aria-invalid={wrong}
                      className={cn(inputClass, "h-9 w-30", wrong && "border-danger")}
                      value={value.close}
                      onChange={(event) => set({ hours: { ...form.hours, [day]: { ...value, close: event.target.value } } })}
                    />
                  </div>
                ) : null}
                {wrong ? (
                  <p role="alert" className="w-full text-[13px] text-danger">
                    {message}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
        {section === "businessHours" && !badDay ? fieldMessage("businessHours") : null}
      </section>

      <section className="grid gap-5 rounded-lg border border-border bg-surface p-5 sm:grid-cols-2">
        <div>
          <h2 className="text-[15px] font-semibold">{p.holidays}</h2>
          <p className="mt-0.5 text-[13px] text-text-muted">{p.holidaysHint}</p>
          <div className="mt-3 flex items-center gap-2">
            <input type="date" dir="ltr" className={cn(inputClass, "h-9 w-auto")} value={holiday} onChange={(event) => setHoliday(event.target.value)} />
            <button
              type="button"
              className={btnSecondary}
              disabled={!holiday}
              onClick={() => {
                set({ holidays: withHoliday(form.holidays, holiday) });
                setHoliday("");
              }}
            >
              {p.addHoliday}
            </button>
          </div>
          {form.holidays.length ? (
            <ul className="mt-3 flex flex-wrap gap-1.5">
              {form.holidays.map((date) => (
                <li key={date} className="inline-flex items-center gap-1 rounded-full border border-border bg-bg py-1 pe-1 ps-3 font-mono text-[12.5px]" dir="ltr">
                  {date}
                  <button
                    type="button"
                    className="grid h-5 w-5 place-items-center rounded-full text-text-muted hover:bg-surface-sunken hover:text-text"
                    aria-label={`${p.remove} ${date}`}
                    onClick={() => set({ holidays: form.holidays.filter((item) => item !== date) })}
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={2} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-[13px] text-text-muted">{p.noHolidays}</p>
          )}
          {fieldMessage("closedDates")}
        </div>
        <div className="flex flex-col gap-4">
          <fieldset>
            <legend className={labelClass}>{p.languages}</legend>
            <div className="mt-1.5 flex gap-4">
              {(["en", "ar"] as const).map((lang) => (
                <label key={lang} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={form.languages.includes(lang)}
                    onChange={(event) =>
                      set({
                        languages: event.target.checked
                          ? (["en", "ar"] as const).filter((item) => item === lang || form.languages.includes(item))
                          : form.languages.filter((item) => item !== lang),
                      })
                    }
                  />
                  {lang === "en" ? t.english : t.arabic}
                </label>
              ))}
            </div>
            {fieldMessage("languages")}
          </fieldset>
          <div>
            <p className={labelClass}>{p.timezone}</p>
            <p className="mt-1 text-sm" dir="ltr">
              {settings.data?.timezone || "Asia/Dubai"} <span className="text-text-muted">· GST (UTC+4)</span>
            </p>
            <p className="text-[12px] text-text-muted">{p.timezoneNote}</p>
          </div>
          <div>
            <p className={labelClass}>{p.logo}</p>
            <input type="file" disabled aria-disabled="true" className="mt-1.5 block text-[13px] text-text-subtle" />
            <p className="mt-1 text-[12px] text-text-muted">{p.logoSoon}</p>
          </div>
        </div>
      </section>

      {error && !section ? (
        <p role="alert" className="text-sm text-danger">
          {message}
        </p>
      ) : null}
    </div>
  );
});
