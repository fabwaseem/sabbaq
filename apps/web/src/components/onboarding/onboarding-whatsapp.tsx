"use client";

import { useEffect, useState } from "react";
import { Check, CircleAlert, Smartphone, MessageCircle } from "lucide-react";
import { DEFAULT_TEMPLATES } from "@sabbaq/core";
import type { Copy } from "@/lib/i18n";
import { fill, templateProgress, whatsappReady } from "@/lib/onboarding";
import { useEmbeddedSignup, type EmbeddedSignupConfig, type SignupMode } from "@/lib/use-embedded-signup";
import { usePoll } from "@/lib/use-poll";
import { cn } from "@/lib/utils";
import type { FieldError } from "./onboarding-profile";
import { deskJson } from "./onboarding-request";
import { useProductMode } from "../product-mode";
import { btnSecondary } from "../ui";

export interface WhatsAppConnection {
  connected: boolean;
  displayNumber: string | null;
  verifiedName: string | null;
  tokenStatus: "missing" | "ok" | "expiring" | "expired" | "invalid";
  daysLeft: number | null;
}

type Phase = "idle" | "meta" | "saving";

interface TemplateRow {
  name: string;
  language: string;
  status: string;
  error?: string | null;
}

export function TemplateStatusList({ rows }: { rows: readonly TemplateRow[] }) {
  if (!rows.length) return null;
  return (
    <ul className="mt-3 flex flex-col gap-1 text-sm">
      {rows.map((row) => (
        <li key={`${row.name}/${row.language}`} className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-medium">{row.name}</span>
          <span className="text-text-muted" dir="ltr">{row.language}</span>
          <span>{row.status}</span>
          {row.error ? <span className="text-danger">{row.error}</span> : null}
        </li>
      ))}
    </ul>
  );
}

interface TemplateSubmit {
  templates: TemplateRow[];
  failed: { name: string; language: string; message: string }[];
}

/** Sends one message from the business number to the manager's own mobile. */
export function WhatsAppTestSend({ t, phoneNumberId, className }: { t: Copy; phoneNumberId?: string | null; className?: string }) {
  const w = t.onboarding.whatsapp;
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: true } | { ok: false; error: FieldError } | null>(null);

  async function send() {
    if (busy) return;
    setBusy(true);
    setResult(null);
    const sent = await deskJson<{ sent: boolean }>("/api/desk/whatsapp/test", "POST", phoneNumberId ? { phoneNumberId } : {});
    setBusy(false);
    setResult(sent.ok ? { ok: true } : { ok: false, error: sent.error });
  }

  return (
    <div className={cn("flex flex-col items-start gap-1.5", className)}>
      <button type="button" className={btnSecondary} disabled={busy} aria-busy={busy} onClick={() => void send()}>
        {busy ? w.testSending : w.testSend}
      </button>
      {result?.ok ? (
        <p role="status" className="text-[13px] text-text-muted">{w.testSent}</p>
      ) : result ? (
        <p role="alert" className="text-[13px] text-danger">
          {t.onboarding.errors[result.error.code]}
          {result.error.detail ? ` ${fill(w.metaSaid, { detail: result.error.detail })}` : ""}
        </p>
      ) : null}
    </div>
  );
}

