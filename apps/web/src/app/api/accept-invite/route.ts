import { proxyAuth } from "@/lib/proxy-auth";

export function POST(request: Request) {
  return proxyAuth(request, "/v1/auth/accept");
}
