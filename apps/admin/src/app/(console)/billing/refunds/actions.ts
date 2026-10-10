"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

export async function recordRefund(form: FormData): Promise<void> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return;
  const median = String(form.get("medianMs") ?? "").trim();
  try {
    await fetch(`${productApiOrigin()}/v1/admin/billing/refunds`, {
      method: "POST",
      headers: {
        ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined),
        "content-type": "application/json",
        cookie: `${ADMIN_COOKIE}=${token}`,
      },
      body: JSON.stringify({
        workspaceId: String(form.get("workspaceId") ?? ""),
        month: String(form.get("month") ?? ""),
        adjustmentId: String(form.get("adjustmentId") ?? ""),
        medianMs: median === "" ? null : Number(median),
      }),
      cache: "no-store",
    });
  } catch {
    // The list stays on the last successful read.
  }
  revalidatePath("/billing/refunds");
}
