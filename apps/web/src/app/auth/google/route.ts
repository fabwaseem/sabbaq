import { NextResponse } from "next/server";
import { authErrorCode } from "@/lib/account";
import { secureRequest } from "@/lib/enter";
import { GOOGLE_COOKIE_PATH, GOOGLE_STATE_COOKIE, GOOGLE_STATE_MAX_AGE_SEC, GOOGLE_TERMS_COOKIE, SIGNUP_TERMS_VERSION, googleConsentUrl, googleEnabled, googleStateBlob } from "@/lib/google";
import { apiUrl, forwardedFor } from "@/lib/session-cookie";

/** Starts Google sign-in. Turnstile is not required. Keeps the signed state in an httpOnly cookie. */
export async function POST(request: Request) {
  if (!googleEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = (await request.json().catch(() => ({}))) as { turnstileToken?: unknown; termsAccepted?: unknown; invite?: unknown };
  const ip = forwardedFor(request);
  let upstream: Response;
  try {
    upstream = await fetch(apiUrl("/v1/auth/google/start"), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-desk-key": process.env.DESK_INTERNAL_KEY || "dev-internal",
        ...(ip ? { "x-forwarded-for": ip } : {}),
      },
      body: JSON.stringify({
        turnstileToken: typeof body.turnstileToken === "string" ? body.turnstileToken : "",
        ...(typeof body.invite === "string" && body.invite ? { invite: body.invite } : {}),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    return NextResponse.json({ code: "google_failed" }, { status: 502 });
  }
  const payload = (await upstream.json().catch(() => null)) as { url?: unknown; state?: unknown } | null;
  if (!upstream.ok) {
    const headers = new Headers({ "Cache-Control": "no-store" });
    const retryAfter = upstream.headers.get("retry-after");
    if (retryAfter) headers.set("Retry-After", retryAfter);
    const code = authErrorCode(upstream.status, payload);
    return NextResponse.json({ code: code === "generic" ? "google_failed" : code }, { status: upstream.status === 429 ? 429 : 400, headers });
  }
  const url = googleConsentUrl(payload?.url);
  const state = googleStateBlob(payload?.state);
  if (!url || !state) return NextResponse.json({ code: "google_failed" }, { status: 502 });
  const response = NextResponse.json({ url });
  const secure = secureRequest(request.url, request.headers.get("x-forwarded-proto"));
  response.cookies.set(GOOGLE_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: GOOGLE_COOKIE_PATH,
    maxAge: GOOGLE_STATE_MAX_AGE_SEC,
  });
  response.cookies.set(GOOGLE_TERMS_COOKIE, body.termsAccepted === true ? SIGNUP_TERMS_VERSION : "", {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: GOOGLE_COOKIE_PATH,
    maxAge: body.termsAccepted === true ? GOOGLE_STATE_MAX_AGE_SEC : 0,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
