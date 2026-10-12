"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { canPerform, type OnboardingStep, type OnboardingView } from "@sabbaq/core";
import {
  WIZARD_SKIPPABLE,
  fill,
  neighbourSteps,
  stepEditHref,
  stepHref,
  stepIndex,
  wizardStep,
} from "@/lib/onboarding";
import { copy } from "@/lib/i18n";
import { usePoll } from "@/lib/use-poll";
import { cn } from "@/lib/utils";
import { OnboardingProgress } from "./onboarding-progress";
import { ProfileStep, type FieldError, type StepFormHandle } from "./onboarding-profile";
import { deskJson } from "./onboarding-request";
import { BillingStep } from "./onboarding-billing";
import { GoLiveStep } from "./onboarding-golive";
import { KnowledgeStep } from "./onboarding-knowledge";
import { ListingsStep } from "./onboarding-listings";
import { TeamStep } from "./onboarding-team";
import { WhatsAppStep } from "./onboarding-whatsapp";
import { usePrefs } from "../preferences";
import { btnGhost, btnPrimary, btnSecondary } from "../ui";

const FORM_STEPS: ReadonlySet<OnboardingStep> = new Set(["profile", "team", "knowledge"]);

export function OnboardingWizard({ step }: { step: OnboardingStep }) {
  const router = useRouter();
  const search = useSearchParams();
  const { locale } = usePrefs();
  const t = copy(locale);
  const o = t.onboarding;
  const loaded = usePoll<OnboardingView>("/api/desk/onboarding", 20000);
  const session = usePoll<{ superadmin: boolean; role?: string }>("/api/desk/session", 30000);
  const [local, setLocal] = useState<OnboardingView | null>(null);
  const [busy, setBusy] = useState<"complete" | "skip" | null>(null);
  const [error, setError] = useState<FieldError | null>(null);
  const [confirm, setConfirm] = useState(false);
  const recorded = useRef<OnboardingStep | null>(null);
  const viewed = useRef<OnboardingStep | null>(null);
  const form = useRef<StepFormHandle | null>(null);
  const hasForm = FORM_STEPS.has(step);
  const view = local ?? loaded.data;
  const status = view?.checklist.find((item) => item.step === step)?.status ?? "open";
  const owner = session.data?.superadmin === true || session.data?.role === "owner";
  const { previous, next } = neighbourSteps(step);
  const justDone = wizardStep(search.get("done"));
  const editHref = stepEditHref(step);

  useEffect(() => {
    setError(null);
    setConfirm(false);
  }, [step]);

  useEffect(() => {
    if (viewed.current === step) return;
    viewed.current = step;
    void fetch(`/api/desk/onboarding/${step}/viewed`, { method: "POST", cache: "no-store" }).catch(() => undefined);
  }, [step]);

  // Remember where the owner is, so a refresh or a later visit to /onboarding resumes here.
  useEffect(() => {
    if (!loaded.data || recorded.current === step) return;
    recorded.current = step;
    if (loaded.data.currentStep === step) return;
    void deskJson<OnboardingView>("/api/desk/onboarding", "PUT", { currentStep: step }).then((result) => {
      if (result.ok) setLocal(result.data);
    });
  }, [loaded.data, step]);

  async function act(kind: "complete" | "skip") {
    if (busy) return;
    setBusy(kind);
    setError(null);
    if (kind === "complete" && hasForm) {
      const saved = (await form.current?.save()) ?? false;
      if (saved !== true) {
        if (saved && typeof saved === "object") setError(saved);
        setBusy(null);
        return;
      }
    }
    const result =
      kind === "complete"
        ? await deskJson<OnboardingView>(`/api/desk/onboarding/${step}/complete`, "POST")
        : await deskJson<OnboardingView>(`/api/desk/onboarding/${step}/skip`, "POST", step === "knowledge" ? { confirm } : {});
    if (!result.ok) {
      setError(result.error);
      setBusy(null);
      return;
    }
    const nextView = result.data;
    setLocal(nextView);
    setBusy(null);
    if (nextView.finished) {
      router.push("/onboarding/ready");
      return;
    }
    router.push(`${stepHref(nextView.currentStep)}?done=${step}`);
  }

  if (!view) {
    return (
      <div className="mx-auto w-full max-w-3xl p-5 sm:p-8" aria-busy={!loaded.error}>
        {loaded.error ? (
          <div role="alert" className="rounded-lg border border-border bg-surface p-5 text-sm">
            <p>{o.loadFailed}</p>
            <button type="button" className={cn(btnSecondary, "mt-3")} onClick={() => window.location.reload()}>
              {o.retry}
            </button>
          </div>
        ) : (
          <>
            <div className="h-1.5 w-full animate-pulse rounded-full bg-surface-sunken" />
            <div className="mt-8 h-8 w-56 animate-pulse rounded bg-surface-sunken" />
            <div className="mt-3 h-4 w-80 max-w-full animate-pulse rounded bg-surface-sunken" />
          </>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
        <OnboardingProgress view={view} active={step} t={t} />
        {justDone && justDone !== step ? (
          <p role="status" className="flex items-center gap-2 text-sm text-success">
            <Check className="h-4 w-4" strokeWidth={2} />
            {o.steps[justDone]} · {o.saved}
          </p>
        ) : null}
        <header>
          <p className="sb-label">{o.stepOf.replace("{n}", String(stepIndex(step) + 1))}</p>
          <h1 className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[28px] font-semibold tracking-tight">
            {o.steps[step]}
            {status !== "open" ? (
              <span className={cn("rounded-full px-2 py-0.5 text-[12px] font-medium", status === "done" ? "bg-accent text-accent-fg" : "bg-surface-sunken text-text-muted")}>
                {status === "done" ? o.done : o.skipped}
              </span>
            ) : WIZARD_SKIPPABLE.has(step) ? (
              <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[12px] font-medium text-text-muted">{o.optional}</span>
            ) : null}
          </h1>
          <p className="mt-2 max-w-2xl text-[15px] text-text-muted">{o.ledes[step]}</p>
        </header>

        {step === "profile" ? (
          <ProfileStep ref={form} t={t} external={error?.field ? error : null} />
        ) : step === "team" ? (
          <TeamStep ref={form} t={t} external={error?.field ? error : null} />
        ) : step === "listings" ? (
          <ListingsStep t={t} />
        ) : step === "knowledge" ? (
          <KnowledgeStep ref={form} t={t} external={error?.field ? error : null} />
        ) : step === "whatsapp" ? (
          <WhatsAppStep t={t} allowed={session.data ? canPerform(session.data, "whatsapp") : false} onConnected={() => setError(null)} />
        ) : step === "billing" ? (
          <BillingStep
            t={t}
            allowed={session.data ? canPerform(session.data, "billing") : false}
            pending={status === "open"}
            onStarted={(next) => {
              setLocal(next);
              setError(null);
              router.push(`${stepHref(next.finished ? "golive" : next.currentStep)}?done=billing`);
            }}
          />
        ) : editHref ? (
          <section className="rounded-lg border border-border bg-surface p-5">
            <p className="text-sm text-text-muted">{o.editHint}</p>
            <Link href={editHref} className={cn(btnSecondary, "mt-3 inline-flex")}>
              {o.editHere}
            </Link>
          </section>
        ) : step === "golive" ? (
          <GoLiveStep
            t={t}
            onStarted={(next) => {
              setLocal(next);
              if (next.finished) router.push("/onboarding/ready");
            }}
          />
        ) : (
          <section className="rounded-lg border border-border bg-surface p-5 text-sm text-text-muted">{o.unavailable}</section>
        )}

        {step === "knowledge" && status === "open" && owner ? (
          <label className="flex items-start gap-2.5 text-sm">
            <input type="checkbox" checked={confirm} onChange={(event) => setConfirm(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{o.handoffConfirm}</span>
          </label>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error.code === "generic" && error.message ? error.message : fill(o.errors[error.code], { limit: error.limit ?? 5 })}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-5">
          {previous ? (
            <Link href={stepHref(previous)} className={cn(btnGhost, "gap-1.5")}>
              <ArrowLeft className="h-4 w-4 rtl:rotate-180" strokeWidth={1.75} />
              {o.previous}
            </Link>
          ) : null}
          <div className="flex-1" />
          {WIZARD_SKIPPABLE.has(step) && status === "open" ? (
            owner ? (
              <button type="button" className={btnSecondary} disabled={busy !== null} onClick={() => void act("skip")}>
                {o.skip}
              </button>
            ) : (
              <span className="text-[12.5px] text-text-muted">{o.skipOwner}</span>
            )
          ) : null}
          {hasForm ? (
            <button type="button" className={btnPrimary} disabled={busy !== null} aria-busy={busy === "complete"} onClick={() => void act("complete")}>
              {busy === "complete" ? t.saving : o.saveContinue}
            </button>
          ) : status === "done" && next ? (
            <Link href={stepHref(next)} className={cn(btnPrimary, "gap-1.5")}>
              {o.next}
              <ArrowRight className="h-4 w-4 rtl:rotate-180" strokeWidth={1.75} />
            </Link>
          ) : status !== "done" && step !== "golive" && step !== "billing" ? (
            <button type="button" className={btnPrimary} disabled={busy !== null} aria-busy={busy === "complete"} onClick={() => void act("complete")}>
              {busy === "complete" ? o.completing : o.complete}
            </button>
          ) : null}
        </div>
    </div>
  );
}
