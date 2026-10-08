import { NextResponse, type NextRequest } from "next/server";
import { AccessDenied, accessEnv, accessExemptPath, authenticateAccess } from "@/lib/access";
import { adminSecurityHeaders } from "@/lib/security-headers";

export async function middleware(request: NextRequest) {
  if (accessExemptPath(request.nextUrl.pathname)) return NextResponse.next();
  try {
    const { email } = await authenticateAccess({
      token: request.headers.get("cf-access-jwt-assertion"),
      env: accessEnv(),
    });
    const headers = new Headers(request.headers);
    headers.delete("x-sabbaq-email");
    headers.set("x-sabbaq-email", email);
    return NextResponse.next({ request: { headers } });
  } catch (err) {
    const reason = err instanceof AccessDenied ? err.reason : "invalid";
    console.error(`access denied: ${reason}`);
    const headers = new Headers({
      "cache-control": "no-store",
      "content-type": "text/plain; charset=utf-8",
    });
    for (const header of adminSecurityHeaders()) headers.set(header.key, header.value);
    return new NextResponse("Sign-in required", { status: 401, headers });
  }
}

export const config = {
  matcher: ["/(.*)"],
};
