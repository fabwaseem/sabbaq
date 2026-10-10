"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

export async function updateDemo(form: FormData): Promise<void> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const id = String(form.get("id") ?? "").trim();
  if (!token || !id) return;
  const notes = String(form.get("notes") ?? "");
  const body: { status?: string; notes?: string } = {};
  const status = String(form.get("status") ?? "").trim();
  if (status) body.status = status;
  if (notes.trim()) body.notes = notes;
  try {
    await fetch(`${productApiOrigin()}/v1/admin/demo-requests/${id}`, {
      method: "PATCH",
      headers: {
        ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined),
        "content-type": "application/json",
        cookie: `${ADMIN_COOKIE}=${token}`,
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    // The list stays on the last successful read.
  }
  revalidatePath("/sales");
}
