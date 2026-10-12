"use client";

import Link from "next/link";
import { forwardRef, useEffect, useImperativeHandle, useState } from "react";
import { ShieldCheck, Trash2, X } from "lucide-react";
import { BUILT_IN_GUARDS } from "@sabbaq/core";
import type { Copy } from "@/lib/i18n";
import { FAQ_EXAMPLES, MAX_DO_NOT_SAY, MAX_DO_NOT_SAY_LENGTH, errorField, errorRow, fill, withPhrase } from "@/lib/onboarding";
import type { Settings } from "@/lib/types";
import { usePoll } from "@/lib/use-poll";
import { cn } from "@/lib/utils";
import { KnowledgeSources } from "./onboarding-knowledge-sources";
import { KnowledgePlayground } from "./onboarding-playground";
import type { FieldError, StepFormHandle } from "./onboarding-profile";
import { deskJson } from "./onboarding-request";
import { btnSecondary, inputClass, labelClass } from "../ui";

type Tone = NonNullable<Settings["tone"]>;

interface FaqRow {
  key: string;
  label: string;
  answerEn: string;
  answerAr: string;
  keywords: string;
}

interface PersonaForm {
  faqs: FaqRow[];
  tone: Tone | null;
  doNotSay: string[];
  greetingEn: string;
  greetingAr: string;
}

let rowSeq = 0;
function rowKey(): string {
  rowSeq += 1;
  return `faq-${rowSeq}`;
}

function formOf(settings: Settings): PersonaForm {
  return {
    faqs: (settings.faqs ?? []).map((faq) => ({
      key: rowKey(),
      label: faq.label,
      answerEn: faq.answerEn,
      answerAr: faq.answerAr,
      keywords: faq.keywords.join(", "),
    })),
    tone: settings.tone ?? null,
    doNotSay: settings.doNotSay ?? [],
    greetingEn: settings.greetingEn ?? "",
    greetingAr: settings.greetingAr ?? "",
  };
}

type RowProblem = { index: number; kind: "answer" | "question" };

/** Rows the server will keep, plus the first row that is half filled in. */
function faqPayload(rows: readonly FaqRow[]): { faqs: Array<{ label: string; answerEn: string; answerAr: string; keywords: string[] }>; problem: RowProblem | null } {
  const faqs: Array<{ label: string; answerEn: string; answerAr: string; keywords: string[] }> = [];
  for (const [index, row] of rows.entries()) {
    const label = row.label.trim();
    const answerEn = row.answerEn.trim();
    const answerAr = row.answerAr.trim();
    if (!label && !answerEn && !answerAr) continue;
    if (!label) return { faqs, problem: { index, kind: "question" } };
    if (!answerEn && !answerAr) return { faqs, problem: { index, kind: "answer" } };
    const keywords = row.keywords
      .split(/[,،]/)
      .map((word) => word.trim())
      .filter(Boolean);
    faqs.push({ label, answerEn, answerAr, keywords });
  }
  return { faqs, problem: null };
}

const TONE_CHOICES: Array<Tone | null> = [null, "formal", "warm", "brief"];

