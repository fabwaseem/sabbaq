import { BadRequestException } from "@nestjs/common";
import { cancelBody, defaultLookup, pinnedAgent, recheckedAddress, SafeUrlError, type HostLookup } from "../common/safe-url";

export const CRAWL_USER_AGENT = "SabbaqBot/1.0 (+https://getsabbaq.com/bot)";
export const PAGE_TIMEOUT_MS = 15_000;
export const MAX_PAGE_BYTES = 2 * 1024 * 1024;
/** Pages crawled when there is no plan cap (the sales demo). */
export const DEFAULT_CRAWL_PAGES = 50;
const MAX_REDIRECTS = 5;
const MAX_DISCOVERED = 2000;
const MAX_SITEMAPS = 5;
const CRAWL_DEADLINE_MS = 4 * 60_000;
const MAX_URL_LENGTH = 2048;

/** Listing portals. Their pages are the portal's content, not the brokerage's. */
export const PORTAL_HOSTS = ["propertyfinder.ae", "bayut.com", "dubizzle.com", "propertyfinder.com", "bayut.sa", "dubizzle.sa", "zillow.com", "rightmove.co.uk"] as const;

const SKIPPED_EXTENSIONS = /\.(pdf|docx?|xlsx?|pptx?|zip|rar|7z|gz|png|jpe?g|gif|webp|svg|ico|bmp|tiff?|mp4|mov|avi|webm|mp3|wav|ogg|css|js|mjs|json|xml|rss|atom|woff2?|ttf|eot|exe|dmg|apk)$/i;
const TRACKING_PARAM = /^(utm_[a-z]+|fbclid|gclid|mc_cid|mc_eid|_ga|ref)$/i;

export type CrawlCode = "url_invalid" | "url_https" | "url_blocked" | "url_portal" | "url_fetch_failed" | "url_http_status" | "url_offsite" | "robots_disallowed" | "not_html";

export class CrawlError extends Error {
  constructor(
    readonly code: CrawlCode | "No text found",
    readonly retryable: boolean,
  ) {
    super(code);
    this.name = "CrawlError";
  }
}

export interface CrawledPage {
  url: string;
  title: string;
  text: string;
}

export interface CrawlResult {
  pages: CrawledPage[];
  /** Set when pages were left uncrawled. A warning, not an error. */
  warning: "page_cap" | "time_cap" | null;
}

export interface SiteCrawler {
  crawl(seed: string, maxPages: number): Promise<CrawlResult>;
}

export function isPortalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return PORTAL_HOSTS.some((portal) => host === portal || host.endsWith(`.${portal}`));
}

function siteHost(hostname: string): string {
  return hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
}

/** The seed's host, with or without `www.`. Every other host, including subdomains, is off the site. */
export function sameSite(a: URL, b: URL): boolean {
  return siteHost(a.hostname) === siteHost(b.hostname);
}

/** Strip the fragment, tracking parameters, and the default port so one page is one URL. */
export function normalizePageUrl(raw: string, base?: string): URL | null {
  let url: URL;
  try {
    url = base ? new URL(raw, base) : new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  url.hash = "";
  if (url.port === "443") url.port = "";
  for (const key of [...url.searchParams.keys()]) if (TRACKING_PARAM.test(key)) url.searchParams.delete(key);
  if (url.href.length > MAX_URL_LENGTH) return null;
  return url;
}

/** Shape checks on the seed that need no network. The address is checked on every fetch. */
export function seedUrl(raw: unknown): URL {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) throw new BadRequestException({ code: "url_invalid", field: "url", message: "Enter the full website address" });
  let parsed: URL;
  try {
    parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw new BadRequestException({ code: "url_invalid", field: "url", message: "Enter the full website address" });
  }
  if (parsed.protocol !== "https:") throw new BadRequestException({ code: "url_https", field: "url", message: "The website must use https://" });
  const url = normalizePageUrl(parsed.href);
  if (!url || !url.hostname.includes(".")) throw new BadRequestException({ code: "url_invalid", field: "url", message: "Enter the full website address" });
  if (url.port) throw new BadRequestException({ code: "url_blocked", field: "url", message: "This address can't be used" });
  if (isPortalHost(url.hostname)) {
    throw new BadRequestException({ code: "url_portal", field: "url", message: "Use your own website, not a listing portal" });
  }
  return url;
}

interface RobotsRule {
  allow: boolean;
  pattern: string;
}

export interface Robots {
  allowed(url: URL): boolean;
  sitemaps: string[];
}

