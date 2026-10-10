"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

export async function replayWebhook(formData: FormData): Promise<void> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const id = String(formData.get("id") ?? "");
  if (!token || !id) return;
  try {
    await fetch(`${productApiOrigin()}/v1/admin/webhooks/${encodeURIComponent(id)}/retry`, {
      method: "POST",
      headers: {
        ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined),
        cookie: `${ADMIN_COOKIE}=${token}`,
      },
      cache: "no-store",
    });
  } catch {
    // The inbox reloads the last status.
  }
  revalidatePath("/whatsapp/webhooks");
}
