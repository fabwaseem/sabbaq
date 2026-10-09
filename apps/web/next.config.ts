import type { NextConfig } from "next";
import { dashboardSecurityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@sabbaq/core"],
  async headers() {
    return [{ source: "/:path*", headers: dashboardSecurityHeaders() }];
  },
};

export default nextConfig;
