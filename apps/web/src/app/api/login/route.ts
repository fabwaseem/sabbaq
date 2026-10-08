import { NextResponse } from "next/server";
import { passwordOk, sessionToken, signSession } from "@/lib/session";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { password?: string; email?: string };
  const email = body.email?.trim().toLowerCase() ?? "";
  if (!email) {
    if (!passwordOk(body.password ?? "")) {
      return NextResponse.json({ error: "Wrong password" }, { status: 401 });
    }
    const response = NextResponse.json({ ok: true });
    response.cookies.set("awwal_session", sessionToken(), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    return response;
  }
  const upstream = await fetch(`${process.env.API_URL || "http://127.0.0.1:3001"}/v1/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-desk-key": process.env.DESK_INTERNAL_KEY || "dev-internal",
    },
    body: JSON.stringify({ email, password: body.password ?? "" }),
  });
  if (!upstream.ok) return NextResponse.json({ error: "Wrong password" }, { status: 401 });
  const user = (await upstream.json()) as { workspaceId: string; role: string; email: string; superadmin: boolean };
  const response = NextResponse.json({ ok: true });
  response.cookies.set(
    "awwal_session",
    signSession({
      workspaceId: user.workspaceId,
      role: user.role,
      email: user.email,
      superadmin: user.superadmin,
    }),
    {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    },
  );
  return response;
}
