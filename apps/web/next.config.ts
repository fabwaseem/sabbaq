import type { NextConfig } from "next";
import { dashboardSecurityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@sabbaq/core"],
  // The dev-tools badge's accessible name contains "Next" and "EN", so it steals clicks in the browser suite.
  ...(process.env.SABBAQ_E2E === "1" ? { devIndicators: false as const } : {}),
  async headers() {
    return [{ source: "/:path*", headers: dashboardSecurityHeaders() }];
  },
};

export default nextConfig;
