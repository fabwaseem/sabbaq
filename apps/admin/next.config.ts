import type { NextConfig } from "next";
import path from "node:path";
import { adminSecurityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname),
  poweredByHeader: false,
  reactStrictMode: true,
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
