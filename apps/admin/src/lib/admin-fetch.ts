import { cookies } from "next/headers";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

export async function adminGet(path: string): Promise<{ ok: true; body: unknown } | { ok: false; error: string }> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return { ok: false, error: "Sign in required." };
  try {
    const response = await fetch(`${productApiOrigin()}${path}`, {
      headers: { ...adminRequestHeaders(productAdminKey()), cookie: `${ADMIN_COOKIE}=${token}` },
      cache: "no-store",
    });
    if (!response.ok) return { ok: false, error: "The API refused this page." };
    return { ok: true, body: await response.json() };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not reach the API" };
  }
}
