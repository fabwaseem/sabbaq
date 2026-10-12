import { pathToFileURL } from "node:url";
import path from "node:path";

const PRODUCTION_HOST = "getsabbaq.com";
const DEFAULT_SITEMAP = `https://${PRODUCTION_HOST}/sitemap.xml`;

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

const REJECTED = /[\s"'`<>]/;

export function decodeXmlEntities(value) {
  return value.replace(/&(#(?:x[0-9a-fA-F]+|\d+)|[a-zA-Z]+);/g, (entity, body) => {
    if (body[0] !== "#") return Object.hasOwn(NAMED_ENTITIES, body) ? NAMED_ENTITIES[body] : entity;
    const code = body[1] === "x" || body[1] === "X" ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
    if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return entity;
    return String.fromCodePoint(code);
  });
}

export function acceptIndexNowUrl(value, host) {
  if (!value || REJECTED.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === host;
  } catch {
    return false;
  }
}

/** `<loc>` values only. Junk, the wrong host, and duplicates are logged and dropped. */
export function urlsFromSitemap(xml, host = PRODUCTION_HOST) {
  const seen = new Set();
  const kept = [];
  for (const match of String(xml).matchAll(/<loc>(.*?)<\/loc>/gs)) {
    const value = decodeXmlEntities(match[1]).trim();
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

/** Production submits only. SITE_INDEXING=false or any other host skips the POST. */
export function indexNowAllowed(host, siteIndexing = process.env.SITE_INDEXING) {
  return host === PRODUCTION_HOST && siteIndexing !== "false";
}

export function indexNowBody(urls, key = process.env.INDEXNOW_KEY ?? "", host = PRODUCTION_HOST) {
  return {
    host,
    key,
    keyLocation: `https://${host}/${key}.txt`,
    urlList: urls,
  };
}

function readArg(argv, name) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === name) return argv[i + 1] ?? "";
    if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
  }
  return "";
}

/**
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} [env]
 */
export function indexNowArgs(argv, env = process.env) {
  const explicit = readArg(argv, "--sitemap") || env.SITEMAP_URL || env.INDEXNOW_SITEMAP_URL || "";
  let sitemapUrl = DEFAULT_SITEMAP;
  if (explicit) sitemapUrl = new URL(explicit).href;
  else if (env.NEXT_PUBLIC_SITE_URL) sitemapUrl = new URL("/sitemap.xml", new URL(env.NEXT_PUBLIC_SITE_URL).origin).href;
  return {
    dryRun: argv.includes("--dry-run"),
    sitemapUrl,
    host: new URL(sitemapUrl).hostname,
  };
}

async function main() {
  const args = indexNowArgs(process.argv.slice(2));
  const sitemap = await fetch(args.sitemapUrl);
  if (!sitemap.ok) {
    console.error(`sitemap ${sitemap.status}`);
    process.exit(1);
  }
  const urls = urlsFromSitemap(await sitemap.text(), args.host);
  if (args.dryRun) {
    for (const url of urls) console.log(url);
    console.log(`dry-run ${urls.length} urls`);
    return;
  }
  if (!indexNowAllowed(args.host)) {
    console.error(`indexnow: skip submit (host=${args.host}, SITE_INDEXING=${process.env.SITE_INDEXING ?? ""})`);
    return;
  }
  if (!urls.length) {
    console.error("sitemap had no urls");
    process.exit(1);
  }
  const key = process.env.INDEXNOW_KEY?.trim() ?? "";
  if (!key) {
    console.error("INDEXNOW_KEY is unset");
    process.exit(1);
  }
  const posted = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify(indexNowBody(urls, key, args.host)),
  });
  const text = await posted.text();
  console.log(`${posted.status} ${urls.length} urls`);
  if (text) console.log(text);
  if (posted.status !== 200 && posted.status !== 202) process.exit(1);
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(path.resolve(entry)).href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