/** robots.txt for `SabbaqBot`, else `*`. Longest match wins; a tie goes to Allow. */
export function parseRobots(text: string, agent = "sabbaqbot"): Robots {
  const groups: Array<{ agents: string[]; rules: RobotsRule[] }> = [];
  const sitemaps: string[] = [];
  let current: { agents: string[]; rules: RobotsRule[] } | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const match = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1]!.toLowerCase();
    const value = match[2]!.trim();
    if (key === "sitemap") {
      if (value) sitemaps.push(value);
      continue;
    }
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === "allow" || key === "disallow") {
      if (key === "disallow" && !value) continue;
      current.rules.push({ allow: key === "allow", pattern: value });
    }
  }
  const named = groups.filter((group) => group.agents.some((name) => name.split("/")[0]!.trim() === agent));
  const chosen = named.length ? named : groups.filter((group) => group.agents.includes("*"));
  const rules = chosen.flatMap((group) => group.rules);
  return {
    sitemaps,
    allowed(url: URL) {
      const path = `${url.pathname}${url.search}`;
      let best: RobotsRule | null = null;
      for (const rule of rules) {
        if (!robotsMatch(rule.pattern, path)) continue;
        if (!best || rule.pattern.length > best.pattern.length || (rule.pattern.length === best.pattern.length && rule.allow)) best = rule;
      }
      return !best || best.allow;
    },
  };
}

function robotsMatch(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const regex = body
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${regex}${anchored ? "$" : ""}`).test(path);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", copy: "©", reg: "®" };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name: string) => {
    if (name[0] === "#") {
      const code = name[1] === "x" || name[1] === "X" ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[name.toLowerCase()] ?? match;
  });
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return match ? decodeEntities(match[2] ?? match[3] ?? match[4] ?? "") : null;
}

export interface HtmlPage {
  title: string;
  text: string;
  links: string[];
  noindex: boolean;
  nofollow: boolean;
}

/** Visible text with headings kept as `#` lines for the chunker. Navigation, scripts, and forms are dropped. */
export function htmlToText(html: string): HtmlPage {
  const robotsMeta = [...html.matchAll(/<meta\b[^>]*>/gi)]
    .map((match) => match[0])
    .filter((tag) => /^(robots|sabbaqbot)$/i.test(attribute(tag, "name") ?? ""))
    .map((tag) => (attribute(tag, "content") ?? "").toLowerCase())
    .join(",");
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = decodeEntities((titleMatch?.[1] ?? "").replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
  const links = [...html.matchAll(/<a\b[^>]*>/gi)]
    .map((match) => match[0])
    .filter((tag) => !/\brel\s*=\s*["']?[^"'>]*nofollow/i.test(tag))
    .map((tag) => attribute(tag, "href"))
    .filter((href): href is string => Boolean(href));
  let body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg|iframe|object|canvas|head|nav|footer|aside|form|select|button)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(script|style|link|meta|input|img)\b[^>]*>/gi, " ");
  body = body
    .replace(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]\s*>/gi, (_, inner: string) => `\n\n# ${inner.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()}\n\n`)
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<(br|hr)\b[^>]*>/gi, "\n")
    .replace(/<\/?(p|div|section|article|main|header|ul|ol|table|tr|blockquote|pre|dl|dt|dd|figure|figcaption|address)\b[^>]*>/gi, "\n\n")
    .replace(/<\/(td|th)\s*>/gi, " | ")
    .replace(/<[^>]*>/g, " ");
  const lines = decodeEntities(body)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u00a0]/g, " ")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").replace(/(\s*\|\s*)+$/, "").trim())
    .filter((line) => line && line !== "-" && line !== "#");
  // Paragraphs become blocks for the chunker; a run of list items stays one block.
  const text = lines.reduce((out, line, index) => {
    if (index === 0) return line;
    const joinsList = line.startsWith("- ") && lines[index - 1]!.startsWith("- ");
    return `${out}${joinsList ? "\n" : "\n\n"}${line}`;
  }, "");
  return { title, text, links, noindex: /\b(noindex|none)\b/.test(robotsMeta), nofollow: /\b(nofollow|none)\b/.test(robotsMeta) };
}

/** `<loc>` entries from a sitemap or a sitemap index. */
export function sitemapLocations(xml: string): { pages: string[]; sitemaps: string[] } {
  const locs = (block: string) => [...block.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)].map((match) => decodeEntities(match[1]!.replace(/<!\[CDATA\[|\]\]>/g, "").trim()));
  if (/<sitemapindex\b/i.test(xml)) return { pages: [], sitemaps: locs(xml) };
  return { pages: locs(xml), sitemaps: [] };
}

