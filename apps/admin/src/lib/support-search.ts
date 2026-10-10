"use server";

import { adminGet } from "@/lib/admin-fetch";

export async function searchConversations(q: string): Promise<Array<{ id: string; leadName: string | null; leadPhone: string }>> {
  if (q.replace(/\D/g, "").length < 8 && !/^c[a-z0-9]{8,}$/i.test(q)) return [];
  const loaded = await adminGet(`/v1/admin/support/conversations?q=${encodeURIComponent(q)}`);
  if (!loaded.ok) return [];
  return ((loaded.body as { conversations?: Array<{ id: string; leadName: string | null; leadPhone: string }> }).conversations) ?? [];
}
