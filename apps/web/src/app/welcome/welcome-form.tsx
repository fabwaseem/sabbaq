"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AuthPanel } from "@/components/auth/auth-panel";
import { usePrefs } from "@/components/preferences";
import { btnPrimary, inputClass, labelClass } from "@/components/ui";
import { authErrorCode, legalLinks, slugPreview } from "@/lib/account";
import { copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function WelcomeForm() {
  const router = useRouter();
  const { locale } = usePrefs();
  const t = copy(locale);
  const links = legalLinks(locale);
  const [name, setName] = useState("");
  const [brandName, setBrandName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const shownSlug = slugEdited ? slug : slugPreview(name);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!accepted) {
      setError(t.authErrors.terms_required);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/workspaces", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), brandName: brandName.trim(), slug: shownSlug, locale, acceptTerms: true }),
      });
      const payload = await response.json().catch(() => ({}));
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) {
        setError(t.authErrors[authErrorCode(response.status, payload)]);
        return;
      }
      router.replace("/onboarding/profile");
      router.refresh();
    } catch {
      setError(t.authErrors.generic);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await fetch("/api/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/login");
    router.refresh();
  }

  return (
    <AuthPanel title={t.welcomeTitle} lede={t.welcomeLede}>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <label className={cn(labelClass, "mt-4")} htmlFor="name">
          {t.welcomeName}
        </label>
        <input
          id="name"
          required
          maxLength={120}
          autoComplete="organization"
          value={name}
          onChange={(event) => setName(event.target.value)}
          className={cn(inputClass, "mt-2")}
        />
        <label className={cn(labelClass, "mt-4")} htmlFor="brand">
          {t.welcomeBrand}
        </label>
        <input id="brand" maxLength={120} value={brandName} onChange={(event) => setBrandName(event.target.value)} className={cn(inputClass, "mt-2")} />
        <label className={cn(labelClass, "mt-4")} htmlFor="slug">
          {t.welcomeSlug}
        </label>
        <input
          id="slug"
          dir="ltr"
          required
          maxLength={48}
          pattern="[a-z0-9-]{2,48}"
          value={shownSlug}
          onChange={(event) => {
            setSlugEdited(true);
            setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
          }}
          onBlur={() => setSlug((value) => slugPreview(value))}
          className={cn(inputClass, "mt-2 font-mono")}
        />
        <label className="mt-5 flex items-start gap-2.5 text-sm">
          <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {t.welcomeTermsBefore}
            <a href={links.terms} target="_blank" rel="noreferrer" className="underline">
              {t.welcomeTerms}
            </a>
            {t.welcomePrivacyBefore}
            <a href={links.privacy} target="_blank" rel="noreferrer" className="underline">
              {t.welcomePrivacy}
            </a>
            {t.welcomeTermsAnd}
            <a href={links.dpa} target="_blank" rel="noreferrer" className="underline">
              {t.welcomeDpa}
            </a>
            {t.welcomeTermsAfter}
          </span>
        </label>
        {error ? (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        ) : null}
        <button type="submit" className={cn(btnPrimary, "mt-5 h-11 w-full")} disabled={busy || !name.trim()}>
          {busy ? t.saving : t.welcomeSubmit}
        </button>
        <p className="mt-4 text-center text-sm">
          <button type="button" onClick={() => void signOut()} className="text-text-muted hover:text-text">
            {t.welcomeSignOut}
          </button>
        </p>
      </form>
    </AuthPanel>
  );
}
