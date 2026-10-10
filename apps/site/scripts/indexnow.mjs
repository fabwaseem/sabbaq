import { pathToFileURL } from "node:url";
import path from "node:path";

const HOST = "getsabbaq.com";

export function urlsFromSitemap(xml) {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1].trim()).filter(Boolean);
}

export function indexNowBody(urls, key = process.env.INDEXNOW_KEY ?? "") {
  return {
    host: HOST,
    key,
    keyLocation: `https://${HOST}/${key}.txt`,
    urlList: urls,
  };
}

async function main() {
  const sitemap = await fetch(`https://${HOST}/sitemap.xml`);
  if (!sitemap.ok) {
    console.error(`sitemap ${sitemap.status}`);
    process.exit(1);
  }
  const urls = urlsFromSitemap(await sitemap.text());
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
    body: JSON.stringify(indexNowBody(urls, key)),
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
