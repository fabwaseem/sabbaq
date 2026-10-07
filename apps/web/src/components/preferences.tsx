"use client";

import { createContext, useContext, useMemo, useState } from "react";

export type Locale = "en" | "ar";
export type Theme = "light" | "dark";

interface Prefs {
  locale: Locale;
  theme: Theme;
  setLocale: (locale: Locale) => void;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const PrefsContext = createContext<Prefs | null>(null);

function writeCookie(name: string, value: string) {
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
}

function apply(locale: Locale, theme: Theme) {
  const root = document.documentElement;
  root.lang = locale === "ar" ? "ar" : "en";
  root.dir = locale === "ar" ? "rtl" : "ltr";
  root.classList.toggle("dark", theme === "dark");
  root.dataset.theme = theme;
}

export function PreferencesProvider({
  initialLocale,
  initialTheme,
  children,
}: {
  initialLocale: Locale;
  initialTheme: Theme;
  children: React.ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const [theme, setThemeState] = useState<Theme>(initialTheme);

  const value = useMemo<Prefs>(
    () => ({
      locale,
      theme,
      setLocale: (next) => {
        setLocaleState(next);
        writeCookie("sb-locale", next);
        apply(next, theme);
      },
      setTheme: (next) => {
        setThemeState(next);
        writeCookie("sb-theme", next);
        apply(locale, next);
      },
      toggleTheme: () => {
        const next = theme === "dark" ? "light" : "dark";
        setThemeState(next);
        writeCookie("sb-theme", next);
        apply(locale, next);
      },
    }),
    [locale, theme],
  );

  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

export function usePrefs(): Prefs {
  const value = useContext(PrefsContext);
  if (!value) throw new Error("PreferencesProvider missing");
  return value;
}
