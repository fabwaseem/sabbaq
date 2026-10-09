import { NextResponse, type NextRequest } from "next/server";
import { productMode, resolveSessionSecret } from "@sabbaq/core";
import { isOpenAppPath } from "./lib/open-paths";
import { dashboardSecurityHeaders } from "./lib/security-headers";

function withSecurityHeaders(response: NextResponse): NextResponse {
  for (const header of dashboardSecurityHeaders()) response.headers.set(header.key, header.value);
  return response;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isOpenAppPath(pathname)) {
    return withSecurityHeaders(NextResponse.next());
  }
  const expected = await token();
  const got = request.cookies.get("awwal_session")?.value;
  if ((!productMode() && got === expected) || (await signedSession(got))) return withSecurityHeaders(NextResponse.next());
  if (pathname.startsWith("/api/")) {
    return withSecurityHeaders(NextResponse.json({ error: "Sign in required" }, { status: 401 }));
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  return withSecurityHeaders(NextResponse.redirect(url));
}

async function signedSession(tokenValue: string | undefined): Promise<boolean> {
  if (!tokenValue?.startsWith("v1.")) return false;
  const [, body, sig] = tokenValue.split(".");
  if (!body || !sig) return false;
  const expected = await hmac(body);
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  if (diff !== 0) return false;
  try {
    const json = JSON.parse(atob(body.replace(/-/g, "+").replace(/_/g, "/"))) as { exp?: number };
    return typeof json.exp === "number" && json.exp > Date.now();
  } catch {
    return false;
  }
}

async function hmac(value: string): Promise<string> {
  const secret = resolveSessionSecret(process.env);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return [...new Uint8Array(sig)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function token() {
  const secret = resolveSessionSecret(process.env);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("awwal-ok"));
  return [...new Uint8Array(sig)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|opengraph-image|.*\\.(?:svg|png|jpg|jpeg|ico|webp|webmanifest)$).*)",
  ],
};
