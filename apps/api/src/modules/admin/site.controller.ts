import { BadRequestException, Controller, Get, Header, Post, Req, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { AuditLog } from "../common/audit";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";

const HOST = "getsabbaq.com";
const SITEMAP_URL = `https://${HOST}/sitemap.xml`;
const CACHE_MS = 10 * 60 * 1000;

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const REJECTED = /[\s"'`<>]/;

function decodeXmlEntities(value: string): string {
  return value.replace(/&(#(?:x[0-9a-fA-F]+|\d+)|[a-zA-Z]+);/g, (entity, body: string) => {
    if (body[0] !== "#") return Object.hasOwn(NAMED_ENTITIES, body) ? NAMED_ENTITIES[body] : entity;
    const code = body[1] === "x" || body[1] === "X" ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
    if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return entity;
    return String.fromCodePoint(code);
  });
}

function acceptIndexNowUrl(value: string, host: string): boolean {
  if (!value || REJECTED.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === host;
  } catch {
    return false;
  }
}

/** Same `<loc>` rules as apps/site/scripts/indexnow.mjs. */
export function urlsFromSitemap(xml: string, host = HOST): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const match of xml.matchAll(/<loc>(.*?)<\/loc>/gs)) {
    const value = decodeXmlEntities(match[1] ?? "").trim();
    if (!value) continue;
    if (!acceptIndexNowUrl(value, host) || seen.has(value)) {
      console.error(`indexnow: dropped ${value}`);
      continue;
    }
    seen.add(value);
    kept.push(value);
  }
  return kept;
}

export function indexNowAllowed(host = HOST, siteIndexing = process.env.SITE_INDEXING): boolean {
  return host === HOST && siteIndexing !== "false";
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
    if (!indexNowAllowed()) return { ok: true as const, skipped: true as const, count: 0 };
    const key = process.env.INDEXNOW_KEY?.trim() ?? "";
    if (!key) throw new ServiceUnavailableException({ ok: false, error: "indexnow_unconfigured" });
    const response = await fetch(SITEMAP_URL, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new BadRequestException({ ok: false, error: "sitemap" });
    const urls = urlsFromSitemap(await response.text());
    if (!urls.length) throw new BadRequestException({ ok: false, error: "sitemap" });
    await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host: HOST,
        key,
        keyLocation: `https://${HOST}/${key}.txt`,
        urlList: urls,
      }),
      signal: AbortSignal.timeout(5000),
    });
    const meta = indexNowAudit(urls.length);
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "site.indexnow", meta });
    return { ok: true as const, count: urls.length };
  }
}
