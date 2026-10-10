"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

/** Pastes a system-user token. The token is posted to the API and never written to the page. */
export async function connectWhatsappManual(formData: FormData): Promise<void> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const id = String(formData.get("id") ?? "");
  if (!token || !id) return;
  const body = {
    wabaId: String(formData.get("wabaId") ?? ""),
    phoneNumberId: String(formData.get("phoneNumberId") ?? ""),
    token: String(formData.get("token") ?? ""),
    label: String(formData.get("label") ?? ""),
  };
  try {
    await fetch(`${productApiOrigin()}/v1/admin/whatsapp/workspaces/${encodeURIComponent(id)}/connect`, {
      method: "POST",
      headers: {
        ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined),
        "content-type": "application/json",
        cookie: `${ADMIN_COOKIE}=${token}`,
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    // The page reloads the last saved workspace.
  }
  revalidatePath(`/workspaces/${id}`);
}
