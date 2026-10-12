"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import type { Copy } from "@/lib/i18n";
import {
  LISTING_CSV_MAX_BYTES,
  LISTING_TEMPLATE_CSV,
  csvErrorText,
  errorField,
  fill,
  pluralLine,
  isoDay,
  missingPermits,
  permitState,
  wholeNumber,
  type CsvRowError,
} from "@/lib/onboarding";
import type { Listing, ListingFeed, Settings } from "@/lib/types";
import { usePoll } from "@/lib/use-poll";
import { cn } from "@/lib/utils";
import type { FieldError } from "./onboarding-profile";
import { deskJson } from "./onboarding-request";
import { btnPrimary, btnSecondary, inputClass, labelClass } from "../ui";

type Furnishing = "Furnished" | "Unfurnished" | "Semi-furnished";

interface ListingDraft {
  ref: string;
  title: string;
  community: string;
  building: string;
  purpose: "sale" | "rent";
  bedrooms: string;
  bathrooms: string;
  sizeSqft: string;
  priceAed: string;
  furnishing: Furnishing;
  description: string;
  permitNumber: string;
  permitExpiresOn: string;
  active: boolean;
}

interface ImportPlan {
  valid: boolean;
  errors: CsvRowError[];
  warnings?: Array<{ row: number; field: string; message: string }>;
  missingPermits?: number;
  toCreate: string[];
  toUpdate: string[];
  toDeactivate: string[];
  imported?: number;
}

type Source = { kind: "csv"; text: string; strategy: "upsert" | "replace" } | { kind: "url"; url: string };

const EMPTY_DRAFT: ListingDraft = {
  ref: "",
  title: "",
  community: "",
  building: "",
  purpose: "sale",
  bedrooms: "",
  bathrooms: "",
  sizeSqft: "",
  priceAed: "",
  furnishing: "Unfurnished",
  description: "",
  permitNumber: "",
  permitExpiresOn: "",
  active: true,
};

function draftOf(listing: Listing): ListingDraft {
  const furnishing = (["Furnished", "Unfurnished", "Semi-furnished"] as const).find((item) => item === listing.furnishing) ?? "Unfurnished";
  return {
    ref: listing.ref,
    title: listing.title,
    community: listing.community,
    building: listing.building,
    purpose: listing.purpose === "rent" ? "rent" : "sale",
    bedrooms: String(listing.bedrooms),
    bathrooms: String(listing.bathrooms),
    sizeSqft: String(listing.sizeSqft),
    priceAed: String(listing.priceAed),
    furnishing,
    description: listing.description,
    permitNumber: listing.permitNumber ?? "",
    permitExpiresOn: isoDay(listing.permitExpiresOn),
    active: listing.active !== false,
  };
}

