"use client";

import { Moon, Sun } from "lucide-react";
import { copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { usePrefs } from "./preferences";
import { btnIcon } from "./ui";

/** EN/ع and light/dark, pinned to the corner of the sign-in pages. */
export function PrefsToggle() {
  const { locale, theme, setLocale, toggleTheme } = usePrefs();
  return (
    <div className="absolute end-4 top-4 z-10 flex items-center gap-2">
      <div className="sb-seg bg-surface">
        <button type="button" onClick={() => setLocale("en")} className={cn(locale === "en" && "is-on")} lang="en">
          EN
        </button>
        <button type="button" onClick={() => setLocale("ar")} className={cn(locale === "ar" && "is-on")} lang="ar">
          ع
        </button>
      </div>
      <button type="button" onClick={toggleTheme} className={btnIcon} aria-label={copy(locale).account.themeToggle}>
        {theme === "dark" ? <Sun className="h-4 w-4" strokeWidth={1.6} /> : <Moon className="h-4 w-4" strokeWidth={1.6} />}
      </button>
    </div>
  );
}
