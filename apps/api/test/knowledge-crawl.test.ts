import { BadRequestException, HttpException } from "@nestjs/common";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  CrawlError,
  HttpSiteCrawler,
  crawlText,
  htmlToText,
  isPortalHost,
  normalizePageUrl,
  parseRobots,
  seedUrl,
  sitemapLocations,
} from "../src/modules/knowledge/knowledge-crawl";
import { RECRAWL_AFTER_MS, passageCapMessage } from "../src/modules/knowledge/knowledge-ingest";
import { memory, rejection } from "./knowledge-memory";

const previousMode = process.env.PRODUCT_MODE;

afterEach(() => {
  if (previousMode === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previousMode;
});

type Route = { status?: number; type?: string; body?: string; location?: string };

/** The fixture site. Tests swap routes in and out; every request is logged. */
const routes = new Map<string, Route>();
const requests: Array<{ host: string; path: string; agent: string }> = [];
let server: Server;
let origin = "";

function page(title: string, body: string, links: string[] = []): Route {
  return {
    type: "text/html; charset=utf-8",
    body: `<!doctype html><html><head><title>${title}</title><script>var secret = "do not index";</script></head><body><nav><a href="/">Home</a> Menu text</nav><main><h1>${title}</h1><p>${body}</p>${links
      .map((href) => `<a href="${href}">${href}</a>`)
      .join(" ")}</main><footer>Copyright footer</footer></body></html>`,
  };
}

function tenPageSite() {
  routes.clear();
  routes.set("/robots.txt", { type: "text/plain", body: "User-agent: *\nDisallow: /private\n\nUser-agent: OtherBot\nDisallow: /" });
  const children = Array.from({ length: 9 }, (_, index) => `/page-${index + 1}`);
  routes.set(
    "/",
    page("Gulf Homes Real Estate", "We are a brokerage in Dubai Marina with twelve agents.", [
      ...children,
      "/private/admin",
      "https://www.bayut.com/agents/gulf-homes",
      "https://other.example/about",
      "/brochure.pdf",
      "/page-1#team",
      "/page-2?utm_source=newsletter",
    ]),
  );
  children.forEach((path, index) => routes.set(path, page(`Service ${index + 1}`, `Details about service number ${index + 1} for buyers and tenants.`, ["/"])));
  routes.set("/private/admin", page("Admin", "Should never be crawled."));
}

/** https://site.test is served by the local server. The pinned dispatcher is dropped so the test can reach it. */
const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  const headers = new Headers(init?.headers);
  return fetch(`${origin}${url.pathname}${url.search}`, {
    method: init?.method,
    redirect: init?.redirect,
    signal: init?.signal,
    headers: { "user-agent": headers.get("user-agent") ?? "", "x-test-host": url.hostname },
  });
}) as typeof fetch;

const lookup = async (hostname: string) => {
  if (hostname === "site.test" || hostname === "www.site.test") return ["93.184.216.34"];
  if (hostname === "loopback.site.test" || hostname === "internal.test") return ["127.0.0.1"];
  if (hostname === "down.test") throw new Error("ENOTFOUND");
  return ["93.184.216.35"];
};

function crawler(options: { maxBytes?: number } = {}) {
  return new HttpSiteCrawler({ fetchImpl, lookup, ...options });
}

