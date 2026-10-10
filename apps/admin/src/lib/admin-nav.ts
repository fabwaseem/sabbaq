import { cookies } from "next/headers";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";

export async function loadAdminNav(): Promise<string[] | null> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return null;
  try {
    const response = await fetch(`${productApiOrigin()}/v1/admin/me`, {
      headers: { ...adminRequestHeaders(productAdminKey()), cookie: `${ADMIN_COOKIE}=${token}` },
      cache: "no-store",
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { nav?: unknown };
    if (!Array.isArray(body.nav)) return null;
    return body.nav.filter((item): item is string => typeof item === "string");
  } catch {
    return null;
  }
}
