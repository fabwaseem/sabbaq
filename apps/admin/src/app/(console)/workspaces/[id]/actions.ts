"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

export async function workspaceAction(formData: FormData): Promise<void> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const id = String(formData.get("id") ?? "");
  const action = String(formData.get("action") ?? "");
  if (!token || !id || !action) return;
    const body: Record<string, string | number> = {};
    if (action === "founding") body.founding = String(formData.get("founding") ?? "");
    if (action === "trial") body.days = Number(formData.get("days") ?? 0);
    if (action === "plan") {
      body.plan = String(formData.get("plan") ?? "");
      body.paidUntil = String(formData.get("paidUntil") ?? "");
    }
    if (action === "mode") body.mode = String(formData.get("mode") ?? "");
    if (action === "credits") {
      body.amountUsd = Number(formData.get("amountUsd") ?? 0);
      body.reason = String(formData.get("reason") ?? "");
    }
    if (action === "onboarding/reset") body.step = String(formData.get("step") ?? "");
    if (action === "notes") body.body = String(formData.get("body") ?? "");
    if (action === "tags") body.tag = String(formData.get("tag") ?? "");
    if (action === "delete") body.confirmSlug = String(formData.get("confirmSlug") ?? "");
  try {
    await fetch(`${productApiOrigin()}/v1/admin/workspaces/${encodeURIComponent(id)}/${action}`, {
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
