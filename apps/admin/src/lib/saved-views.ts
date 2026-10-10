"use server";

import { cookies, headers } from "next/headers";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

export async function saveAdminView(formData: FormData): Promise<void> {
  const name = String(formData.get("name") ?? "").trim();
  const resource = String(formData.get("resource") ?? "").trim();
  const rawQuery = String(formData.get("query") ?? "");
  if (!name || !resource) return;
  let query: unknown;
  try {
    query = JSON.parse(rawQuery);
  } catch {
    return;
  }
  const jar = await cookies();
  const token = jar.get(ADMIN_COOKIE)?.value;
  if (!token) return;
  try {
    await fetch(`${productApiOrigin()}/v1/admin/saved-views`, {
      method: "POST",
      headers: {
        ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined),
        "content-type": "application/json",
        cookie: `${ADMIN_COOKIE}=${token}`,
      },
      body: JSON.stringify({ name, resource, query }),
      cache: "no-store",
    });
  } catch {
    // The table stays on the current filter if the API is unreachable.
  }
}
