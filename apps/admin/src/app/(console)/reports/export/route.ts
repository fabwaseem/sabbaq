import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE } from "@/lib/admin-cookie";
import { adminRequestHeaders, productAdminKey, productApiOrigin } from "@/lib/api";

export async function GET(request: NextRequest) {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const src = request.nextUrl.searchParams;
  const workspaceId = src.get("workspaceId")?.trim() ?? "";
  if (!workspaceId) return NextResponse.json({ error: "workspace" }, { status: 400 });
  const params = new URLSearchParams({ workspaceId, format: "csv" });
  for (const key of ["from", "to", "source"] as const) {
    const value = src.get(key)?.trim();
    if (value) params.set(key, value);
  }
  try {
    const response = await fetch(`${productApiOrigin()}/v1/admin/reports/agents?${params}`, {
      headers: {
        ...adminRequestHeaders(productAdminKey()),
        accept: "text/csv",
        cookie: `${ADMIN_COOKIE}=${token}`,
      },
      cache: "no-store",
    });
    if (!response.ok) return NextResponse.json({ error: "The API refused this export." }, { status: response.status });
    const csv = await response.text();
    return new NextResponse(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="agent-reply.csv"',
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not reach the API";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
