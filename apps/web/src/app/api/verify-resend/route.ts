import { NextResponse } from "next/server";
import { productMode } from "@sabbaq/core";
import { proxyAuth } from "@/lib/proxy-auth";

export function POST(request: Request) {
  if (!productMode()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return proxyAuth(request, "/v1/auth/verify/resend");
}
