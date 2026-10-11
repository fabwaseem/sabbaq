import type { NextConfig } from "next";
import path from "node:path";
import { apiOriginFrom, siteSecurityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname),
  webpack: (config) => {
    config.module.rules.push({
      test: /\.md$/,
      use: [path.join(__dirname, "md-loader.cjs")],
    });
    return config;
  },
  turbopack: {
    rules: {
      "*.md": {
        loaders: [path.join(__dirname, "md-loader.cjs")],
        as: "*.js",
      },
    },
  },
  poweredByHeader: false,
  images: { formats: ["image/avif", "image/webp"] },
  async redirects() {
    const legal = ["privacy", "terms", "refund", "dpa", "cookies"].map((kind) => ({
      source: `/${kind}`,
      destination: `/en/${kind}`,
      statusCode: 301 as const,
    }));
    return [
      { source: "/", destination: "/en", permanent: false },
      { source: "/:locale(en|ar)/integrations/google-sheets", destination: "/:locale", statusCode: 301 },
      { source: "/:locale(en|ar)/llms.txt", destination: "/llms.txt", statusCode: 301 },
      { source: "/:locale(en|ar)/llms-full.txt", destination: "/llms-full.txt", statusCode: 301 },
      ...legal,
    ];
  },
  async headers() {
    return [{ source: "/:path*", headers: siteSecurityHeaders(apiOriginFrom(process.env.NEXT_PUBLIC_API_URL)) }];
  },
};

export default nextConfig;
