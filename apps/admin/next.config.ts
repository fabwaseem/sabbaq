import type { NextConfig } from "next";
import path from "node:path";
import { adminSecurityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname),
  poweredByHeader: false,
  reactStrictMode: true,
  ...(process.env.SABBAQ_E2E === "1" ? { devIndicators: false as const } : {}),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: adminSecurityHeaders(),
      },
    ];
  },
};

export default nextConfig;
