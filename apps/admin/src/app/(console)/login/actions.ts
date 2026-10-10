"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

export async function signInAdmin(email: string, password: string): Promise<{ error: string } | undefined> {
  let response: Response;
  try {
    response = await fetch(`${productApiOrigin()}/v1/admin/session`, {
      method: "POST",
      headers: { ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined), "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
      cache: "no-store",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not reach the API";
    return { error: message };
  }
  if (!response.ok) return { error: "Email or password is wrong, or the account is disabled." };
  const header = response.headers.get("set-cookie") ?? "";
  const match = new RegExp(`${ADMIN_COOKIE}=([^;]+)`).exec(header);
  if (!match?.[1]) return { error: "The API did not start a session." };
  const jar = await cookies();
  jar.set(ADMIN_COOKIE, decodeURIComponent(match[1]), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
  redirect("/overview");
}
