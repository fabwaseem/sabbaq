"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { OnboardingView } from "@sabbaq/core";
import { usePrefs } from "@/components/preferences";
import { btnSecondary } from "@/components/ui";
import { copy } from "@/lib/i18n";
import { stepHref } from "@/lib/onboarding";
import { usePoll } from "@/lib/use-poll";

/** Resumes the wizard on the stored step. */
export default function OnboardingIndexPage() {
  const router = useRouter();
  const { locale } = usePrefs();
  const t = copy(locale);
  const { data, error } = usePoll<OnboardingView>("/api/desk/onboarding", 20000);

  useEffect(() => {
    if (data) router.replace(stepHref(data.currentStep));
  }, [data, router]);

  if (error && !data) {
    return (
      <div role="alert" className="mx-auto max-w-3xl px-4 py-8 text-sm sm:px-6">
        <p>{t.onboarding.loadFailed}</p>
        <button type="button" className={`${btnSecondary} mt-3`} onClick={() => window.location.reload()}>
          {t.onboarding.retry}
        </button>
      </div>
    );
  }
  return <div className="mx-auto mt-8 h-1.5 max-w-3xl animate-pulse rounded-full bg-surface-sunken" aria-busy="true" />;
}
