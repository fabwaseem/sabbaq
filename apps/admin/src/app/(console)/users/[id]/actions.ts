"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

export async function userAction(formData: FormData): Promise<void> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const id = String(formData.get("id") ?? "");
  const action = String(formData.get("action") ?? "");
  if (!token || !id || !action) return;
  const path = action === "role"
    ? `/v1/admin/memberships/${encodeURIComponent(String(formData.get("membershipId") ?? ""))}/role`
    : `/v1/admin/users/${encodeURIComponent(id)}/${action}`;
  const body = action === "role" ? { role: String(formData.get("role") ?? "") } : {};
  try {
    await fetch(`${productApiOrigin()}${path}`, {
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
    // The detail reloads the last saved user.
  }
  revalidatePath(`/users/${id}`);
}
