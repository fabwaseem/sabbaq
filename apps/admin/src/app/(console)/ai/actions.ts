"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

async function postAi(path: string, method: string, body: unknown): Promise<void> {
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
    // The page keeps the last successful read.
  }
  revalidatePath("/ai");
}

export async function setWorkspaceCap(workspaceId: string, cap: string): Promise<void> {
  const trimmed = cap.trim();
  const llmMonthlyCapUsd = trimmed === "" ? null : Number(trimmed);
  await postAi(`/v1/admin/ai/workspaces/${workspaceId}/cap`, "PUT", { llmMonthlyCapUsd });
}

export async function setFallback(enabled: boolean): Promise<void> {
  await postAi("/v1/admin/ai/fallback", "PUT", { enabled });
}

export async function saveFallback(form: FormData): Promise<void> {
  await setFallback(form.get("enabled") === "on");
}

export async function saveWorkspaceCap(form: FormData): Promise<void> {
  await setWorkspaceCap(String(form.get("workspaceId") ?? ""), String(form.get("cap") ?? ""));
}

export async function reprocessSource(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "").trim();
  if (!id) return;
  await postAi(`/v1/admin/ai/ingest/${id}/reprocess`, "POST", {});
  revalidatePath("/ai/ingest");
}
