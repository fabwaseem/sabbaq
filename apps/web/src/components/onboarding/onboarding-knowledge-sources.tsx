"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, StickyNote, Trash2, Upload } from "lucide-react";
import type { Copy } from "@/lib/i18n";
import {
  KNOWLEDGE_CRAWL_PAGES,
  KNOWLEDGE_FILE_MAX_MB,
  KNOWLEDGE_FILE_TYPES,
  fill,
  knowledgeFileProblem,
  knowledgeLimitField,
  sourceFailureKey,
  sourcesBusy,
} from "@/lib/onboarding";
import { cn } from "@/lib/utils";
import type { FieldError } from "./onboarding-profile";
import { deskJson, deskUpload } from "./onboarding-request";
import { btnPrimary, btnSecondary, btnSm, inputClass, labelClass } from "../ui";

type SourceKind = "faq" | "note" | "file" | "url";
type SourceStatus = "queued" | "syncing" | "ready" | "partial" | "error" | "stale";

export interface KnowledgeSourceItem {
  id: string;
  kind: SourceKind;
  status: SourceStatus;
  title: string;
  error: string | null;
  chunks: number;
  text?: string;
  file?: { name: string; pages: number; bytes: number; scanned: boolean };
  paymentPlan?: { lines: string[]; confirmed: boolean } | null;
  site?: { url: string; pages: number | null; warning: "page_cap" | "time_cap" | null };
}

const BUSY_POLL_MS = 3000;
const IDLE_POLL_MS = 30000;

type Failures = Copy["onboarding"]["knowledge"]["sources"]["failures"];

function sourceFailure(error: string | null, failures: Failures): string {
  return failures[sourceFailureKey(error, Object.keys(failures) as (keyof Failures)[])];
}

