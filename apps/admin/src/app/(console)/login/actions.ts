"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

export async function signInAdmin(email: string, password: string, code?: string): Promise<{ error: string } | undefined> {
  let response: Response;
  try {
    response = await fetch(`${productApiOrigin()}/v1/admin/session`, {
      method: "POST",
      headers: { ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined), "content-type": "application/json" },
      body: JSON.stringify({ email, password, ...(code ? { code } : {}) }),
      cache: "no-store",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not reach the API";
    return { error: message };
  }
  if (response.status === 403) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    if (body?.error === "totp_required") return { error: "totp_required" };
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

async function totpPost(path: string, body: Record<string, string>): Promise<Response> {
  return fetch(`${productApiOrigin()}${path}`, {
    method: "POST",
    headers: { ...adminRequestHeaders(productAdminKey(), (await headers()).get("x-sabbaq-email") ?? undefined), "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
}

export async function setupAdminTotp(email: string, password: string): Promise<{ otpauthUrl: string; secret: string } | { error: string }> {
  try {
    const response = await totpPost("/v1/admin/totp/setup", { email, password });
    const body = (await response.json().catch(() => null)) as { otpauthUrl?: string; secret?: string } | null;
    if (!response.ok || !body?.otpauthUrl || !body.secret) return { error: "Could not start authenticator setup." };
    return { otpauthUrl: body.otpauthUrl, secret: body.secret };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not reach the API" };
  }
}

export async function confirmAdminTotp(email: string, password: string, code: string): Promise<{ recoveryCodes: string[] } | { error: string }> {
  try {
    const response = await totpPost("/v1/admin/totp/confirm", { email, password, code });
    const body = (await response.json().catch(() => null)) as { recoveryCodes?: string[] } | null;
    if (!response.ok || !body?.recoveryCodes) return { error: "That code did not match." };
    return { recoveryCodes: body.recoveryCodes };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not reach the API" };
  }
}
