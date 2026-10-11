"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";
import { workspaceActionRequest, workspaceFailureNotice } from "./action-request";

export async function workspaceAction(formData: FormData): Promise<void> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const id = String(formData.get("id") ?? "").trim();
  if (!token) return;
  const request = workspaceActionRequest(productApiOrigin(), formData);
  if (!request) {
    if (id) redirect(`/workspaces/${id}?notice=${encodeURIComponent("That action did not include its name. Refresh and try again.")}`);
    return;
  }
  let notice = "";
  try {
    const response = await fetch(request.url, {
      method: "POST",
      headers: {
        ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined),
        "content-type": "application/json",
        cookie: `${ADMIN_COOKIE}=${token}`,
      },
      body: JSON.stringify(request.body),
      cache: "no-store",
    });
    if (!response.ok) {
      notice = workspaceFailureNotice(await response.json().catch(() => null), response.status);
    }
  } catch (error) {
    notice = "The API could not complete that";
    console.error(error instanceof Error ? error.message : "workspace action failed");
  }
  revalidatePath(`/workspaces/${id}`);
  if (notice) redirect(`/workspaces/${id}?notice=${encodeURIComponent(notice)}`);
}