beforeAll(async () => {
  server = createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0]!;
    requests.push({ host: String(req.headers["x-test-host"] ?? ""), path, agent: String(req.headers["user-agent"] ?? "") });
    const route = routes.get(path);
    if (!route) {
      res.writeHead(404, { "content-type": "text/html" });
      res.end("<h1>Not found</h1>");
      return;
    }
    res.writeHead(route.status ?? 200, { "content-type": route.type ?? "text/html", ...(route.location ? { location: route.location } : {}) });
    res.end(route.body ?? "");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("crawl helpers", () => {
  it("parses robots.txt for SabbaqBot, else *, with longest match winning", () => {
    const robots = parseRobots("User-agent: *\nDisallow: /\n\nUser-agent: SabbaqBot\nDisallow: /private\nAllow: /private/open\nDisallow: /*.php$\nSitemap: https://site.test/map.xml");
    expect(robots.allowed(new URL("https://site.test/"))).toBe(true);
    expect(robots.allowed(new URL("https://site.test/private/x"))).toBe(false);
    expect(robots.allowed(new URL("https://site.test/private/open/x"))).toBe(true);
    expect(robots.allowed(new URL("https://site.test/index.php"))).toBe(false);
    expect(robots.allowed(new URL("https://site.test/index.php?x=1"))).toBe(true);
    expect(robots.sitemaps).toEqual(["https://site.test/map.xml"]);
    expect(parseRobots("User-agent: *\nDisallow: /").allowed(new URL("https://site.test/a"))).toBe(false);
    expect(parseRobots("User-agent: *\nDisallow:").allowed(new URL("https://site.test/a"))).toBe(true);
    expect(parseRobots("").allowed(new URL("https://site.test/a"))).toBe(true);
  });

  it("keeps visible text and headings, drops scripts and navigation, and reads robots meta", () => {
    const html = `<html><head><title>Fees &amp; charges</title><meta name="robots" content="noindex, nofollow"></head><body>
      <nav>Menu</nav><h2>DLD <b>fee</b></h2><p>The fee is 4%&nbsp;of the price.</p><ul><li>Trustee fee</li><li>Agency fee</li></ul>
      <script>alert(1)</script><a href="/next">Next</a><a rel="nofollow" href="/skip">Skip</a><footer>Footer</footer></body></html>`;
    const read = htmlToText(html);
    expect(read.title).toBe("Fees & charges");
    expect(read.text).toBe("# DLD fee\n\nThe fee is 4% of the price.\n\n- Trustee fee\n- Agency fee\n\nNext Skip");
    expect(read.links).toEqual(["/next"]);
    expect(read).toMatchObject({ noindex: true, nofollow: true });
  });

  it("normalizes page URLs and refuses portals, plain http, and odd seeds", () => {
    expect(normalizePageUrl("/a?utm_source=x&id=2#top", "https://site.test/")?.href).toBe("https://site.test/a?id=2");
    expect(normalizePageUrl("http://site.test/")).toBeNull();
    expect(normalizePageUrl("https://user:pw@site.test/")).toBeNull();
    expect(seedUrl(" gulfhomes.ae ").href).toBe("https://gulfhomes.ae/");
    for (const [raw, code] of [
      ["http://gulfhomes.ae", "url_https"],
      ["https://www.bayut.com/companies/gulf", "url_portal"],
      ["https://propertyfinder.ae", "url_portal"],
      ["https://dubizzle.com/", "url_portal"],
      ["https://gulfhomes.ae:8443/", "url_blocked"],
      ["", "url_invalid"],
      ["not a url", "url_invalid"],
    ] as const) {
      const error = (() => {
        try {
          seedUrl(raw);
        } catch (caught) {
          return caught;
        }
        return null;
      })();
      expect(error, raw).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse(), raw).toMatchObject({ code });
    }
    expect(isPortalHost("uae.dubizzle.com")).toBe(true);
    expect(isPortalHost("notbayut.com")).toBe(false);
  });

  it("reads page and index sitemaps", () => {
    expect(sitemapLocations("<urlset><url><loc>https://site.test/a</loc></url><url><loc> https://site.test/b?x=1&amp;y=2 </loc></url></urlset>").pages).toEqual([
      "https://site.test/a",
      "https://site.test/b?x=1&y=2",
    ]);
    expect(sitemapLocations("<sitemapindex><sitemap><loc>https://site.test/s1.xml</loc></sitemap></sitemapindex>")).toEqual({ pages: [], sitemaps: ["https://site.test/s1.xml"] });
  });
});

