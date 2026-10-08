import type { MetadataRoute } from "next";
import { site } from "@/lib/config";

export default function robots(): MetadataRoute.Robots {
  if (site.allowIndexing) {
    return { rules: { userAgent: "*", allow: "/" }, sitemap: `${site.siteUrl}/sitemap.xml` };
  }
  return { rules: { userAgent: "*", disallow: "/" } };
}
