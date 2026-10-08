"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { updateDemoRequest } from "@/lib/api";
import type { DemoItem } from "@/lib/types";

export async function saveDemoRequest(
  id: string,
  status: string,
  notes: string,
): Promise<{ ok: true; item: DemoItem } | { ok: false; error: string }> {
  const email = (await headers()).get("x-sabbaq-email")?.trim() ?? "";
  if (!email) return { ok: false, error: "Sign-in required" };
  try {
    const item = await updateDemoRequest(id, { status, notes }, email);
    revalidatePath("/");
    return { ok: true, item };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not save this request";
    return { ok: false, error: message };
  }
}