describe("website crawl", () => {
  it("crawls a 10-page site over the same host, honouring robots and skipping portals, other hosts, and files", async () => {
    tenPageSite();
    requests.length = 0;
    const result = await crawler().crawl("https://site.test/", 50);
    expect(result.warning).toBeNull();
    expect(result.pages).toHaveLength(10);
    expect(result.pages.map((item) => new URL(item.url).pathname).sort()).toEqual(["/", ...Array.from({ length: 9 }, (_, index) => `/page-${index + 1}`)].sort());
    expect(requests.every((request) => request.host === "site.test")).toBe(true);
    expect(requests.some((request) => request.path.startsWith("/private"))).toBe(false);
    expect(requests.some((request) => request.path === "/brochure.pdf")).toBe(false);
    expect(requests.every((request) => request.agent.startsWith("SabbaqBot/"))).toBe(true);
    const home = result.pages.find((item) => item.url === "https://site.test/")!;
    expect(home.text).toContain("We are a brokerage in Dubai Marina");
    expect(home.text).not.toContain("do not index");
    expect(home.text).not.toContain("Copyright footer");
    expect(home.text).not.toContain("Menu text");
  });

  it("stops at the page cap with a warning, not an error", async () => {
    tenPageSite();
    const result = await crawler().crawl("https://site.test/", 3);
    expect(result.pages).toHaveLength(3);
    expect(result.warning).toBe("page_cap");
  });

  it("uses the sitemap instead of links when one exists", async () => {
    tenPageSite();
    routes.set("/robots.txt", { type: "text/plain", body: "User-agent: *\nAllow: /\nSitemap: https://site.test/map.xml" });
    routes.set("/map.xml", {
      type: "application/xml",
      body: "<urlset><url><loc>https://site.test/page-3</loc></url><url><loc>https://other.example/x</loc></url><url><loc>https://www.site.test/page-4</loc></url></urlset>",
    });
    const result = await crawler().crawl("https://site.test/", 50);
    expect(result.pages.map((item) => item.url)).toEqual(["https://site.test/", "https://site.test/page-3", "https://www.site.test/page-4"]);
  });

  it("a redirect to a loopback address fails the crawl, and an off-site redirect on the seed fails too", async () => {
    tenPageSite();
    routes.set("/", { status: 302, location: "https://www.site.test/landing" });
    routes.set("/landing", { status: 301, location: "https://loopback.site.test/admin" });
    const offsite = await rejection(() => crawler().crawl("https://site.test/", 10));
    expect(offsite).toMatchObject({ code: "url_offsite", retryable: false });

    const lookupLoopback = async (hostname: string) => (hostname === "www.site.test" ? ["127.0.0.1"] : ["93.184.216.34"]);
    const blocked = await rejection(() => new HttpSiteCrawler({ fetchImpl, lookup: lookupLoopback }).crawl("https://site.test/", 10));
    expect(blocked).toBeInstanceOf(CrawlError);
    expect(blocked).toMatchObject({ code: "url_blocked", retryable: false });
  });

  it("refuses a portal seed, a seed robots disallows, a dead host, and an oversized page", async () => {
    tenPageSite();
    expect(await rejection(() => crawler().crawl("https://www.bayut.com/", 10))).toMatchObject({ code: "url_portal" });
    routes.set("/robots.txt", { type: "text/plain", body: "User-agent: SabbaqBot\nDisallow: /" });
    expect(await rejection(() => crawler().crawl("https://site.test/", 10))).toMatchObject({ code: "robots_disallowed", retryable: false });
    expect(await rejection(() => crawler().crawl("https://down.test/", 10))).toMatchObject({ code: "url_fetch_failed", retryable: true });
    tenPageSite();
    routes.set("/", { type: "text/html", body: `<p>${"x".repeat(5000)}</p>` });
    expect(await rejection(() => crawler({ maxBytes: 1000 }).crawl("https://site.test/", 10))).toMatchObject({ code: "url_fetch_failed" });
    routes.set("/", { status: 404, type: "text/html", body: "gone" });
    expect(await rejection(() => crawler().crawl("https://site.test/", 10))).toMatchObject({ code: "url_http_status", retryable: false });
  });
});

