import { cookies } from "next/headers";
import type { Locale } from "@/components/preferences";

/** The same rule as the root layout: `sb-locale=ar` is Arabic, anything else English. */
export async function requestLocale(): Promise<Locale> {
  const jar = await cookies();
  return jar.get("sb-locale")?.value === "ar" ? "ar" : "en";
}
