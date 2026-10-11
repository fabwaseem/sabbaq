"use client";

export function CookieSettings({ label }: { label: string }) {
  return (
    <button type="button" className="text-btn" onClick={() => window.dispatchEvent(new Event("sabbaq:cookie-settings"))}>
      {label}
    </button>
  );
}