interface FetchedBody {
  url: URL;
  status: number;
  contentType: string;
  body: string;
}

export interface CrawlerOptions {
  fetchImpl?: typeof fetch;
  lookup?: HostLookup;
  pageTimeoutMs?: number;
  maxBytes?: number;
  deadlineMs?: number;
  now?: () => number;
}

/**
 * One seed URL, same site only. Every hop of every fetch goes through `recheckedAddress` and
 * connects to the checked address, so a redirect or a DNS change cannot reach a private host.
 */
export class HttpSiteCrawler implements SiteCrawler {
  private readonly fetchImpl: typeof fetch;
  private readonly lookup: HostLookup;
  private readonly pageTimeoutMs: number;
  private readonly maxBytes: number;
  private readonly deadlineMs: number;
  private readonly now: () => number;

  constructor(options: CrawlerOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.lookup = options.lookup ?? defaultLookup;
    this.pageTimeoutMs = options.pageTimeoutMs ?? PAGE_TIMEOUT_MS;
    this.maxBytes = options.maxBytes ?? MAX_PAGE_BYTES;
    this.deadlineMs = options.deadlineMs ?? CRAWL_DEADLINE_MS;
    this.now = options.now ?? Date.now;
  }

  async crawl(seedText: string, maxPages: number): Promise<CrawlResult> {
    const seed = normalizePageUrl(seedText);
    if (!seed) throw new CrawlError("url_invalid", false);
    if (isPortalHost(seed.hostname)) throw new CrawlError("url_portal", false);
    const started = this.now();
    const robots = await this.robots(seed);
    if (!robots.allowed(seed)) throw new CrawlError("robots_disallowed", false);

    const fromSitemap = await this.sitemapPages(seed, robots);
    const queue: string[] = [seed.href, ...fromSitemap.filter((href) => href !== seed.href)];
    const seen = new Set(queue);
    const followLinks = fromSitemap.length === 0;
    const pages: CrawledPage[] = [];
    let warning: CrawlResult["warning"] = null;
    let first = true;

    while (queue.length > 0) {
      if (pages.length >= maxPages) {
        warning = "page_cap";
        break;
      }
      if (this.now() - started > this.deadlineMs) {
        warning = "time_cap";
        break;
      }
      const href = queue.shift()!;
      const target = new URL(href);
      let fetched: FetchedBody | null;
      try {
        fetched = await this.fetchPage(target, seed, "text/html,application/xhtml+xml");
      } catch (error) {
        if (first) throw error;
        if (error instanceof CrawlError && error.code === "url_blocked") throw error;
        continue;
      }
      const isFirst = first;
      first = false;
      if (!fetched) {
        if (isFirst) throw new CrawlError("url_offsite", false);
        continue;
      }
      if (fetched.status >= 400) {
        if (isFirst) throw new CrawlError(fetched.status >= 500 || fetched.status === 429 ? "url_fetch_failed" : "url_http_status", fetched.status >= 500 || fetched.status === 429);
        continue;
      }
      if (!/^(text\/html|application\/xhtml\+xml)/i.test(fetched.contentType)) {
        if (isFirst) throw new CrawlError("not_html", false);
        continue;
      }
      if (fetched.url.href !== target.href) {
        if (!robots.allowed(fetched.url)) continue;
        if (seen.has(fetched.url.href) && !isFirst) continue;
        seen.add(fetched.url.href);
      }
      const page = htmlToText(fetched.body);
      if (!page.noindex && page.text) pages.push({ url: fetched.url.href, title: page.title || fetched.url.pathname, text: page.text });
      if (!followLinks || page.nofollow) continue;
      for (const link of page.links) {
        if (seen.size >= MAX_DISCOVERED) break;
        const next = normalizePageUrl(link, fetched.url.href);
        if (!next || !sameSite(next, seed) || SKIPPED_EXTENSIONS.test(next.pathname) || seen.has(next.href) || !robots.allowed(next)) continue;
        seen.add(next.href);
        queue.push(next.href);
      }
    }
    if (pages.length === 0) throw new CrawlError("No text found", false);
    pages.sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
    return { pages, warning };
  }

