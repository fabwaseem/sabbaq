import { NextResponse, type NextRequest } from "next/server";
import { productMode } from "@sabbaq/core";
import { IMPERSONATION_MAX_AGE_SEC, impersonationClaims, readEnterCode, secureRequest } from "@/lib/enter";
import { signSession } from "@/lib/session";
import { publicUrl } from "@/lib/public-url";

function redirect(request: NextRequest, path: string): NextResponse {
  const response = NextResponse.redirect(publicUrl(path, request), 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

export async function GET(request: NextRequest) {
  if (!productMode()) return redirect(request, "/login");
  const code = readEnterCode(request.nextUrl.searchParams.get("code"));
  if (!code) return redirect(request, "/login?notice=enter-expired");

  const forwarded = request.headers.get("x-forwarded-for");
  let claims = null;
  try {
    const upstream = await fetch(`${process.env.API_URL || "http://127.0.0.1:3001"}/v1/auth/impersonate`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-desk-key": process.env.DESK_INTERNAL_KEY || "dev-internal",
        ...(forwarded ? { "x-forwarded-for": forwarded } : {}),
      },
      body: JSON.stringify({ code }),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (upstream.ok) claims = impersonationClaims(await upstream.json().catch(() => null));
  } catch {
    claims = null;
  }
  if (!claims) return redirect(request, "/login?notice=enter-expired");

  const response = redirect(request, "/");
  response.cookies.set("awwal_session", signSession(claims, IMPERSONATION_MAX_AGE_SEC), {
    httpOnly: true,
    sameSite: "lax",
    secure: secureRequest(request.url, request.headers.get("x-forwarded-proto")),
    path: "/",
    maxAge: IMPERSONATION_MAX_AGE_SEC,
  });
  return response;
}