export const KnowledgeStep = forwardRef<StepFormHandle, { t: Copy; external: FieldError | null }>(function KnowledgeStep({ t, external }, ref) {
  const m = t.onboarding.knowledge;
  const errors = t.onboarding.errors;
  const settings = usePoll<Settings>("/api/desk/settings", 60000);
  const [form, setForm] = useState<PersonaForm | null>(null);
  const [phrase, setPhrase] = useState("");
  const [error, setError] = useState<FieldError | null>(null);
  const [problem, setProblem] = useState<RowProblem | null>(null);

  useEffect(() => {
    if (!form && settings.data) setForm(formOf(settings.data));
  }, [form, settings.data]);

  useEffect(() => {
    if (!external) return;
    setError(external);
    const index = errorRow(external.field);
    if (index !== null) setProblem({ index, kind: "answer" });
  }, [external]);

  useImperativeHandle(
    ref,
    () => ({
      async save() {
        if (!form) return false;
        const { faqs, problem: halfDone } = faqPayload(form.faqs);
        if (halfDone) {
          setProblem(halfDone);
          setError(null);
          return false;
        }
        setProblem(null);
        setError(null);
        const doNotSay = phrase.trim() ? withPhrase(form.doNotSay, phrase) : form.doNotSay;
        const result = await deskJson<Settings>("/api/desk/settings", "PUT", {
          faqs,
          tone: form.tone,
          doNotSay,
          greetingEn: form.greetingEn,
          greetingAr: form.greetingAr,
        });
        if (!result.ok) {
          setError(result.error);
          const index = errorRow(result.error.field);
          if (index !== null) setProblem({ index, kind: "answer" });
          return false;
        }
        setPhrase("");
        setForm(formOf(result.data));
        return true;
      },
    }),
    [form, phrase],
  );

  if (!form) return <div className="h-48 animate-pulse rounded-lg bg-surface-sunken" aria-busy="true" />;

  const setRow = (index: number, patch: Partial<FaqRow>) => {
    setForm({ ...form, faqs: form.faqs.map((row, i) => (i === index ? { ...row, ...patch } : row)) });
    if (problem?.index === index) setProblem(null);
  };

  const addPhrase = () => {
    setForm({ ...form, doNotSay: withPhrase(form.doNotSay, phrase) });
    setPhrase("");
  };

  const field = errorField(error?.field);

  return (
    <div className="flex flex-col gap-5">
      <section id="faqs" className="scroll-mt-4 rounded-lg border border-border bg-surface p-5" aria-labelledby="faq-title">
        <h2 id="faq-title" className="text-[15px] font-semibold">
          {m.faqTitle}
        </h2>
        <p className="mt-0.5 text-[13px] text-text-muted">{m.faqHint}</p>
        {form.faqs.length === 0 ? (
          <div className="mt-4 rounded-md border border-dashed border-border-strong p-4 text-sm">
            <p className="text-text-muted">{m.faqEmpty}</p>
            <button
              type="button"
              className={cn(btnSecondary, "mt-3")}
              onClick={() =>
                setForm({
                  ...form,
                  faqs: FAQ_EXAMPLES.map((example) => ({
                    key: rowKey(),
                    label: example.label,
                    answerEn: example.answerEn,
                    answerAr: example.answerAr,
                    keywords: example.keywords.join(", "),
                  })),
                })
              }
            >
              {m.faqExamples}
            </button>
          </div>
        ) : (
          <ol className="mt-4 flex flex-col gap-3">
            {form.faqs.map((row, index) => {
              const bad = problem?.index === index;
              return (
                <li key={row.key} className={cn("rounded-md border bg-bg p-3", bad ? "border-danger" : "border-border")}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className={cn(labelClass, "sm:col-span-2")}>
                      {m.question}
                      <input
                        className={cn(inputClass, "mt-1.5")}
                        maxLength={120}
                        value={row.label}
                        aria-invalid={bad && problem?.kind === "question"}
                        onChange={(event) => setRow(index, { label: event.target.value })}
                      />
                    </label>
                    <label className={labelClass}>
                      {m.answerEn}
                      <textarea
                        className={cn(inputClass, "mt-1.5 min-h-20 py-2")}
                        dir="ltr"
                        maxLength={1000}
                        value={row.answerEn}
                        aria-invalid={bad && problem?.kind === "answer"}
                        onChange={(event) => setRow(index, { answerEn: event.target.value })}
                      />
                    </label>
                    <label className={labelClass}>
                      {m.answerAr}
                      <textarea
                        className={cn(inputClass, "mt-1.5 min-h-20 py-2")}
                        dir="rtl"
                        lang="ar"
                        maxLength={1000}
                        value={row.answerAr}
                        aria-invalid={bad && problem?.kind === "answer"}
                        onChange={(event) => setRow(index, { answerAr: event.target.value })}
                      />
                    </label>
                    <label className={cn(labelClass, "sm:col-span-2")}>
                      {m.keywords}
                      <input className={cn(inputClass, "mt-1.5")} maxLength={300} value={row.keywords} onChange={(event) => setRow(index, { keywords: event.target.value })} />
                      <span className="mt-1 block text-[12px] font-normal text-text-muted">{m.keywordsHint}</span>
                    </label>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-3">
                    {bad ? (
                      <p role="alert" className="text-[13px] text-danger">
                        {problem?.kind === "question" ? m.questionNeeded : m.answerNeeded}
                      </p>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-text-muted hover:bg-surface-sunken hover:text-danger"
                      onClick={() => {
                        setForm({ ...form, faqs: form.faqs.filter((_, i) => i !== index) });
                        setProblem(null);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {m.removeFaq}
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {form.faqs.length > 0 ? (
          <button
            type="button"
            className={cn(btnSecondary, "mt-3")}
            onClick={() => setForm({ ...form, faqs: [...form.faqs, { key: rowKey(), label: "", answerEn: "", answerAr: "", keywords: "" }] })}
          >
            {m.addFaq}
          </button>
        ) : null}
      </section>

      <KnowledgeSources t={t} />

      <KnowledgePlayground t={t} />

      <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="tone-title">
        <h2 id="tone-title" className="text-[15px] font-semibold">
          {m.toneTitle}
        </h2>
        <p className="mt-0.5 text-[13px] text-text-muted">{m.toneHint}</p>
        <div role="radiogroup" aria-labelledby="tone-title" className="mt-3 grid gap-2 sm:grid-cols-4">
          {TONE_CHOICES.map((tone) => {
            const key = tone ?? "default";
            const chosen = form.tone === tone;
            return (
              <label
                key={key}
                className={cn(
                  "flex cursor-pointer flex-col gap-0.5 rounded-md border p-3 text-sm",
                  chosen ? "border-text bg-surface-sunken" : "border-border hover:border-border-strong",
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  <input type="radio" name="tone" className="h-4 w-4" checked={chosen} onChange={() => setForm({ ...form, tone })} />
                  {m.tones[key]}
                </span>
                <span className="text-[12.5px] text-text-muted">{m.toneNotes[key]}</span>
              </label>
            );
          })}
        </div>

        <div className="mt-5">
          <h3 className="text-sm font-semibold">{m.doNotSayTitle}</h3>
          <p className="mt-0.5 text-[13px] text-text-muted">{m.doNotSayHint}</p>
          {form.doNotSay.length ? (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {form.doNotSay.map((item) => (
                <li key={item} className="inline-flex items-center gap-1 rounded-full border border-border bg-bg py-0.5 ps-2.5 pe-1 text-[12.5px]">
                  <bdi>{item}</bdi>
                  <button
                    type="button"
                    className="grid h-5 w-5 place-items-center rounded-full text-text-muted hover:bg-surface-sunken hover:text-danger"
                    aria-label={fill(m.doNotSayRemove, { phrase: item })}
                    onClick={() => setForm({ ...form, doNotSay: form.doNotSay.filter((value) => value !== item) })}
                  >
                    <X className="h-3 w-3" strokeWidth={2} />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              className={cn(inputClass, "min-w-0 max-w-xs flex-1")}
              maxLength={MAX_DO_NOT_SAY_LENGTH}
              placeholder={m.doNotSayPlaceholder}
              value={phrase}
              aria-label={m.doNotSayTitle}
              aria-invalid={field === "doNotSay"}
              disabled={form.doNotSay.length >= MAX_DO_NOT_SAY}
              onChange={(event) => setPhrase(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                addPhrase();
              }}
            />
            <button type="button" className={btnSecondary} disabled={!phrase.trim() || form.doNotSay.length >= MAX_DO_NOT_SAY} onClick={addPhrase}>
              {m.doNotSayAdd}
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <h3 className="text-sm font-semibold sm:col-span-2">
            {m.greetingTitle}
            <span className="ms-2 text-[12.5px] font-normal text-text-muted">{m.greetingHint}</span>
          </h3>
          <label className={labelClass}>
            {m.greetingEn}
            <textarea
              className={cn(inputClass, "mt-1.5 min-h-16 py-2")}
              dir="ltr"
              maxLength={500}
              value={form.greetingEn}
              onChange={(event) => setForm({ ...form, greetingEn: event.target.value })}
            />
          </label>
          <label className={labelClass}>
            {m.greetingAr}
            <textarea
              className={cn(inputClass, "mt-1.5 min-h-16 py-2")}
              dir="rtl"
              lang="ar"
              maxLength={500}
              value={form.greetingAr}
              onChange={(event) => setForm({ ...form, greetingAr: event.target.value })}
            />
          </label>
        </div>
        {error && errorRow(error.field) === null ? (
          <p role="alert" className="mt-3 text-[13px] text-danger">
            {fill(errors[error.code], { limit: error.limit ?? 5 })}
          </p>
        ) : null}
      </section>

      <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="guards-title">
        <h2 id="guards-title" className="flex items-center gap-2 text-[15px] font-semibold">
          <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
          {m.guardsTitle}
        </h2>
        <p className="mt-0.5 text-[13px] text-text-muted">{m.guardsHint}</p>
        <ul className="mt-3 grid gap-1.5 text-sm sm:grid-cols-2">
          {BUILT_IN_GUARDS.map((guard) => (
            <li key={guard} className="rounded-md bg-bg px-3 py-2">
              {m.guards[guard]}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[13px] text-text-muted">
          <Link href="/settings" className="underline underline-offset-2">
            {m.complaints}
          </Link>
        </p>
      </section>
    </div>
  );
});