  private async robots(seed: URL): Promise<Robots> {
    const url = new URL("/robots.txt", seed);
    let fetched: FetchedBody | null;
    try {
      fetched = await this.fetchPage(url, seed, "text/plain");
    } catch (error) {
      if (error instanceof CrawlError && error.code === "url_blocked") throw error;
      throw new CrawlError("url_fetch_failed", true);
    }
    if (!fetched || (fetched.status >= 400 && fetched.status < 500)) return parseRobots("");
    if (fetched.status >= 500 || fetched.status === 429) throw new CrawlError("url_fetch_failed", true);
    return parseRobots(fetched.body);
  }

  private async sitemapPages(seed: URL, robots: Robots): Promise<string[]> {
    const pending = (robots.sitemaps.length ? robots.sitemaps : ["/sitemap.xml"])
      .map((raw) => normalizePageUrl(raw, seed.href))
      .filter((url): url is URL => url !== null && sameSite(url, seed));
    const visited = new Set<string>();
    const pages: string[] = [];
    while (pending.length > 0 && visited.size < MAX_SITEMAPS && pages.length < MAX_DISCOVERED) {
      const sitemap = pending.shift()!;
      if (visited.has(sitemap.href)) continue;
      visited.add(sitemap.href);
      let fetched: FetchedBody | null;
      try {
        fetched = await this.fetchPage(sitemap, seed, "application/xml,text/xml");
      } catch (error) {
        if (error instanceof CrawlError && error.code === "url_blocked") throw error;
        continue;
      }
      if (!fetched || fetched.status >= 400) continue;
      const found = sitemapLocations(fetched.body);
      for (const raw of found.sitemaps) {
        const next = normalizePageUrl(raw, sitemap.href);
        if (next && sameSite(next, seed)) pending.push(next);
      }
      for (const raw of found.pages) {
        const next = normalizePageUrl(raw, sitemap.href);
        if (!next || !sameSite(next, seed) || SKIPPED_EXTENSIONS.test(next.pathname) || !robots.allowed(next) || pages.includes(next.href)) continue;
        pages.push(next.href);
        if (pages.length >= MAX_DISCOVERED) break;
      }
    }
    return pages;
  }

  /** Null when a redirect leaves the site. Throws `url_blocked` when any hop resolves to a private address. */
  private async fetchPage(start: URL, seed: URL, accept: string): Promise<FetchedBody | null> {
    let current = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (!sameSite(current, seed)) return null;
      let checked: { url: URL; address: string };
      try {
        checked = await recheckedAddress(current.href, this.lookup);
      } catch (error) {
        if (error instanceof SafeUrlError && error.code === "network") throw new CrawlError("url_fetch_failed", true);
        if (error instanceof SafeUrlError && error.code === "https") throw new CrawlError("url_https", false);
        throw new CrawlError("url_blocked", false);
      }
      const agent = pinnedAgent(checked.address);
      try {
        const response = await this.fetchImpl(current.href, {
          method: "GET",
          redirect: "manual",
          headers: { "user-agent": CRAWL_USER_AGENT, accept },
          signal: AbortSignal.timeout(this.pageTimeoutMs),
          dispatcher: agent,
        } as unknown as RequestInit);
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          const location = response.headers.get("location");
          await cancelBody(response);
          const next = location ? normalizePageUrl(location, current.href) : null;
          if (!next) return null;
          current = next;
          continue;
        }
        const contentType = response.headers.get("content-type") ?? "";
        if (response.status >= 400) {
          await cancelBody(response);
          return { url: current, status: response.status, contentType, body: "" };
        }
        return { url: current, status: response.status, contentType, body: await this.readCapped(response, contentType) };
      } catch (error) {
        if (error instanceof CrawlError) throw error;
        throw new CrawlError("url_fetch_failed", true);
      } finally {
        await agent.close().catch(() => undefined);
      }
    }
    return null;
  }

  private async readCapped(response: Response, contentType: string): Promise<string> {
    const declared = Number(response.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > this.maxBytes) {
      await cancelBody(response);
      throw new CrawlError("url_fetch_failed", false);
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    if (response.body) {
      const reader = response.body.getReader();
      while (true) {
        const next = await reader.read();
        if (next.done) break;
        total += next.value.byteLength;
        if (total > this.maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new CrawlError("url_fetch_failed", false);
        }
        chunks.push(next.value);
      }
    }
    const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? "utf-8";
    try {
      return new TextDecoder(charset).decode(Buffer.concat(chunks));
    } catch {
      return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
    }
  }
}

/** The text that is hashed and chunked: one `#` section per page, sorted by URL so the hash is stable. */
export function crawlText(pages: CrawledPage[]): string {
  return pages.map((page) => `# ${page.title.replace(/\s+/g, " ").trim()}\n\n${page.text}`).join("\n\n");
}
