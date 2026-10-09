import { NextResponse } from "next/server";
import { productMode } from "@sabbaq/core";
import { secureRequest } from "@/lib/enter";
import { passwordOk, sessionToken, signSession } from "@/lib/session";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { password?: string; email?: string };
  const email = body.email?.trim().toLowerCase() ?? "";
  if (!email) {
    if (!productMode()) {
      const blocked = await blockDemoPassword(request);
      if (blocked) return blocked;
    }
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
    const payload = (await upstream.json().catch(() => ({}))) as { message?: string; code?: string };
    const status = upstream.status === 429 ? 429 : 401;
    const headers = new Headers();
    const retryAfter = upstream.headers.get("retry-after");
    if (status === 429 && retryAfter) headers.set("Retry-After", retryAfter);
    return NextResponse.json(
      {
        error: payload.message || (status === 429 ? "Too many sign-in attempts. Try again shortly." : "Wrong password"),
        ...(payload.code === "email_unverified" ? { code: payload.code } : {}),
      },
      { status, headers },
    );
  }
  const user = (await upstream.json()) as {
    workspaceId: string;
    role: string;
    email: string;
    superadmin: boolean;
    sessionVersion?: number;
    membershipId?: string | null;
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
      membershipId: user.superadmin ? null : user.membershipId,
    }),
    {
      httpOnly: true,
      sameSite: "lax",
      secure: secureRequest(request.url, request.headers.get("x-forwarded-proto")),
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    },
  );
  return response;
}

/** Asks the API to count this IP. If the API is down, the demo password still works. */
async function blockDemoPassword(request: Request): Promise<NextResponse | null> {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  try {
    const upstream = await fetch(`${process.env.API_URL || "http://127.0.0.1:3001"}/v1/auth/demo-attempt`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-desk-key": process.env.DESK_INTERNAL_KEY || "dev-internal",
        "x-forwarded-for": ip,
      },
      body: "{}",
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (upstream.status !== 429) return null;
    const payload = (await upstream.json().catch(() => ({}))) as { message?: string };
    const headers = new Headers();
    const retryAfter = upstream.headers.get("retry-after");
    if (retryAfter) headers.set("Retry-After", retryAfter);
    return NextResponse.json(
      { error: payload.message || "Too many sign-in attempts. Try again shortly." },
      { status: 429, headers },
    );
  } catch {
    return null;
  }
}