/** Pre-checks, the one coexistence question, and Embedded Signup. The wizard's Complete button finishes the step. */
export function WhatsAppStep({ t, allowed, onConnected }: { t: Copy; allowed: boolean; onConnected?: (status: WhatsAppConnection) => void }) {
  const w = t.onboarding.whatsapp;
  const product = useProductMode();
  const config = usePoll<EmbeddedSignupConfig>("/api/desk/whatsapp/signup", 60000);
  const poll = usePoll<WhatsAppConnection>("/api/desk/whatsapp/connection", 15000);
  const { sdkReady, launch } = useEmbeddedSignup(config.data ?? undefined);
  const [local, setLocal] = useState<WhatsAppConnection | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<FieldError | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const connection = local ?? poll.data;
  const templatePoll = usePoll<TemplateRow[]>(connection?.connected ? "/api/desk/whatsapp/templates" : null, 60000);
  const [templates, setTemplates] = useState<TemplateRow[] | null>(null);
  const [failed, setFailed] = useState<TemplateSubmit["failed"]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const templateRows = templates ?? templatePoll.data;
  const progress = templateRows ? templateProgress(templateRows, DEFAULT_TEMPLATES) : null;

  useEffect(() => {
    if (poll.data?.connected) setLocal(null);
  }, [poll.data]);

  useEffect(() => {
    if (templatePoll.data) setTemplates(null);
  }, [templatePoll.data]);
  const ready = whatsappReady(connection);
  const available = config.data?.available === true;
  const canLaunch = allowed && available && sdkReady && phase === "idle";

  async function connect(mode: SignupMode) {
    if (!canLaunch) return;
    setError(null);
    setNote(null);
    setPhase("meta");
    let result;
    try {
      result = await launch(mode);
    } catch (failure) {
      setPhase("idle");
      setError({ code: "generic", field: null, detail: failure instanceof Error ? failure.message.slice(0, 240) : undefined });
      return;
    }
    if (!result) {
      setPhase("idle");
      setNote(w.cancelled);
      return;
    }
    setPhase("saving");
    const saved = await deskJson<WhatsAppConnection>("/api/desk/whatsapp/signup", "POST", result);
    setPhase("idle");
    if (!saved.ok) {
      setError(saved.error);
      return;
    }
    setLocal(saved.data);
    onConnected?.(saved.data);
    await submitTemplates();
  }

  async function submitTemplates() {
    setSubmitting(true);
    setTemplateError(null);
    const result = await deskJson<TemplateSubmit>("/api/desk/whatsapp/templates/submit", "POST");
    setSubmitting(false);
    if (!result.ok) {
      setTemplateError(t.onboarding.errors[result.error.code]);
      return;
    }
    setTemplates(result.data.templates);
    setFailed(result.data.failed);
  }

  if (!connection && !poll.error) {
    return <div className="h-40 animate-pulse rounded-lg border border-border bg-surface" aria-busy />;
  }

  return (
    <div className="flex flex-col gap-4">
      {product ? <p className="text-sm text-text-muted">{w.portalHint}</p> : null}
      {poll.error && !connection ? (
        <p role="alert" className="text-sm text-danger">{w.loadFailed}</p>
      ) : null}

      {connection?.connected ? (
        <section className={cn("flex items-start gap-3 rounded-lg border p-4", ready ? "border-border bg-success-tint" : "border-danger bg-danger-tint")}>
          {ready ? <Check className="mt-0.5 h-5 w-5 shrink-0 text-success" strokeWidth={2} /> : <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-danger" strokeWidth={2} />}
          <div className="min-w-0 text-sm">
            <p className="font-medium">
              {ready ? `${w.connected} · ` : ""}
              <span dir="ltr">{connection.displayNumber ?? ""}</span>
              {connection.verifiedName ? ` · ${connection.verifiedName}` : ""}
            </p>
            {connection.tokenStatus === "expiring" ? (
              <p className="mt-1 text-text-muted">{fill(w.expiring, { days: connection.daysLeft ?? 0 })}</p>
            ) : !ready ? (
              <p className="mt-1">{w.broken}</p>
            ) : null}
            {ready && allowed ? <WhatsAppTestSend t={t} className="mt-3" /> : null}
          </div>
        </section>
      ) : null}

      {ready ? (
        <section className="rounded-lg border border-border bg-surface p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold">{w.templatesTitle}</h2>
              <p className="mt-1 text-[13px] text-text-muted">{w.templatesHint}</p>
            </div>
            {allowed && (!progress || progress.missing > 0 || failed.length > 0) ? (
              <button type="button" className={btnSecondary} disabled={submitting} aria-busy={submitting} onClick={() => void submitTemplates()}>
                {submitting ? w.templatesSubmitting : w.templatesSubmit}
              </button>
            ) : null}
          </div>
          <p className="mt-3 text-sm" aria-live="polite">
            {submitting
              ? w.templatesSubmitting
              : progress && progress.missing < progress.total
                ? fill(w.templatesStatus, { approved: progress.approved, total: progress.total })
                : w.templatesNone}
          </p>
          {templateRows?.length ? <TemplateStatusList rows={templateRows} /> : null}
          {failed.length ? (
            <p role="alert" className="mt-2 text-sm text-danger">
              {fill(w.templatesFailed, { names: failed.map((row) => `${row.name} (${row.language})`).join(", ") })}
            </p>
          ) : null}
          {templateError ? <p role="alert" className="mt-2 text-sm text-danger">{templateError}</p> : null}
        </section>
      ) : null}

      {!ready || connection?.tokenStatus === "expiring" ? (
        <>
          <section className="rounded-lg border border-border bg-surface p-5">
            <h2 className="text-[15px] font-semibold">{w.checksTitle}</h2>
            <ul className="mt-3 flex flex-col gap-2 text-sm">
              {(["admin", "pin", "payment"] as const).map((key) => (
                <li key={key} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" strokeWidth={1.75} />
                  <span>{w.checks[key]}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-[13px] text-text-muted">{w.ownership}</p>
          </section>

          <section className="rounded-lg border border-border bg-surface p-5">
            {config.data && !available ? (
              <p className="text-sm text-text-muted" data-testid="whatsapp-ask-sabbaq">{w.unavailable}</p>
            ) : (
            <>
            <h2 className="text-[15px] font-semibold">{w.question}</h2>
            {!allowed ? (
              <p className="mt-2 text-sm text-text-muted">{w.noAccess}</p>
            ) : available && !sdkReady ? (
              <p className="mt-2 text-sm text-text-muted" aria-live="polite">{w.sdkLoading}</p>
            ) : null}
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {([
                { mode: "coexistence" as const, label: w.coexistence, hint: w.coexistenceHint, Icon: Smartphone },
                { mode: "new" as const, label: w.newNumber, hint: w.newNumberHint, Icon: MessageCircle },
              ]).map(({ mode, label, hint, Icon }) => (
                <button
                  key={mode}
                  type="button"
                  disabled={!canLaunch}
                  onClick={() => void connect(mode)}
                  className={cn(btnSecondary, "h-auto flex-col items-start gap-1 whitespace-normal p-4 text-start")}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                    {connection?.connected ? `${w.reconnect} · ${label}` : label}
                  </span>
                  <span className="text-[12.5px] font-normal text-text-muted">{hint}</span>
                </button>
              ))}
            </div>
            {phase !== "idle" ? (
              <p role="status" className="mt-3 text-sm text-text-muted">{phase === "meta" ? w.opening : w.connecting}</p>
            ) : null}
            {note ? (
              <p role="status" className="mt-3 text-sm text-text-muted">{note}</p>
            ) : null}
            {error ? (
              <div role="alert" className="mt-3 text-sm text-danger">
                <p>
                  {error.code === "plan_limit" && error.field === "numbers"
                    ? fill(w.numberLimit, { limit: error.limit ?? 1 })
                    : t.onboarding.errors[error.code]}
                </p>
                {error.detail ? <p className="mt-1 text-[12.5px]">{fill(w.metaSaid, { detail: error.detail })}</p> : null}
              </div>
            ) : null}
            </>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
