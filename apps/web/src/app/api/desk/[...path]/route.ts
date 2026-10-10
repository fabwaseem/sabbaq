import { NextResponse, type NextRequest } from "next/server";
import { productMode } from "@sabbaq/core";
import { decideDeskProxy, isDocumentNavigation } from "@/lib/desk-workspace";
import { readSession } from "@/lib/session";
import { forwardedFor } from "@/lib/session-cookie";
import { publicUrl } from "@/lib/public-url";

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const target = new URL(`${process.env.API_URL || "http://127.0.0.1:3001"}/v1/${path.join("/")}`);
  target.search = request.nextUrl.search;
  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  headers.set("x-desk-key", process.env.DESK_INTERNAL_KEY || "dev-internal");
  const raw = request.cookies.get("awwal_session")?.value;
  const session = readSession(raw);
  if (productMode()) {
    if (raw?.startsWith("v1.")) headers.set("x-desk-session", raw);
    const ip = forwardedFor(request);
    if (ip) {
      headers.set("cf-connecting-ip", ip);
      headers.set("x-forwarded-for", ip);
    }
  } else if (session) {
    headers.set("x-workspace-id", session.workspaceId);
    if (session.superadmin) headers.set("x-superadmin", "1");
  }
  const response = await fetch(target, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer(),
    cache: "no-store",
  });
  const text = await response.text();
  const decision = decideDeskProxy({
    status: response.status,
    body: text,
    document: isDocumentNavigation(request.headers),
  });
  if (decision.kind === "redirect") {
    return NextResponse.redirect(publicUrl(decision.location, request), decision.status);
  }
  if (decision.kind === "json") {
    return new NextResponse(decision.body, {
      status: decision.status,
      headers: { "content-type": "application/json" },
    });
  }
  const responseHeaders = new Headers();
  responseHeaders.set("content-type", response.headers.get("content-type") ?? "application/json");
  const disposition = response.headers.get("content-disposition");
  if (disposition) responseHeaders.set("content-disposition", disposition);
  return new NextResponse(text, {
    status: response.status,
    headers: responseHeaders,
  });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
