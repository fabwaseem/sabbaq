import type { MetadataRoute } from "next";
import { site } from "@/lib/config";
import { robotsPolicy } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  return robotsPolicy(site.allowIndexing, site.canonicalOrigin);
}
