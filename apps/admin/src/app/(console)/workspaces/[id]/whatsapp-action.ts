"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

function failureNotice(payload: unknown, status: number, fallback: string): string {
  const message = payload && typeof payload === "object" && typeof (payload as { message?: unknown }).message === "string"
    ? (payload as { message: string }).message
    : `${fallback} (${status})`;
  return message.replace(/\s+/g, " ").slice(0, 240);
}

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
  let notice = "";
  try {
    const response = await fetch(`${productApiOrigin()}/v1/admin/whatsapp/workspaces/${encodeURIComponent(id)}/connect`, {
      method: "POST",
      headers: {
        ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined),
        "content-type": "application/json",
        cookie: `${ADMIN_COOKIE}=${token}`,
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    if (!response.ok) {
      notice = failureNotice(await response.json().catch(() => null), response.status, "Connect failed");
      console.error(`manual connect failed ${response.status}`);
    }
  } catch (error) {
    notice = "Connect failed";
    console.error(error instanceof Error ? error.message : "manual connect failed");
  }
  revalidatePath(`/workspaces/${id}`);
  if (notice) redirect(`/workspaces/${id}?notice=${encodeURIComponent(notice)}`);
}

/** Submits the default templates for a number that was connected by hand. */
export async function submitWhatsappTemplates(formData: FormData): Promise<void> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const id = String(formData.get("id") ?? "");
  if (!token || !id) return;
  let notice = "";
  try {
    const response = await fetch(`${productApiOrigin()}/v1/admin/whatsapp/workspaces/${encodeURIComponent(id)}/templates/submit`, {
      method: "POST",
      headers: {
        ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined),
        "content-type": "application/json",
        cookie: `${ADMIN_COOKIE}=${token}`,
      },
      body: "{}",
      cache: "no-store",
    });
    if (!response.ok) {
      notice = failureNotice(await response.json().catch(() => null), response.status, "Template submit failed");
      console.error(`template submit failed ${response.status}`);
    }
  } catch (error) {
    notice = "Template submit failed";
    console.error(error instanceof Error ? error.message : "template submit failed");
  }
  revalidatePath(`/workspaces/${id}`);
  if (notice) redirect(`/workspaces/${id}?notice=${encodeURIComponent(notice)}`);
}
