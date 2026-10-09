import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { productMode } from "@sabbaq/core";
import { localeParam } from "@/lib/account";
import { googleEnabled } from "@/lib/google";
import { SignupForm } from "./signup-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: { absolute: "Start your trial — Sabbaq" } };

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!productMode()) notFound();
  const params = await searchParams;
  const raw = Array.isArray(params.locale) ? params.locale[0] : params.locale;
  return <SignupForm requestedLocale={localeParam(raw ?? null)} google={googleEnabled()} />;
}
