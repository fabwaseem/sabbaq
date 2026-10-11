"use client";

import { Moon, Sun } from "lucide-react";
import { copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { usePrefs } from "../preferences";
import { btnGhost } from "../ui";

/** EN/ع and light/dark, pinned to the corner of the sign-in pages. */
export function PrefsToggle() {
  const { locale, theme, setLocale, toggleTheme } = usePrefs();
  return (
    <div className="absolute inset-e-4 top-4 flex items-center gap-2">
      <div className="flex items-center rounded-md border border-border bg-surface p-0.5 text-[12px] font-medium">
        <button type="button" onClick={() => setLocale("en")} className={cn("rounded px-1.5 py-0.5", locale === "en" && "bg-surface-sunken")} lang="en">
          EN
        </button>
        <button type="button" onClick={() => setLocale("ar")} className={cn("rounded px-1.5 py-0.5", locale === "ar" && "bg-surface-sunken")} lang="ar">
          ع
        </button>
      </div>
      <button type="button" onClick={toggleTheme} className={cn(btnGhost, "h-9 w-9 px-0")} aria-label={copy(locale).account.themeToggle}>
        {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>
    </div>
  );
}
