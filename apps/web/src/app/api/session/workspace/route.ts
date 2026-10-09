import { NextResponse, type NextRequest } from "next/server";
import { productMode } from "@sabbaq/core";
import { memberClaims } from "@/lib/account";
import { apiUrl, forwardedFor, setMemberSession } from "@/lib/session-cookie";

/** Switches the signed-in login to another of its workspaces and re-signs the cookie there. */
export async function POST(request: NextRequest) {
  if (!productMode()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const raw = request.cookies.get("awwal_session")?.value;
  if (!raw?.startsWith("v1.")) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { workspaceId?: unknown };
  const workspaceId = typeof body.workspaceId === "string" ? body.workspaceId.trim() : "";
  if (!workspaceId || workspaceId.length > 64) return NextResponse.json({ error: "Choose a workspace" }, { status: 400 });
  const ip = forwardedFor(request);
  let upstream: Response;
  try {
    upstream = await fetch(apiUrl("/v1/session/workspace"), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-desk-key": process.env.DESK_INTERNAL_KEY || "dev-internal",
        "x-desk-session": raw,
        ...(ip ? { "x-forwarded-for": ip } : {}),
      },
      body: JSON.stringify({ workspaceId }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return NextResponse.json({ error: "Could not switch workspace" }, { status: 502 });
  }
  const payload = (await upstream.json().catch(() => null)) as { message?: unknown } | null;
  if (!upstream.ok) {
    const message = typeof payload?.message === "string" ? payload.message : "Could not switch workspace";
    return NextResponse.json({ error: message }, { status: upstream.status === 401 ? 401 : 403 });
  }
  const claims = memberClaims(payload);
  if (!claims || claims.workspaceId !== workspaceId) return NextResponse.json({ error: "Could not switch workspace" }, { status: 502 });
  return setMemberSession(NextResponse.json({ ok: true, workspaceId }), request, claims);
}
