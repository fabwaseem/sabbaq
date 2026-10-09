import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { switchWorkspaceClaims } from "@sabbaq/core";
import { readSession, signSession } from "@/lib/session";

export async function POST(request: Request) {
  const jar = await cookies();
  const session = readSession(jar.get("awwal_session")?.value);
  if (!session?.superadmin) {
    return NextResponse.json({ error: "Superadmin only" }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as { workspaceId?: string };
  const next = switchWorkspaceClaims(session, body.workspaceId ?? "");
  if (!next) return NextResponse.json({ error: "Pick a workspace" }, { status: 400 });
  const response = NextResponse.json({ ok: true });
  response.cookies.set("awwal_session", signSession(next), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  return response;
}
