import { NextResponse } from "next/server";
import { productMode } from "@sabbaq/core";
import { proxyAuth } from "@/lib/proxy-auth";

export function POST(request: Request) {
  if (!productMode()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (process.env.NODE_ENV === "production" && !(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "").trim()) {
    return NextResponse.json({ code: "signup_unavailable", message: "Self-serve signup opens soon" }, { status: 503 });
  }
  return proxyAuth(request, "/v1/auth/signup");
}
