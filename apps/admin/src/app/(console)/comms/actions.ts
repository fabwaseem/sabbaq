"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

async function send(path: string, method: string, body: unknown): Promise<void> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return;
  try {
    await fetch(`${productApiOrigin()}${path}`, {
      method,
      headers: {
        ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined),
        "content-type": "application/json",
        cookie: `${ADMIN_COOKIE}=${token}`,
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    // The page keeps the last successful read.
  }
  revalidatePath("/comms");
}

export async function postAnnouncement(form: FormData): Promise<void> {
  await send("/v1/admin/announcements", "POST", {
    body: String(form.get("body") ?? ""),
    locale: String(form.get("locale") ?? "all"),
    startsAt: String(form.get("startsAt") ?? ""),
    endsAt: String(form.get("endsAt") ?? ""),
  });
}

export async function setMaintenance(form: FormData): Promise<void> {
  await send("/v1/admin/maintenance", "PUT", {
    enabled: form.get("enabled") === "on",
    message: String(form.get("message") ?? ""),
  });
}
