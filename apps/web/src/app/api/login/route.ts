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
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const upstream = await fetch(`${process.env.API_URL || "http://127.0.0.1:3001"}/v1/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-desk-key": process.env.DESK_INTERNAL_KEY || "dev-internal",
      "x-forwarded-for": ip,
    },
    body: JSON.stringify({ email, password: body.password ?? "" }),
  });
  if (!upstream.ok) {
    const payload = (await upstream.json().catch(() => ({}))) as { message?: string };
    const status = upstream.status === 429 ? 429 : 401;
    return NextResponse.json({ error: payload.message || "Wrong password" }, { status });
  }
  const user = (await upstream.json()) as {
    workspaceId: string;
    role: string;
    email: string;
    superadmin: boolean;
    sessionVersion?: number;
  };
  const response = NextResponse.json({ ok: true });
  response.cookies.set(
    "awwal_session",
    signSession({
      workspaceId: user.workspaceId,
      role: user.role,
      email: user.email,
      superadmin: user.superadmin,
      sessionVersion: user.sessionVersion ?? 0,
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
