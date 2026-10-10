"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

const KEYS = [
  "trial.days",
  "trial.founding_days",
  "sla.minutes",
  "quiet.start",
  "quiet.end",
  "disclosure.en",
  "disclosure.ar",
  "optout.keywords",
  "languages",
  "signup.open",
  "signup.captcha",
  "signup.allowlist",
  "signup.denylist",
];

export async function saveSettings(form: FormData): Promise<void> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return;
  const body: Record<string, string> = {};
  for (const key of KEYS) {
    const value = String(form.get(key) ?? "").trim();
    if (value) body[key] = value;
  }
  if (Object.keys(body).length === 0) return;
  try {
    await fetch(`${productApiOrigin()}/v1/admin/settings`, {
      method: "PUT",
      headers: {
        ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined),
        "content-type": "application/json",
        cookie: `${ADMIN_COOKIE}=${token}`,
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    // The form keeps the last successful values.
  }
  revalidatePath("/settings");
}
