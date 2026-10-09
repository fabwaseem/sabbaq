import { NextResponse, type NextRequest } from "next/server";
import { productMode } from "@sabbaq/core";
import { authErrorCode, memberClaims } from "@/lib/account";
import { apiUrl, forwardedFor, setMemberSession } from "@/lib/session-cookie";

/** Creates a workspace through the API, then re-signs the cookie into it. */
export async function POST(request: NextRequest) {
  if (!productMode()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const raw = request.cookies.get("awwal_session")?.value;
  if (!raw?.startsWith("v1.")) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const ip = forwardedFor(request);
  let upstream: Response;
  try {
    upstream = await fetch(apiUrl("/v1/workspaces"), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-desk-key": process.env.DESK_INTERNAL_KEY || "dev-internal",
        "x-desk-session": raw,
        ...(ip ? { "x-forwarded-for": ip } : {}),
      },
      body: await request.text(),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return NextResponse.json({ code: "generic" }, { status: 502 });
  }
  const payload = (await upstream.json().catch(() => null)) as { session?: unknown; workspace?: unknown } | null;
  if (!upstream.ok) {
    return NextResponse.json({ code: authErrorCode(upstream.status, payload) }, { status: upstream.status });
  }
  const claims = memberClaims(payload?.session);
  if (!claims || !claims.workspaceId) return NextResponse.json({ code: "generic" }, { status: 502 });
  return setMemberSession(NextResponse.json({ ok: true, workspace: payload?.workspace ?? null }), request, claims);
}
