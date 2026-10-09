import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { productMode } from "@sabbaq/core";
import { localeParam } from "@/lib/account";
import { googleEnabled } from "@/lib/google";
import { copy } from "@/lib/i18n";
import { requestLocale } from "@/lib/request-locale";
import { SignupForm } from "./signup-form";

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
  return <SignupForm requestedLocale={localeParam(raw ?? null)} google={googleEnabled()} />;
}
