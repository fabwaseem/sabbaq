"use client";

import Link from "next/link";
import { canPerform, type OnboardingView } from "@sabbaq/core";
import { checklistVisible, stepHref } from "@/lib/onboarding";
import { copy } from "@/lib/i18n";
import { usePoll } from "@/lib/use-poll";
import { cn } from "@/lib/utils";
import { usePrefs } from "../preferences";
import { useProductMode } from "../product-mode";
import { btnPrimary } from "../ui";

/** Sits above the inbox until every required setup step is done or skipped. */
export function OnboardingChecklist() {
  const product = useProductMode();
  const { locale } = usePrefs();
  const t = copy(locale);
  const o = t.onboarding;
  const session = usePoll<{ superadmin: boolean; role?: string; workspaceId?: string }>(product ? "/api/desk/session" : null, 30000);
  const canEdit = Boolean(session.data?.workspaceId) && canPerform(session.data ?? {}, "settings");
  const { data: view } = usePoll<OnboardingView>(product && canEdit ? "/api/desk/onboarding" : null, 30000);
  if (!product || !view || !checklistVisible(view, canEdit)) return null;
  const done = view.checklist.filter((item) => item.status !== "open").length;
  const target = view.nextStep ?? view.currentStep;

  return (
    <section aria-labelledby="setup-title" className="shrink-0 border-b border-border bg-surface px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="setup-title" className="text-[15px] font-semibold">
            {view.review ? o.reviewTitle : o.checklistTitle}
            <span className="ms-2 font-mono text-[12px] font-normal tabular-nums text-text-muted">
              {done}/{view.checklist.length}
            </span>
          </h2>
          <p className="mt-0.5 text-[13px] text-text-muted">{view.review ? o.reviewLede : o.checklistLede}</p>
        </div>
        <Link href={stepHref(target)} className={cn(btnPrimary, "shrink-0")}>
          {o.continueSetup}
        </Link>
      </div>
      <ol className="mt-3 flex flex-wrap gap-1.5">
        {view.checklist.map((item) => (
          <li key={item.step}>
            <Link
              href={stepHref(item.step)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] transition-colors hover:bg-surface-sunken",
                item.status === "done" && "border-transparent bg-surface-sunken text-text-muted line-through decoration-text-subtle",
                item.status === "skipped" && "border-dashed border-border text-text-muted",
                item.status === "open" && (item.required ? "border-border-strong font-medium text-text" : "border-border text-text-muted"),
              )}
            >
              {o.steps[item.step]}
              {item.status === "skipped" ? <span className="no-underline">· {o.skipped}</span> : null}
              {item.status === "open" && !item.required ? <span>· {o.optional}</span> : null}
            </Link>
          </li>
        ))}
      </ol>
      {view.checklist.some((item) => item.step === "listings" && item.status === "skipped") ? (
        <p className="mt-2 text-[12.5px] text-text-muted">{o.listings.skippedNote}</p>
      ) : null}
    </section>
  );
}
