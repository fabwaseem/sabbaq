import type { NextConfig } from "next";
import path from "node:path";
import { apiOriginFrom, siteSecurityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname),
  poweredByHeader: false,
  images: { formats: ["image/avif", "image/webp"] },
  async redirects() {
    return [{ source: "/", destination: "/en", permanent: false }];
  },
  async headers() {
    return [{ source: "/:path*", headers: siteSecurityHeaders(apiOriginFrom(process.env.NEXT_PUBLIC_API_URL)) }];
  },
};

export default nextConfig;
