import { NextResponse } from "next/server";

/** Desk-key proxy for routes that run before a session exists. */
export async function proxyAuth(request: Request, path: string) {
  const response = await fetch(`${process.env.API_URL || "http://127.0.0.1:3001"}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-desk-key": process.env.DESK_INTERNAL_KEY || "dev-internal",
    },
    body: await request.text(),
    cache: "no-store",
  });
  const text = await response.text();
  const headers = new Headers();
  headers.set("content-type", response.headers.get("content-type") ?? "application/json");
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) headers.set("Retry-After", retryAfter);
  return new NextResponse(text, {
    status: response.status,
    headers,
  });
}
