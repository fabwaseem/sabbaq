"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

async function callSecurity(path: string, method: "POST" | "PUT", body: unknown): Promise<void> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return;
  try {
    await fetch(`${productApiOrigin()}${path}`, {
      method,
      headers: {
        ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined),
        "content-type": "application/json",
        cookie: `${ADMIN_COOKIE}=${token}`,
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    // The lists stay as they were.
  }
  revalidatePath("/security");
}

export async function openRequest(form: FormData): Promise<void> {
  await callSecurity("/v1/admin/security/requests", "POST", {
    workspaceId: String(form.get("workspaceId") ?? ""),
    kind: String(form.get("kind") ?? ""),
  });
}

export async function closeRequest(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "").trim();
  if (!id) return;
  await callSecurity(`/v1/admin/security/requests/${id}/close`, "POST", { status: "done" });
}

export async function saveAllowlist(form: FormData): Promise<void> {
  await callSecurity("/v1/admin/security/allowlist", "PUT", { list: String(form.get("list") ?? "") });
}

export async function runRetention(): Promise<void> {
  await callSecurity("/v1/admin/security/retention/run", "POST", {});
}
