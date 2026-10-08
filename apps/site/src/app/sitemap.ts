import type { MetadataRoute } from "next";
import { site } from "@/lib/config";

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ["", "/privacy", "/terms"];
  return pages.flatMap((page) =>
    (["en", "ar"] as const).map((locale) => ({
      url: `${site.siteUrl}/${locale}${page}`,
      alternates: {
        languages: {
          en: `${site.siteUrl}/en${page}`,
          ar: `${site.siteUrl}/ar${page}`,
          "x-default": `${site.siteUrl}/en${page}`,
        },
      },
    })),
  );
}
