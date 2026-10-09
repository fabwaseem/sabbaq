import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { productMode } from "@sabbaq/core";

export async function POST() {
  if (productMode()) await revokeThisSession();
  const response = NextResponse.json({ ok: true });
  response.cookies.set("awwal_session", "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
  return response;
}

/** Tells the API to reject this cookie's sid. Demo mode never calls the API. */
async function revokeThisSession(): Promise<void> {
  const token = (await cookies()).get("awwal_session")?.value ?? "";
  if (!token.startsWith("v1.")) return;
  try {
    await fetch(`${process.env.API_URL || "http://127.0.0.1:3001"}/v1/auth/logout`, {
      method: "POST",
      headers: {
        "x-desk-key": process.env.DESK_INTERNAL_KEY || "dev-internal",
        "x-desk-session": token,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(2000),
    });
  } catch {
    // The browser cookie is still cleared when the API is unreachable.
  }
}
