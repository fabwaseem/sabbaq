import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const segment = request.nextUrl.pathname.split("/")[1];
  const locale = segment === "ar" ? "ar" : "en";
  const headers = new Headers(request.headers);
  headers.set("x-sabbaq-locale", locale);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|.*\\..*).*)"],
};
