"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import type { OnboardingView } from "@sabbaq/core";
import { OnboardingProgress } from "@/components/onboarding/onboarding-progress";
import { usePrefs } from "@/components/preferences";
import { btnPrimary } from "@/components/ui";
import { copy } from "@/lib/i18n";
import { stepHref } from "@/lib/onboarding";
import { usePoll } from "@/lib/use-poll";
import { cn } from "@/lib/utils";

/** The last screen. The desk is one click away once required setup is done. */
export default function OnboardingReadyPage() {
  const router = useRouter();
  const { locale } = usePrefs();
  const t = copy(locale);
  const o = t.onboarding;
  const loaded = usePoll<OnboardingView>("/api/desk/onboarding", 20000);
  const settings = usePoll<{ shadowMode?: boolean }>("/api/desk/settings", 20000);
  const live = settings.data?.shadowMode === false;

  useEffect(() => {
    const view = loaded.data;
    if (view && !view.finished && !view.review) router.replace(stepHref(view.nextStep ?? view.currentStep));
  }, [loaded.data, router]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col items-center px-4 py-10 text-center sm:px-6 sm:py-16">
      {loaded.data ? (
        <div className="mb-10 w-full text-start">
          <OnboardingProgress view={loaded.data} active="golive" t={t} />
        </div>
      ) : null}
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-accent-fg">
        <Check className="h-6 w-6" strokeWidth={2.25} aria-hidden="true" />
      </span>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">{o.readyTitle}</h1>
      <p className="mt-2 max-w-md text-sm leading-6 text-text-muted">{live ? o.golive.liveRunning : o.readyLede}</p>
      <Link href="/" className={cn(btnPrimary, "mt-6")}>
        {o.enterDesk}
      </Link>
    </div>
  );
}
