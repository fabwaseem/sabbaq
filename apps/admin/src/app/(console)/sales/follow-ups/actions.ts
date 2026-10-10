"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

async function postSales(path: string, body: unknown): Promise<void> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return;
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
    // The list stays on the last successful read.
  }
  revalidatePath("/sales/follow-ups");
}

export async function addTask(form: FormData): Promise<void> {
  const dueOn = String(form.get("dueOn") ?? "");
  if (!dueOn) return;
  await postSales("/v1/admin/sales/tasks", { dueOn, note: String(form.get("note") ?? "") });
}

export async function completeTask(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "").trim();
  if (!id) return;
  await postSales(`/v1/admin/sales/tasks/${id}/done`, {});
}
