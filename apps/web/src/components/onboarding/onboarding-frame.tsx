"use client";

import { useRouter } from "next/navigation";
import { Lockup } from "../logo";
import { usePrefs } from "../preferences";
import { btnGhost } from "../ui";
import { copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Logo, language, and sign-out. The desk sidebar stays out of setup. */
export function OnboardingFrame({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { locale, setLocale } = usePrefs();
  const t = copy(locale);

  async function signOut() {
    await fetch("/api/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="min-h-dvh bg-bg text-text">
      <header className="flex h-14 items-center justify-between gap-3 border-b border-border bg-surface px-4 sm:px-6">
        <Lockup />
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-md border border-border bg-bg p-0.5 text-[12px] font-medium">
            <button type="button" onClick={() => setLocale("en")} className={cn("rounded px-1.5 py-0.5", locale === "en" && "bg-surface-sunken")} lang="en">
              EN
            </button>
            <button type="button" onClick={() => setLocale("ar")} className={cn("rounded px-1.5 py-0.5", locale === "ar" && "bg-surface-sunken")} lang="ar">
              ع
            </button>
          </div>
          <button type="button" onClick={() => void signOut()} className={cn(btnGhost, "h-9")}>
            {t.signOut}
          </button>
        </div>
      </header>
      {children}
    </div>
  );
}
