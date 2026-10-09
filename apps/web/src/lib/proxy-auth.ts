import { NextResponse } from "next/server";
import { apiUrl, forwardedFor } from "./session-cookie";

/** Desk-key proxy for routes that run before a session exists. The caller's IP rides along for rate limits. */
export async function proxyAuth(request: Request, path: string) {
  const ip = forwardedFor(request);
  const response = await fetch(apiUrl(path), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-desk-key": process.env.DESK_INTERNAL_KEY || "dev-internal",
      ...(ip ? { "x-forwarded-for": ip } : {}),
    },
    body: await request.text(),
    cache: "no-store",
  });
  const text = await response.text();
  const headers = new Headers();
  headers.set("content-type", response.headers.get("content-type") ?? "application/json");
  headers.set("Cache-Control", "no-store");
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) headers.set("Retry-After", retryAfter);
  return new NextResponse(text, {
    status: response.status,
    headers,
  });
}
