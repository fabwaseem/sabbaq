"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

export async function retryMessage(formData: FormData): Promise<void> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const id = String(formData.get("id") ?? "");
  const conversationId = String(formData.get("conversationId") ?? "");
  if (!token || !id) return;
  try {
    await fetch(`${productApiOrigin()}/v1/admin/support/messages/${encodeURIComponent(id)}/retry`, {
      method: "POST",
      headers: {
        ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined),
        cookie: `${ADMIN_COOKIE}=${token}`,
      },
      cache: "no-store",
    });
  } catch {
    // The thread reloads the last status.
  }
  if (conversationId) revalidatePath(`/support/${conversationId}`);
}