function payloadOf(draft: ListingDraft): Record<string, unknown> {
  const number = (value: string) => wholeNumber(value) ?? value.trim();
  return {
    ref: draft.ref.trim(),
    title: draft.title.trim(),
    community: draft.community,
    building: draft.building.trim(),
    purpose: draft.purpose,
    bedrooms: number(draft.bedrooms),
    bathrooms: number(draft.bathrooms),
    sizeSqft: number(draft.sizeSqft),
    priceAed: number(draft.priceAed),
    furnishing: draft.furnishing,
    description: draft.description.trim(),
    permitNumber: draft.permitNumber.trim(),
    permitExpiresOn: draft.permitExpiresOn,
    active: draft.active,
  };
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function ListingsStep({ t }: { t: Copy }) {
  const m = t.onboarding.listings;
  const errors = t.onboarding.errors;
  const settings = usePoll<Settings>("/api/desk/settings", 60000);
  const [listings, setListings] = useState<Listing[] | null>(null);
  const [draft, setDraft] = useState<ListingDraft>(EMPTY_DRAFT);
  const [editing, setEditing] = useState<Listing | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [formError, setFormError] = useState<FieldError | null>(null);
  const [formNote, setFormNote] = useState("");
  const [source, setSource] = useState<{ source: Source; plan: ImportPlan } | null>(null);
  const [importNote, setImportNote] = useState("");
  const [replace, setReplace] = useState(false);
  const [sheetUrl, setSheetUrl] = useState("");
  const [feed, setFeed] = useState<ListingFeed | null>(null);
  const [feedUrl, setFeedUrl] = useState("");
  const [feedError, setFeedError] = useState<FieldError | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const areaNames = settings.data?.areas?.map((area) => area.name) ?? [];
  const today = todayIso();

  const load = useCallback(async () => {
    const result = await deskJson<Listing[]>("/api/desk/listings", "GET");
    if (result.ok) setListings(Array.isArray(result.data) ? result.data : []);
  }, []);

  const loadFeed = useCallback(async () => {
    const result = await deskJson<ListingFeed>("/api/desk/listings/feed", "GET");
    if (!result.ok) return;
    setFeed(result.data);
    setFeedUrl(result.data.url ?? "");
  }, []);

  useEffect(() => {
    void load();
    void loadFeed();
  }, [load, loadFeed]);

  useEffect(() => {
    if (!draft.community && areaNames.length) setDraft((current) => (current.community ? current : { ...current, community: areaNames[0] ?? "" }));
  }, [areaNames, draft.community]);

  const describe = (error: FieldError) => {
    const field = errorField(error.field);
    if (error.code === "invalid_listing" && field && field in m.invalid) return m.invalid[field as keyof typeof m.invalid];
    return fill(errors[error.code], { limit: error.limit ?? 5 });
  };

  function startEdit(listing: Listing) {
    setEditing(listing);
    setDraft(draftOf(listing));
    setFormError(null);
    setFormNote("");
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function resetForm() {
    setEditing(null);
    setDraft({ ...EMPTY_DRAFT, community: areaNames[0] ?? "" });
    setFormError(null);
  }

  async function saveListing(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy("form");
    setFormError(null);
    setFormNote("");
    const result = editing
      ? await deskJson<Listing>(`/api/desk/listings/${encodeURIComponent(editing.id)}`, "PATCH", payloadOf(draft))
      : await deskJson<Listing>("/api/desk/listings", "POST", payloadOf(draft));
    setBusy(null);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    resetForm();
    setFormNote(m.saved);
    await load();
  }

  async function check(next: Source) {
    setSource(null);
    setImportNote("");
    const result =
      next.kind === "csv"
        ? await deskJson<ImportPlan>(`/api/desk/listings/import?mode=dry-run&strategy=${next.strategy}`, "POST", { csv: next.text })
        : await deskJson<ImportPlan>("/api/desk/listings/import-url?mode=dry-run&strategy=upsert", "POST", { url: next.url });
    if (!result.ok) {
      setImportNote(describe(result.error));
      return;
    }
    setSource({ source: next, plan: result.data });
  }

  async function checkFile(file: File | null) {
    setSource(null);
    setImportNote("");
    if (!file) return;
    if (file.size > LISTING_CSV_MAX_BYTES) {
      setImportNote(fill(errors.file_too_large, { limit: 5 }));
      return;
    }
    setBusy("check");
    await check({ kind: "csv", text: await file.text(), strategy: replace ? "replace" : "upsert" });
    setBusy(null);
  }

  async function checkSheet(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !sheetUrl.trim()) return;
    setBusy("check");
    await check({ kind: "url", url: sheetUrl.trim() });
    setBusy(null);
  }

  async function apply() {
    if (!source || busy) return;
    setBusy("apply");
    const next = source.source;
    const result =
      next.kind === "csv"
        ? await deskJson<ImportPlan>(`/api/desk/listings/import?mode=apply&strategy=${next.strategy}`, "POST", { csv: next.text })
        : await deskJson<ImportPlan>("/api/desk/listings/import-url?mode=apply&strategy=upsert", "POST", { url: next.url });
    setBusy(null);
    if (!result.ok) {
      setImportNote(describe(result.error));
      return;
    }
    setSource(null);
    setImportNote(fill(m.csvDone, { count: result.data.imported ?? 0 }));
    await load();
  }

  async function saveFeed(url: string) {
    if (busy) return;
    setBusy("feed");
    setFeedError(null);
    const result = await deskJson<ListingFeed>("/api/desk/listings/feed", "PUT", { url });
    setBusy(null);
    if (!result.ok) {
      setFeedError(result.error);
      return;
    }
    setFeed(result.data);
    setFeedUrl(result.data.url ?? "");
  }

  async function syncFeed() {
    if (busy) return;
    setBusy("sync");
    setFeedError(null);
    const result = await deskJson<ListingFeed>("/api/desk/listings/feed/sync", "POST");
    setBusy(null);
    if (!result.ok) {
      setFeedError(result.error);
      return;
    }
    setFeed(result.data);
    if (result.data.status === "ok") await load();
  }

  const templateHref = `data:text/csv;charset=utf-8,${encodeURIComponent(LISTING_TEMPLATE_CSV)}`;
  const field = errorField(formError?.field);
  const unpermitted = listings ? missingPermits(listings, today) : 0;
  const feedProblem = feed?.status === "error" && feed.error ? feedMessage(feed.error) : null;

  function feedMessage(code: string): string {
    if (code in m.feedErrors) return m.feedErrors[code as keyof typeof m.feedErrors];
    if (code in errors) return fill(errors[code as keyof typeof errors], { limit: 1 });
    return m.feedFailed;
  }

  const input = (name: keyof ListingDraft, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input
      {...props}
      className={cn(inputClass, "mt-1.5", props.className)}
      value={String(draft[name])}
      aria-invalid={field === name}
      onChange={(event) => setDraft({ ...draft, [name]: event.target.value })}
    />
  );

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="listings-title">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="listings-title" className="text-[15px] font-semibold">
            {m.title}
          </h2>
          {listings?.length ? <span className="text-[13px] text-text-muted">{fill(m.count, { count: listings.length })}</span> : null}
        </div>
        {listings === null ? (
          <div className="mt-4 h-16 animate-pulse rounded-md bg-surface-sunken" aria-busy="true" />
        ) : listings.length === 0 ? (
          <p className="mt-3 rounded-md border border-dashed border-border-strong p-4 text-sm text-text-muted">{m.empty}</p>
        ) : (
          <>
            {unpermitted > 0 ? (
              <p role="status" className="mt-3 rounded-md bg-surface-sunken px-3 py-2 text-[13px]">
                {pluralLine(unpermitted, m.permitsMissingOne, m.permitsMissing)}
              </p>
            ) : null}
            <ul className="mt-3 flex max-h-80 flex-col divide-y divide-border overflow-auto rounded-md border border-border">
              {listings.map((listing) => {
                const permit = permitState(listing, today);
                return (
                  <li key={listing.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <bdi dir="ltr" className="font-mono text-[12.5px] text-text-muted">
                          {listing.ref}
                        </bdi>
                        <span className="font-medium">{listing.title || listing.community}</span>
                        {permit !== "ok" ? (
                          <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[11px] font-medium text-danger">
                            {permit === "expired" ? m.permitExpired : m.permitNone}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-x-3 text-[12.5px] text-text-muted">
                        <span>{listing.community}</span>
                        <span>{listing.purpose === "rent" ? m.rent : m.sale}</span>
                        <bdi dir="ltr">AED {listing.priceAed.toLocaleString("en-US")}</bdi>
                      </div>
                    </div>
                    <button
                      type="button"
                      className={cn(btnSecondary, "h-8 gap-1.5 px-2.5 text-[12.5px]")}
                      disabled={busy !== null}
                      onClick={() => startEdit(listing)}
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {m.edit}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        <form ref={formRef} onSubmit={(event) => void saveListing(event)} className="mt-4 grid gap-3 rounded-md bg-bg p-4 sm:grid-cols-2" noValidate>
          <h3 className="text-sm font-semibold sm:col-span-2">{editing ? fill(m.editTitle, { ref: editing.ref }) : m.addTitle}</h3>
          <label className={labelClass}>
            {m.ref}
            {input("ref", { dir: "ltr", maxLength: 40, required: true, className: "font-mono", placeholder: "JVC-S-2-01" })}
            <span className="mt-1 block text-[12px] font-normal text-text-muted">{m.refHint}</span>
          </label>
          <label className={labelClass}>
            {m.name}
            {input("title", { maxLength: 160 })}
          </label>
          <label className={labelClass}>
            {m.community}
            <select
              className={cn(inputClass, "mt-1.5")}
              value={draft.community}
              aria-invalid={field === "community"}
              onChange={(event) => setDraft({ ...draft, community: event.target.value })}
            >
              {draft.community && !areaNames.includes(draft.community) ? <option value={draft.community}>{draft.community}</option> : null}
              {areaNames.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            {m.building}
            {input("building", { maxLength: 160 })}
          </label>
          <fieldset>
            <legend className={labelClass}>{m.purpose}</legend>
            <div className="mt-1.5 flex gap-4">
              {(["sale", "rent"] as const).map((purpose) => (
                <label key={purpose} className="flex items-center gap-2 text-sm">
                  <input type="radio" name="purpose" className="h-4 w-4" checked={draft.purpose === purpose} onChange={() => setDraft({ ...draft, purpose })} />
                  {purpose === "sale" ? m.sale : m.rent}
                </label>
              ))}
            </div>
          </fieldset>
          <label className={labelClass}>
            {m.furnishing}
            <select
              className={cn(inputClass, "mt-1.5")}
              value={draft.furnishing}
              aria-invalid={field === "furnishing"}
              onChange={(event) => setDraft({ ...draft, furnishing: event.target.value as Furnishing })}
            >
              <option value="Furnished">{m.furnished}</option>
              <option value="Unfurnished">{m.unfurnished}</option>
              <option value="Semi-furnished">{m.semiFurnished}</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              {m.bedrooms}
              {input("bedrooms", { dir: "ltr", inputMode: "numeric", maxLength: 3 })}
              <span className="mt-1 block text-[12px] font-normal text-text-muted">{m.bedroomsHint}</span>
            </label>
            <label className={labelClass}>
              {m.bathrooms}
              {input("bathrooms", { dir: "ltr", inputMode: "numeric", maxLength: 3 })}
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              {m.size}
              {input("sizeSqft", { dir: "ltr", inputMode: "numeric", maxLength: 9 })}
            </label>
            <label className={labelClass}>
              {m.price}
              {input("priceAed", { dir: "ltr", inputMode: "numeric", maxLength: 14 })}
              <span className="mt-1 block text-[12px] font-normal text-text-muted">{m.priceHint}</span>
            </label>
          </div>
          <label className={cn(labelClass, "sm:col-span-2")}>
            {m.description}
            <textarea
              className={cn(inputClass, "mt-1.5 min-h-20 py-2")}
              maxLength={2000}
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            />
          </label>
          <label className={labelClass}>
            {m.permitNumber}
            {input("permitNumber", { dir: "ltr", maxLength: 40, className: "font-mono" })}
          </label>
          <label className={labelClass}>
            {m.permitExpiresOn}
            {input("permitExpiresOn", { type: "date", dir: "ltr" })}
          </label>
          {editing ? (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" className="h-4 w-4" checked={draft.active} onChange={(event) => setDraft({ ...draft, active: event.target.checked })} />
              {m.active}
            </label>
          ) : null}
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <button type="submit" className={btnPrimary} disabled={busy !== null || !draft.ref.trim() || !draft.community}>
              {busy === "form" ? m.saving : editing ? m.save : m.add}
            </button>
            {editing ? (
              <button type="button" className={btnSecondary} onClick={resetForm}>
                {m.cancel}
              </button>
            ) : null}
            {formError ? (
              <p role="alert" className="text-[13px] text-danger">
                {describe(formError)}
              </p>
            ) : formNote ? (
              <p role="status" className="text-[13px] text-success">
                {formNote}
              </p>
            ) : null}
          </div>
        </form>
      </section>

      <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="listing-csv-title">
        <h2 id="listing-csv-title" className="text-[15px] font-semibold">
          {m.csvTitle}
        </h2>
        <p className="mt-0.5 text-[13px] text-text-muted">{m.csvHint}</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className={cn(btnSecondary, "cursor-pointer", busy !== null && "pointer-events-none opacity-60")}>
            {busy === "check" ? m.checking : m.csvPick}
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(event) => {
                void checkFile(event.target.files?.[0] ?? null);
                event.target.value = "";
              }}
            />
          </label>
          <a href={templateHref} download="sabbaq-listings.csv" className="text-[13px] underline underline-offset-2">
            {m.csvTemplate}
          </a>
        </div>
        <label className="mt-3 flex items-center gap-2 text-[13px]">
          <input type="checkbox" className="h-4 w-4" checked={replace} onChange={(event) => setReplace(event.target.checked)} />
          {m.csvReplace}
        </label>

        <form onSubmit={(event) => void checkSheet(event)} className="mt-5 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">{m.sheetTitle}</h3>
          <p className="mt-0.5 text-[13px] text-text-muted">{m.sheetHint}</p>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className={cn(labelClass, "min-w-0 flex-1")}>
              {m.sheetUrl}
              <input
                className={cn(inputClass, "mt-1.5")}
                dir="ltr"
                type="url"
                inputMode="url"
                maxLength={2000}
                placeholder="https://docs.google.com/spreadsheets/d/e/…/pub?output=csv"
                value={sheetUrl}
                onChange={(event) => setSheetUrl(event.target.value)}
              />
            </label>
            <button type="submit" className={btnSecondary} disabled={busy !== null || !sheetUrl.trim()}>
              {busy === "check" ? m.checking : m.check}
            </button>
          </div>
        </form>

        {source ? <PlanView t={t} plan={source.plan} busy={busy !== null} onApply={() => void apply()} /> : null}
        {importNote ? (
          <p role="status" className="mt-2 text-[13px]">
            {importNote}
          </p>
        ) : null}
      </section>

      <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="feed-title">
        <h2 id="feed-title" className="text-[15px] font-semibold">
          {m.feedTitle}
        </h2>
        <p className="mt-0.5 text-[13px] text-text-muted">{m.feedHint}</p>
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void saveFeed(feedUrl.trim());
          }}
        >
          <label className={cn(labelClass, "min-w-0 flex-1")}>
            {m.feedUrl}
            <input
              className={cn(inputClass, "mt-1.5")}
              dir="ltr"
              type="url"
              inputMode="url"
              maxLength={2000}
              placeholder="https://"
              value={feedUrl}
              aria-invalid={feedError !== null}
              onChange={(event) => setFeedUrl(event.target.value)}
            />
          </label>
          <button type="submit" className={btnSecondary} disabled={busy !== null || !feedUrl.trim() || feedUrl.trim() === feed?.url}>
            {busy === "feed" ? t.saving : m.feedSave}
          </button>
          {feed?.url ? (
            <>
              <button type="button" className={btnSecondary} disabled={busy !== null} aria-busy={busy === "sync"} onClick={() => void syncFeed()}>
                {busy === "sync" ? m.checking : m.feedSync}
              </button>
              <button type="button" className={cn(btnSecondary, "text-danger")} disabled={busy !== null} onClick={() => void saveFeed("")}>
                {m.feedRemove}
              </button>
            </>
          ) : null}
        </form>
        {feedError ? (
          <p role="alert" className="mt-2 text-[13px] text-danger">
            {describe(feedError)}
          </p>
        ) : feed?.url ? (
          <p role="status" className={cn("mt-2 text-[13px]", feedProblem ? "text-danger" : "text-text-muted")}>
            {feed.status === "ok" && feed.checkedAt
              ? fill(m.feedOk, { time: new Date(feed.checkedAt).toLocaleString() })
              : feed.status === "error"
                ? (feedProblem ?? m.feedFailed)
                : m.feedPending}
          </p>
        ) : null}
      </section>
    </div>
  );
}

function PlanView({ t, plan, busy, onApply }: { t: Copy; plan: ImportPlan; busy: boolean; onApply: () => void }) {
  const m = t.onboarding.listings;
  return (
    <div className="mt-4 rounded-md border border-border bg-bg p-3 text-sm">
      <p className="font-medium">{fill(m.csvPlan, { create: plan.toCreate.length, update: plan.toUpdate.length, deactivate: plan.toDeactivate.length })}</p>
      {plan.errors.length ? (
        <ul className="mt-2 flex max-h-48 flex-col gap-1 overflow-auto text-[13px] text-danger">
          {plan.errors.map((row, index) => (
            <li key={`${row.row}-${row.field}-${index}`}>{fill(m.csvRow, { row: row.row, field: row.field, message: csvErrorText(t.onboarding.csvErrors, row) })}</li>
          ))}
        </ul>
      ) : null}
      {plan.valid && plan.missingPermits ? <p className="mt-2 text-[13px]">{fill(m.csvPermits, { count: plan.missingPermits })}</p> : null}
      <button type="button" className={cn(btnPrimary, "mt-3")} disabled={!plan.valid || busy} onClick={onApply}>
        {m.csvApply}
      </button>
    </div>
  );
}
