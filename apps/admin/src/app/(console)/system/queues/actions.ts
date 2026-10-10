"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

async function postSystem(path: string, body: unknown): Promise<void> {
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
    // The page keeps the last successful read.
  }
  revalidatePath("/system/queues");
}

export async function retryJob(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "").trim();
  if (!id) return;
  await postSystem(`/v1/admin/system/jobs/${id}/retry`, {});
}

export async function attestBackup(form: FormData): Promise<void> {
  await postSystem("/v1/admin/system/backups", { kind: String(form.get("kind") ?? ""), note: String(form.get("note") ?? "") });
}
