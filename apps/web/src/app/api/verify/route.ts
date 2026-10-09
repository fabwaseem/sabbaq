import { NextResponse } from "next/server";
import { productMode } from "@sabbaq/core";
import { authErrorCode, landingFor, memberClaims } from "@/lib/account";
import { apiUrl, forwardedFor, setMemberSession } from "@/lib/session-cookie";

export async function POST(request: Request) {
  if (!productMode()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = (await request.json().catch(() => ({}))) as { token?: unknown };
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!token || token.length > 128 || !/^[A-Za-z0-9_-]+$/.test(token)) {
    return NextResponse.json({ code: "invalid_token" }, { status: 400 });
  }
  const ip = forwardedFor(request);
  let upstream: Response;
  try {
    upstream = await fetch(apiUrl("/v1/auth/verify"), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-desk-key": process.env.DESK_INTERNAL_KEY || "dev-internal",
        ...(ip ? { "x-forwarded-for": ip } : {}),
      },
      body: JSON.stringify({ token }),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    return NextResponse.json({ code: "generic" }, { status: 502 });
  }
  const payload = await upstream.json().catch(() => null);
  if (!upstream.ok) {
    const headers = new Headers();
    const retryAfter = upstream.headers.get("retry-after");
    if (retryAfter) headers.set("Retry-After", retryAfter);
    return NextResponse.json({ code: authErrorCode(upstream.status, payload) }, { status: upstream.status === 429 ? 429 : 400, headers });
  }
  const claims = memberClaims(payload);
  if (!claims) return NextResponse.json({ code: "generic" }, { status: 502 });
  return setMemberSession(NextResponse.json({ ok: true, next: landingFor(claims) }), request, claims);
}
