import type { NextResponse } from "next/server";
import { SESSION_MAX_AGE_SEC, type MemberClaims } from "./account";
import { secureRequest } from "./enter";
import { signSession } from "./session";

export function setMemberSession(response: NextResponse, request: Request, claims: MemberClaims): NextResponse {
  response.cookies.set("awwal_session", signSession(claims, SESSION_MAX_AGE_SEC), {
    httpOnly: true,
    sameSite: "lax",
    secure: secureRequest(request.url, request.headers.get("x-forwarded-proto")),
    path: "/",
    maxAge: SESSION_MAX_AGE_SEC,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export function apiUrl(path: string): string {
  return `${process.env.API_URL || "http://127.0.0.1:3001"}${path}`;
}

export function forwardedFor(request: Request): string | null {
  const cf = request.headers.get("cf-connecting-ip")?.split(",")[0]?.trim();
  if (cf) return cf;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || null;
}
