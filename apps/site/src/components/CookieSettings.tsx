"use client";

import type { Locale } from "@/lib/config";

export function CookieSettings({ locale }: { locale: Locale }) {
  return (
    <button type="button" className="cookie-settings" onClick={() => window.dispatchEvent(new Event("sabbaq:cookie-settings"))}>
      {locale === "ar" ? "إعدادات ملفات تعريف الارتباط" : "Cookie settings"}
    </button>
  );
}
