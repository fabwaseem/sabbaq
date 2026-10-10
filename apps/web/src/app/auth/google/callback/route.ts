import { NextResponse, type NextRequest } from "next/server";
import { landingFor, memberClaims } from "@/lib/account";
import { secureRequest } from "@/lib/enter";
import { GOOGLE_COOKIE_PATH, GOOGLE_STATE_COOKIE, GOOGLE_TERMS_COOKIE, SIGNUP_TERMS_VERSION, googleEnabled, googleErrorPath } from "@/lib/google";
import { apiUrl, forwardedFor, setMemberSession } from "@/lib/session-cookie";
import { publicUrl } from "@/lib/public-url";

function redirect(request: NextRequest, path: string): NextResponse {
  const response = NextResponse.redirect(publicUrl(path, request), 303);
  const secure = secureRequest(request.url, request.headers.get("x-forwarded-proto"));
  response.cookies.set(GOOGLE_STATE_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: GOOGLE_COOKIE_PATH,
    maxAge: 0,
  });
  response.cookies.set(GOOGLE_TERMS_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: GOOGLE_COOKIE_PATH,
    maxAge: 0,
  });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

/** Google returns here. The state cookie is spent on every outcome so a callback cannot be replayed. */
export async function GET(request: NextRequest) {
  if (!googleEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const params = request.nextUrl.searchParams;
  if (params.get("error") === "access_denied") return redirect(request, "/login");
  const code = params.get("code");
  const state = params.get("state");
  const stateBlob = request.cookies.get(GOOGLE_STATE_COOKIE)?.value;
  const termsAccepted = request.cookies.get(GOOGLE_TERMS_COOKIE)?.value === SIGNUP_TERMS_VERSION;
  if (!stateBlob || !state) return redirect(request, "/login?error=google_state");
  if (!code || params.get("error")) return redirect(request, "/login?error=google_failed");
  const ip = forwardedFor(request);
  let upstream: Response;
  try {
    upstream = await fetch(apiUrl("/v1/auth/google/callback"), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-desk-key": process.env.DESK_INTERNAL_KEY || "dev-internal",
        ...(ip ? { "x-forwarded-for": ip } : {}),
      },
      body: JSON.stringify({ code, state, stateBlob, termsAccepted }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return redirect(request, "/login?error=google_failed");
  }
  const payload = await upstream.json().catch(() => null);
  if (!upstream.ok) return redirect(request, googleErrorPath(upstream.status, payload));
  const claims = memberClaims(payload);
  if (!claims) return redirect(request, "/login?error=google_failed");
  return setMemberSession(redirect(request, landingFor(claims)), request, claims);
}
