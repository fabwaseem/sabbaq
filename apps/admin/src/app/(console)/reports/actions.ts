"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

export async function sendWeekly(form: FormData): Promise<void> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const workspaceId = String(form.get("workspaceId") ?? "").trim();
  if (!token || !workspaceId) return;
  try {
    await fetch(`${productApiOrigin()}/v1/admin/reports/weekly/send`, {
      method: "POST",
      headers: {
        ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined),
        "content-type": "application/json",
        cookie: `${ADMIN_COOKIE}=${token}`,
      },
      body: JSON.stringify({ workspaceId, week: String(form.get("week") ?? "").trim() }),
      cache: "no-store",
    });
  } catch {
    // The lists stay as they were.
  }
  revalidatePath("/reports");
}
