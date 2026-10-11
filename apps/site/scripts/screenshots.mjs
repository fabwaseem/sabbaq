import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

const base = process.env.SCREENSHOT_BASE ?? "http://127.0.0.1:3456";
const out = process.env.SCREENSHOT_DIR ?? "/opt/cursor/artifacts/screenshots";
const widths = [390, 768, 1440];

function pathsFromSitemap(xml) {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)]
    .map((match) => new URL(match[1]).pathname)
    .filter((pathname, index, all) => all.indexOf(pathname) === index);
}

async function shoot(page, file) {
  await page.screenshot({ path: file, fullPage: true });
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  return overflow;
}

const browser = await chromium.launch({ args: ["--use-gl=angle"] });
const report = [];
await mkdir(out, { recursive: true });

const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
const paths = pathsFromSitemap(sitemap);
const extra = ["/robots.txt", "/llms.txt", "/042fe4d680815bf7b231d645f35f058b.txt"];

async function runSet(label, contextOptions, init) {
  const context = await browser.newContext(contextOptions);
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  for (const pathname of label === "pages" ? paths : ["/en", "/ar"]) {
    for (const width of label === "pages" ? widths : [1440]) {
      errors.length = 0;
      await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
      const response = await page.goto(`${base}${pathname}`, { waitUntil: "networkidle", timeout: 60000 });
      await page.waitForTimeout(400);
      const status = response?.status() ?? 0;
      const file = path.join(out, `${label}${pathname.replaceAll("/", "_") || "_"}-${width}.png`);
      const overflow = await shoot(page, file);
      const hydration = errors.filter((item) => /hydrat/i.test(item));
      report.push({ label, pathname, width, status, overflow, errors: [...errors], file });
      if (overflow > 1 || hydration.length || status >= 400) {
        console.log("FLAG", label, pathname, width, status, "overflow", overflow, errors.slice(0, 3));
      }
    }
  }
  await context.close();
}

await runSet("pages", { locale: "en-AE" });
await runSet(
  "reduced",
  { reducedMotion: "reduce" },
);
await runSet("webgl-off", {}, () => {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, attrs) {
    if (type === "webgl" || type === "webgl2" || type === "webgl2-compute") return null;
    return original.call(this, type, attrs);
  };
});

for (const pathname of extra) {
  const response = await fetch(`${base}${pathname}`);
  report.push({ label: "text", pathname, status: response.status, bytes: (await response.text()).length });
}

await writeFile(path.join(out, "report.json"), JSON.stringify(report, null, 2));
await browser.close();
const flags = report.filter((item) => item.overflow > 1 || item.status >= 400 || (item.errors && item.errors.length));
console.log(`shots ${report.filter((item) => item.file).length} flags ${flags.length}`);
