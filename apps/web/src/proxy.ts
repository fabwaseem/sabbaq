import { NextResponse, type NextRequest } from "next/server";
import { productMode, resolveSessionSecret } from "@sabbaq/core";
import { linkedLocale } from "./lib/account";
import { maintenanceRedirect } from "./lib/maintenance";
import { isOpenAppPath, workspaceLessAllows } from "./lib/open-paths";
import { publicUrl } from "./lib/public-url";
import { dashboardSecurityHeaders } from "./lib/security-headers";

function withSecurityHeaders(response: NextResponse): NextResponse {
  for (const header of dashboardSecurityHeaders()) response.headers.set(header.key, header.value);
  return response;
}

let maintenanceCache: { at: number; on: boolean } | null = null;

async function maintenanceOn(): Promise<boolean> {
  if (maintenanceCache && Date.now() - maintenanceCache.at < 30_000) return maintenanceCache.on;
  const base = process.env.API_URL || "http://127.0.0.1:3001";
  try {
    const response = await fetch(`${base}/v1/maintenance`, { signal: AbortSignal.timeout(800), cache: "no-store" });
    if (!response.ok) return false;
    const body = (await response.json()) as { on?: boolean };
    maintenanceCache = { at: Date.now(), on: body.on === true };
    return maintenanceCache.on;
  } catch {
    return false;
  }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/api/health") return withSecurityHeaders(NextResponse.next());
  const host = request.headers.get("host") ?? "";
  if (maintenanceRedirect(pathname, true, host) && (await maintenanceOn())) {
    return withSecurityHeaders(NextResponse.redirect(publicUrl("/maintenance", request)));
  }
  if (isOpenAppPath(pathname)) {
    const locale = linkedLocale(pathname, request.nextUrl.search, request.cookies.get("sb-locale")?.value);
    if (!locale) return withSecurityHeaders(NextResponse.next());
    request.cookies.set("sb-locale", locale);
    const response = NextResponse.next({ request: { headers: request.headers } });
    response.cookies.set("sb-locale", locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
    return withSecurityHeaders(response);
  }
  const expected = await token();
  const got = request.cookies.get("awwal_session")?.value;
  if (!productMode() && got === expected) return withSecurityHeaders(NextResponse.next());
  const claims = await signedSession(got);
  if (claims) {
    if (productMode() && needsWorkspace(claims) && !workspaceLessAllows(pathname)) {
      return withSecurityHeaders(NextResponse.redirect(publicUrl("/welcome", request)));
    }
    return withSecurityHeaders(NextResponse.next());
  }
  if (pathname.startsWith("/api/")) {
    return withSecurityHeaders(NextResponse.json({ error: "Sign in required" }, { status: 401 }));
  }
  return withSecurityHeaders(NextResponse.redirect(publicUrl(`/login${request.nextUrl.search}`, request)));
}

interface EdgeClaims {
  exp?: number;
  superadmin?: boolean;
  workspaceId?: string;
}

function needsWorkspace(claims: EdgeClaims): boolean {
  return claims.superadmin !== true && !(typeof claims.workspaceId === "string" && claims.workspaceId.trim());
}

async function signedSession(tokenValue: string | undefined): Promise<EdgeClaims | null> {
  if (!tokenValue?.startsWith("v1.")) return null;
  const [, body, sig] = tokenValue.split(".");
  if (!body || !sig) return null;
  const expected = await hmac(body);
  if (expected.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  if (diff !== 0) return null;
  try {
    const json = JSON.parse(atob(body.replace(/-/g, "+").replace(/_/g, "/"))) as EdgeClaims;
    return typeof json.exp === "number" && json.exp > Date.now() ? json : null;
  } catch {
    return null;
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