describe("website source", () => {
  it("the 10-page fixture becomes chunks, and a second crawl of the unchanged site does not re-embed", async () => {
    tenPageSite();
    const { db, ingest, calls, advance } = memory({ crawler: crawler(), lookup });
    const source = await ingest.saveWebsite("ws-1", { url: "site.test" });
    expect(source).toMatchObject({ kind: "url", status: "queued", title: "site.test", site: { url: "https://site.test/", pages: null } });
    expect(await ingest.process(source.id, "ws-1")).toMatchObject({ status: "ready" });
    expect(db.chunks.length).toBeGreaterThanOrEqual(1);
    const indexed = db.chunks.map((chunk) => chunk.text).join("\n");
    expect(indexed).toContain("Details about service number 9");
    expect(indexed).not.toContain("Should never be crawled");
    expect((await ingest.list("ws-1"))[0]).toMatchObject({ status: "ready", site: { pages: 10, warning: null } });
    const embedCalls = calls.length;
    const firstSync = db.sources[0]!.syncedAt as Date;

    advance(RECRAWL_AFTER_MS + 1000);
    expect(await ingest.sweep()).toEqual([{ sourceId: source.id, workspaceId: "ws-1" }]);
    expect(await ingest.process(source.id, "ws-1")).toEqual({ status: "skipped", reason: "unchanged" });
    expect(calls.length).toBe(embedCalls);
    expect((db.sources[0]!.syncedAt as Date).getTime()).toBeGreaterThan(firstSync.getTime());
    expect(await ingest.sweep()).toEqual([]);

    routes.set("/page-5", page("Service 5", "Viewing hours are now 9am to 9pm every day."));
    await ingest.saveWebsite("ws-1", { url: "https://site.test/" });
    expect(await ingest.process(source.id, "ws-1")).toMatchObject({ status: "ready", embedded: 1 });
    expect(db.chunks.map((chunk) => chunk.text).join("\n")).toContain("Viewing hours are now 9am to 9pm");
  });

  it("one website per workspace: a new address replaces the old one; portals, private hosts, and the source cap are refused", async () => {
    process.env.PRODUCT_MODE = "1";
    tenPageSite();
    const { db, ingest } = memory({ crawler: crawler(), lookup });
    const first = await ingest.saveWebsite("ws-1", { url: "https://site.test/" });
    await ingest.process(first.id, "ws-1");
    db.sources[0]!.contentHash = "previous";
    const replaced = await ingest.saveWebsite("ws-1", { url: "https://www.gulfhomes.ae/about" });
    expect(replaced.id).toBe(first.id);
    expect(replaced).toMatchObject({ status: "queued", title: "gulfhomes.ae", site: { url: "https://www.gulfhomes.ae/about" } });
    expect(db.sources.filter((row) => row.kind === "url")).toHaveLength(1);
    expect(db.sources[0]!.contentHash).toBeNull();

    const portal = await rejection(() => ingest.saveWebsite("ws-1", { url: "https://www.bayut.com/companies/gulf-homes" }));
    expect((portal as BadRequestException).getResponse()).toMatchObject({ code: "url_portal", field: "url" });
    expect(((await rejection(() => ingest.saveWebsite("ws-1", { url: "https://internal.test/" }))) as BadRequestException).getResponse()).toMatchObject({ code: "url_blocked" });
    expect(((await rejection(() => ingest.saveWebsite("ws-1", { url: "https://down.test/" }))) as BadRequestException).getResponse()).toMatchObject({ code: "url_fetch_failed" });

    for (let index = 0; index < 10; index += 1) await ingest.createNote("ws-2", { title: `Note ${index}`, text: "Short." });
    const capped = await rejection(() => ingest.saveWebsite("ws-2", { url: "https://site.test/" }));
    expect((capped as HttpException).getStatus()).toBe(402);
    expect((capped as HttpException).getResponse()).toMatchObject({ code: "plan_limit", field: "sources" });
  });

  it("the trial crawl cap stops at 20 pages with a warning, and a robots block ends in a lasting error", async () => {
    process.env.PRODUCT_MODE = "1";
    routes.clear();
    const many = Array.from({ length: 30 }, (_, index) => `/p${index}`);
    routes.set("/", page("Home", "Home page text for the brokerage.", many));
    many.forEach((path, index) => routes.set(path, page(`Page ${index}`, `Unique text for page ${index}.`)));
    const { db, ingest } = memory({ crawler: crawler(), lookup });
    const source = await ingest.saveWebsite("ws-1", { url: "https://site.test/" });
    expect(await ingest.process(source.id, "ws-1")).toMatchObject({ status: "ready" });
    expect((await ingest.list("ws-1"))[0]).toMatchObject({ site: { pages: 20, warning: "page_cap" } });

    routes.set("/robots.txt", { type: "text/plain", body: "User-agent: *\nDisallow: /" });
    await ingest.saveWebsite("ws-1", { url: "https://site.test/" });
    expect(await ingest.process(source.id, "ws-1")).toEqual({ status: "error", code: "robots_disallowed", retryInSeconds: null });
    expect(db.chunks.length).toBeGreaterThan(0);
  });

  it("a crawl over the passage cap keeps the first passages and marks the source partial", async () => {
    process.env.PRODUCT_MODE = "1";
    tenPageSite();
    const { db, ingest, advance } = memory({ crawler: crawler(), lookup });
    const source = await ingest.saveWebsite("ws-1", { url: "https://site.test/" });
    db.documents.push({ id: "doc-other", sourceId: "src-other", workspaceId: "ws-1", active: true });
    for (let index = 0; index < 499; index += 1) {
      db.chunks.push({ id: `chunk-${index}`, documentId: "doc-other", workspaceId: "ws-1", contentHash: `hash-${index}` });
    }
    const outcome = await ingest.process(source.id, "ws-1");
    const kept = db.chunks.filter((chunk) => chunk.documentId !== "doc-other").length;
    expect(outcome.status).toBe("partial");
    if (outcome.status !== "partial") return;
    expect(kept).toBeGreaterThan(0);
    expect(outcome.chunks).toBe(kept);
    const total = Number(outcome.message.match(/of (\d+) passages/)?.[1]);
    expect(total).toBeGreaterThan(kept);
    expect(outcome.message).toBe(passageCapMessage(kept, total, 500));
    expect(db.sources[0]).toMatchObject({ status: "partial", error: outcome.message });
    expect(db.chunks).toHaveLength(499 + kept);
    advance(RECRAWL_AFTER_MS + 1000);
    expect(await ingest.sweep()).toEqual([{ sourceId: source.id, workspaceId: "ws-1" }]);
  });

  it("the crawl text has one heading per page in URL order", () => {
    expect(crawlText([{ url: "https://a.test/", title: "Home", text: "Hello." }, { url: "https://a.test/b", title: " About\nus ", text: "We sell." }])).toBe("# Home\n\nHello.\n\n# About us\n\nWe sell.");
  });
});
