import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { productMode } from "@sabbaq/core";
import { localeParam } from "@/lib/account";
import { googleEnabled } from "@/lib/google";
import { copy } from "@/lib/i18n";
import { requestLocale } from "@/lib/request-locale";
import { localBookingUrl, parseSignupStatus, signupBookingUrl, signupFormOpen, type SignupStatus } from "@/lib/signup-status";
import { SignupClosed, SignupForm } from "./signup-form";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: { absolute: copy(await requestLocale()).account.signupTitle } };
}

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!productMode()) notFound();
  const params = await searchParams;
  const raw = Array.isArray(params.locale) ? params.locale[0] : params.locale;
  const requestedLocale = localeParam(raw ?? null);
  const status = await loadSignupStatus();
  if (!signupFormOpen(status)) {
    return <SignupClosed requestedLocale={requestedLocale} bookingUrl={signupBookingUrl(status, localBookingUrl())} />;
  }
  const error = Array.isArray(params.error) ? params.error[0] : params.error;
  return (
    <SignupForm
      requestedLocale={requestedLocale}
      google={googleEnabled()}
      noticeCode={error === "terms_required" ? "terms_required" : null}
    />
  );
}

async function loadSignupStatus(): Promise<SignupStatus | null> {
  try {
    const response = await fetch(`${process.env.API_URL || "http://127.0.0.1:3001"}/v1/public/signup-status`, {
      cache: "no-store",
    });
    if (!response.ok) return null;
    return parseSignupStatus(await response.json());
  } catch {
    return null;
  }
}
