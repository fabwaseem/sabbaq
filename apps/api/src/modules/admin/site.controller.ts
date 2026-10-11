import { BadRequestException, Controller, Get, Header, Post, Req, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { AuditLog } from "../common/audit";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";

const SITEMAP_URL = "https://getsabbaq.com/sitemap.xml";
const CACHE_MS = 10 * 60 * 1000;

export function urlsFromSitemap(xml: string): string[] {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]?.trim() ?? "").filter(Boolean);
}

export function sitemapReport(status: number, xml: string) {
  if (status !== 200) return { ok: true as const, status: "down" as const, urls: 0, pricing: false };
  const urls = urlsFromSitemap(xml);
  return { ok: true as const, status: "up" as const, urls: urls.length, pricing: urls.some((url) => url.includes("/en/pricing")) };
}

export function indexNowAudit(count: number): { count: number } {
  return { count };
}

let cached: { at: number; body: ReturnType<typeof sitemapReport> } | null = null;

@Controller("admin/site")
@UseGuards(AdminSessionGuard)
export class AdminSiteController {
  constructor(private readonly audit: AuditLog) {}

  @Get("sitemap")
  @Header("Cache-Control", "no-store")
  @AdminPerm("sales.read")
  async sitemap() {
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.body;
    try {
      const response = await fetch(SITEMAP_URL, { signal: AbortSignal.timeout(5000) });
      const body = sitemapReport(response.status, response.ok ? await response.text() : "");
      cached = { at: Date.now(), body };
      return body;
    } catch {
      return sitemapReport(500, "");
    }
  }

  @Post("indexnow")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.write")
  async indexnow(@Req() req: Request & { adminActor?: AdminActor }) {
    const key = process.env.INDEXNOW_KEY?.trim() ?? "";
    if (!key) throw new ServiceUnavailableException({ ok: false, error: "indexnow_unconfigured" });
    const response = await fetch(SITEMAP_URL, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new BadRequestException({ ok: false, error: "sitemap" });
    const urls = urlsFromSitemap(await response.text());
    await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host: "getsabbaq.com",
        key,
        keyLocation: `https://getsabbaq.com/${key}.txt`,
        urlList: urls,
      }),
      signal: AbortSignal.timeout(5000),
    });
    const meta = indexNowAudit(urls.length);
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "site.indexnow", meta });
    return { ok: true as const, count: urls.length };
  }
}