export function KnowledgeSources({ t }: { t: Copy }) {
  const m = t.onboarding.knowledge.sources;
  const errors = t.onboarding.errors;
  const [sources, setSources] = useState<KnowledgeSourceItem[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);
  const [uploading, setUploading] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState({ title: "", text: "" });
  const [savingNote, setSavingNote] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [website, setWebsite] = useState<string | null>(null);
  const [savingSite, setSavingSite] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    const result = await deskJson<KnowledgeSourceItem[]>("/api/desk/knowledge", "GET");
    if (!mounted.current) return;
    if (result.ok && Array.isArray(result.data)) {
      setSources(result.data);
      setLoadFailed(false);
    } else {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  const busy = sources ? sourcesBusy(sources) : false;
  useEffect(() => {
    const timer = window.setInterval(() => void load(), busy ? BUSY_POLL_MS : IDLE_POLL_MS);
    return () => window.clearInterval(timer);
  }, [busy, load]);

  const upsert = (source: KnowledgeSourceItem) =>
    setSources((current) => {
      const list = current ?? [];
      return list.some((item) => item.id === source.id) ? list.map((item) => (item.id === source.id ? source : item)) : [...list, source];
    });

  const upload = async (file: File) => {
    const problem = knowledgeFileProblem(file);
    if (problem) {
      setError({ code: problem, field: "file", limit: problem === "file_too_large" ? KNOWLEDGE_FILE_MAX_MB : undefined });
      return;
    }
    setError(null);
    setUploading(true);
    const result = await deskUpload<KnowledgeSourceItem>(`/api/desk/knowledge/files?name=${encodeURIComponent(file.name)}`, file);
    if (!mounted.current) return;
    setUploading(false);
    if (fileInput.current) fileInput.current.value = "";
    if (!result.ok) return setError(result.error);
    upsert(result.data);
  };

  const saveNote = async () => {
    setError(null);
    setSavingNote(true);
    const result = await deskJson<KnowledgeSourceItem>("/api/desk/knowledge/notes", "POST", note);
    if (!mounted.current) return;
    setSavingNote(false);
    if (!result.ok) return setError(result.error);
    upsert(result.data);
    setNote({ title: "", text: "" });
    setNoteOpen(false);
  };

  const siteSource = sources?.find((source) => source.kind === "url") ?? null;
  const websiteValue = website ?? siteSource?.site?.url ?? "";

  const saveWebsite = async () => {
    setError(null);
    setSavingSite(true);
    const result = await deskJson<KnowledgeSourceItem>("/api/desk/knowledge/website", "POST", { url: websiteValue });
    if (!mounted.current) return;
    setSavingSite(false);
    if (!result.ok) return setError(result.error);
    upsert(result.data);
    setWebsite(null);
  };

  const remove = async (id: string) => {
    setError(null);
    setPending(id);
    const result = await deskJson<unknown>(`/api/desk/knowledge/${encodeURIComponent(id)}`, "DELETE");
    if (!mounted.current) return;
    setPending(null);
    if (!result.ok) return setError(result.error);
    setSources((current) => (current ?? []).filter((item) => item.id !== id));
  };

  const retry = async (id: string) => {
    setError(null);
    setPending(id);
    const result = await deskJson<KnowledgeSourceItem>(`/api/desk/knowledge/${encodeURIComponent(id)}/retry`, "POST");
    if (!mounted.current) return;
    setPending(null);
    if (!result.ok) return setError(result.error);
    upsert(result.data);
  };

  const confirmPlan = async (id: string) => {
    setError(null);
    setPending(id);
    const result = await deskJson<KnowledgeSourceItem>(`/api/desk/knowledge/${encodeURIComponent(id)}/confirm-plan`, "POST");
    if (!mounted.current) return;
    setPending(null);
    if (!result.ok) return setError(result.error);
    upsert(result.data);
  };

  const limitField = error?.code === "plan_limit" ? knowledgeLimitField(error.field) : null;
  const errorText = error
    ? limitField
      ? fill(m.limits[limitField], { limit: error.limit ?? 0 })
      : fill(errors[error.code], { limit: error.limit ?? 0 })
    : "";
  const shown = (sources ?? []).filter((source) => source.kind !== "faq" || source.chunks > 0 || source.status !== "ready");

  return (
    <section id="sources" className="scroll-mt-4 rounded-lg border border-border bg-surface p-5" aria-labelledby="sources-title">
      <h2 id="sources-title" className="text-[15px] font-semibold">
        {m.title}
      </h2>
      <p className="mt-0.5 text-[13px] text-text-muted">{m.hint}</p>

      <form
        className="mt-4"
        onSubmit={(event) => {
          event.preventDefault();
          void saveWebsite();
        }}
      >
        <label className={labelClass} htmlFor="knowledge-website">
          {m.websiteLabel}
        </label>
        <div className="mt-1.5 flex flex-wrap gap-2">
          <input
            id="knowledge-website"
            type="text"
            inputMode="url"
            autoComplete="url"
            dir="ltr"
            className={cn(inputClass, "min-w-0 flex-1")}
            placeholder={m.websitePlaceholder}
            value={websiteValue}
            maxLength={2048}
            aria-invalid={error?.field === "url" || undefined}
            aria-describedby="knowledge-website-hint"
            onChange={(event) => setWebsite(event.target.value)}
          />
          <button type="submit" className={btnSecondary} disabled={savingSite || !websiteValue.trim()}>
            {savingSite ? m.crawling : siteSource && (website === null || website === siteSource.site?.url) ? m.recrawl : m.crawl}
          </button>
        </div>
        <p id="knowledge-website-hint" className="mt-1.5 text-[12px] text-text-muted">
          {fill(m.websiteHint, { limit: KNOWLEDGE_CRAWL_PAGES })}
        </p>
      </form>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input
          ref={fileInput}
          type="file"
          accept={KNOWLEDGE_FILE_TYPES}
          className="sr-only"
          id="knowledge-file"
          disabled={uploading}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        <button type="button" className={btnSecondary} disabled={uploading} onClick={() => fileInput.current?.click()}>
          <Upload className="size-4" aria-hidden />
          {uploading ? m.uploading : m.upload}
        </button>
        <button type="button" className={btnSecondary} disabled={noteOpen} onClick={() => setNoteOpen(true)}>
          <StickyNote className="size-4" aria-hidden />
          {m.addNote}
        </button>
      </div>
      <p className="mt-1.5 text-[12px] text-text-muted">{fill(m.uploadHint, { mb: KNOWLEDGE_FILE_MAX_MB })}</p>

      {noteOpen ? (
        <form
          className="mt-3 flex flex-col gap-2 rounded-md border border-border p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void saveNote();
          }}
        >
          <label className={labelClass} htmlFor="note-title">
            {m.noteTitle}
          </label>
          <input
            id="note-title"
            className={inputClass}
            value={note.title}
            maxLength={200}
            aria-invalid={error?.field === "title" || undefined}
            onChange={(event) => setNote({ ...note, title: event.target.value })}
          />
          <label className={labelClass} htmlFor="note-text">
            {m.noteText}
          </label>
          <textarea
            id="note-text"
            className={cn(inputClass, "h-28 py-2")}
            value={note.text}
            aria-invalid={error?.field === "text" || undefined}
            onChange={(event) => setNote({ ...note, text: event.target.value })}
          />
          <div className="flex gap-2">
            <button type="submit" className={btnPrimary} disabled={savingNote}>
              {m.saveNote}
            </button>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                setNoteOpen(false);
                setNote({ title: "", text: "" });
                if (error?.field === "title" || error?.field === "text") setError(null);
              }}
            >
              {m.cancel}
            </button>
          </div>
        </form>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3 text-[13px] text-danger">
          {errorText}
        </p>
      ) : null}

      {loadFailed && !sources ? (
        <p className="mt-4 text-[13px] text-text-muted">
          {m.loadFailed}{" "}
          <button type="button" className="underline" onClick={() => void load()}>
            {m.retryLoad}
          </button>
        </p>
      ) : !sources ? (
        <div className="mt-4 h-16 animate-pulse rounded-md bg-surface-sunken" aria-busy="true" />
      ) : shown.length === 0 ? (
        <p className="mt-4 rounded-md border border-dashed border-border-strong p-4 text-[13px] text-text-muted">{m.empty}</p>
      ) : (
        <ul className="mt-4 flex flex-col divide-y divide-border rounded-md border border-border">
          {shown.map((source) => (
            <li key={source.id} className="flex flex-col gap-2 p-3">
              <div className="flex items-start gap-3">
                <FileText className="mt-0.5 size-4 shrink-0 text-text-muted" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{source.title}</p>
                  <p className="text-[12px] text-text-muted">
                    {[
                      m.kinds[source.kind] ?? source.kind,
                      source.file ? fill(m.pages, { count: source.file.pages }) : null,
                      source.file?.scanned ? m.scanned : null,
                      source.site?.pages ? fill(m.sitePages, { count: source.site.pages }) : null,
                      source.status === "ready" || source.status === "partial" ? fill(m.passages, { count: source.chunks }) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {source.status === "partial" && source.error ? <p className="mt-0.5 text-[12px] text-text-muted">{source.error}</p> : null}
                  {source.status === "error" ? (
                    <p className="mt-0.5 text-[12px] text-danger">
                      {sourceFailure(source.error, m.failures)}{" "}
                      <button type="button" className="underline" disabled={pending === source.id} onClick={() => void retry(source.id)}>
                        {pending === source.id ? m.retrying : m.retry}
                      </button>
                    </p>
                  ) : null}
                  {source.status !== "error" && source.site?.warning ? <p className="mt-0.5 text-[12px] text-text-muted">{m.siteWarnings[source.site.warning]}</p> : null}
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[12px] font-medium",
                    source.status === "ready" && "bg-success-tint text-success",
                    source.status === "partial" && "bg-surface-sunken text-text",
                    source.status === "error" && "bg-danger-tint text-danger",
                    (source.status === "queued" || source.status === "syncing" || source.status === "stale") && "bg-surface-sunken text-text-muted",
                  )}
                >
                  {m.status[source.status] ?? source.status}
                </span>
                {source.kind !== "faq" ? (
                  <button
                    type="button"
                    className={cn(btnSecondary, btnSm)}
                    disabled={pending === source.id}
                    aria-label={`${m.remove} ${source.title}`}
                    onClick={() => void remove(source.id)}
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                    {pending === source.id ? m.removing : m.remove}
                  </button>
                ) : null}
              </div>
              {source.paymentPlan && source.paymentPlan.lines.length > 0 ? (
                source.paymentPlan.confirmed ? (
                  <p className="ms-7 text-[12px] text-text-muted">{m.planConfirmed}</p>
                ) : (
                  <div className="ms-7 rounded-md border border-border-strong bg-surface-sunken p-3">
                    <p className="text-sm font-medium">{m.planTitle}</p>
                    <p className="mt-0.5 text-[12px] text-text-muted">{m.planHint}</p>
                    <ul className="mt-2 list-disc ps-5 text-[13px]" dir="auto">
                      {source.paymentPlan.lines.map((line, index) => (
                        <li key={index}>{line}</li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      className={cn(btnPrimary, btnSm, "mt-2")}
                      disabled={pending === source.id}
                      onClick={() => void confirmPlan(source.id)}
                    >
                      {pending === source.id ? m.planConfirming : m.planConfirm}
                    </button>
                  </div>
                )
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
