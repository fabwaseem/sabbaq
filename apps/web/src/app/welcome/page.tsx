import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { productMode } from "@sabbaq/core";
import { copy } from "@/lib/i18n";
import { requestLocale } from "@/lib/request-locale";
import { WelcomeForm } from "./welcome-form";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: { absolute: copy(await requestLocale()).account.welcomeTitle } };
}

export default function WelcomePage() {
  if (!productMode()) notFound();
  return <WelcomeForm />;
}
