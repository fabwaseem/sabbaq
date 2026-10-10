"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

export async function signOutAdmin(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(ADMIN_COOKIE)?.value;
  try {
    await fetch(`${productApiOrigin()}/v1/admin/session/logout`, {
      method: "POST",
      headers: {
        ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined),
        cookie: token ? `${ADMIN_COOKIE}=${token}` : "",
      },
      cache: "no-store",
    });
  } catch {
    // The browser cookie still has to go.
  }
  jar.delete(ADMIN_COOKIE);
  redirect("/login");
}
