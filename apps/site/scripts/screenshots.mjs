import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import sharp from "sharp";

const base = process.env.SHOT_BASE || "http://127.0.0.1:3002";
const out = process.env.SHOT_OUT || "/opt/cursor/artifacts/site-screens";
const mockups = process.env.SHOT_MOCKUPS || "/tmp/sabbaq-kit/sabbaq-site-kit/brand/final/landing/mockups";

async function ready(page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
}

async function sideBySide(leftPath, rightPath, dest, width) {
  const left = await sharp(leftPath).resize({ width }).png().toBuffer();
  const leftMeta = await sharp(left).metadata();
  const right = await sharp(rightPath).resize({ width }).png().toBuffer();
  const rightMeta = await sharp(right).metadata();
  const height = Math.max(leftMeta.height ?? 0, rightMeta.height ?? 0);
  await sharp({
    create: { width: width * 2, height, channels: 4, background: { r: 11, g: 12, b: 14, alpha: 1 } },
  })
    .composite([
      { input: left, left: 0, top: 0 },
      { input: right, left: width, top: 0 },
    ])
    .png()
    .toFile(dest);
}

const browser = await chromium.launch({ channel: "chrome", args: ["--no-sandbox"] });
await mkdir(out, { recursive: true });

async function full(locale, width, name, reduced = true) {
  const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : width === 768 ? 1024 : 900 }, reducedMotion: reduced ? "reduce" : "no-preference" });
  const hits = [];
  page.on("request", (request) => {
    if (/youtube|ytimg|googlevideo/.test(request.url())) hits.push(request.url());
  });
  await page.goto(`${base}/${locale}`, { waitUntil: "networkidle" });
  await ready(page);
  if (hits.length) throw new Error(`YouTube requested before interaction on /${locale}: ${hits.join(" ")}`);
  await page.screenshot({ path: `${out}/${name}`, fullPage: true });
  await page.close();
}

await full("en", 1440, "site_en_desktop-1440_full.png");
await full("ar", 1440, "site_ar_desktop-1440_full.png");
await full("en", 390, "site_en_mobile-390_full.png");
await full("ar", 390, "site_ar_mobile-390_full.png");
await full("en", 768, "site_en_tablet-768_full.png");
await full("ar", 768, "site_ar_tablet-768_full.png");

for (const locale of ["en", "ar"]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await page.goto(`${base}/${locale}`, { waitUntil: "networkidle" });
  await ready(page);
  await page.screenshot({ path: `${out}/site_${locale}_atf_1440x900.png` });
  await page.close();
}

{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    window.__sabbaqHold = "typing";
  });
  await page.goto(`${base}/en`, { waitUntil: "networkidle" });
  await ready(page);
  await page.locator(".typing-pill").first().waitFor({ state: "visible", timeout: 8000 });
  await page.locator(".hero").screenshot({ path: `${out}/site_en_hero_typing_1440.png` });
  await page.close();
}

{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const early = [];
  let armed = true;
  page.on("request", (request) => {
    if (armed && /youtube|ytimg|googlevideo/.test(request.url())) early.push(request.url());
  });
  await page.goto(`${base}/en`, { waitUntil: "networkidle" });
  await ready(page);
  if (early.length) throw new Error(`YouTube requested before click: ${early.join(" ")}`);
  armed = false;
  await page.locator("#demo button.player").click();
  await page.locator("#demo iframe").waitFor({ state: "visible" });
  const src = await page.locator("#demo iframe").getAttribute("src");
  if (!src?.includes("4TG__7X-3-k") || !src.includes("youtube-nocookie.com")) throw new Error(`Unexpected iframe ${src}`);
  await page.locator("#demo").screenshot({ path: `${out}/site_en_video-playing_1440.png` });
  await page.close();
}

for (const locale of ["en", "ar"]) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  await page.goto(`${base}/${locale}`, { waitUntil: "networkidle" });
  await ready(page);
  const phone = page.locator("#rq-phone");
  if ((await phone.getAttribute("dir")) !== "ltr") throw new Error(`phone dir on /${locale}`);
  await page.locator("#request button[type=submit]").click({ force: true });
  await page.locator(".summary").waitFor();
  await page.locator("#book").screenshot({ path: `${out}/site_${locale}_form-errors_390.png` });
  const html = await page.content();
  for (const banned of ["971XXXXXXXXX", "CALENDAR-PLACEHOLDER", "getsabbaq.com", "wa.me"]) {
    if (html.includes(banned)) throw new Error(`${banned} found on /${locale}`);
  }
  await page.close();
}

{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await page.goto(`${base}/en`, { waitUntil: "networkidle" });
  await ready(page);
  await page.screenshot({ path: `${out}/site_en_placeholder-banner_1440.png` });
  await page.close();
}

async function success(locale) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  await page.goto(`${base}/${locale}`, { waitUntil: "networkidle" });
  await ready(page);
  const disabled = await page.locator("#request button[type=submit]").getAttribute("aria-disabled");
  if (disabled === "true") {
    console.log(`skip success /${locale}: form is not connected`);
    await page.close();
    return;
  }
  await page.route("**/v1/public/demo-request", (route) =>
    route.fulfill({ status: 201, contentType: "application/json", body: '{"ok":true,"saved":true}' }),
  );
  await page.locator("#rq-name").fill(locale === "ar" ? "ليلى حسن" : "Layla Hassan");
  await page.locator("#rq-brokerage").fill(locale === "ar" ? "بالم كريست" : "Palm Crest");
  await page.locator("#rq-phone").fill("050 123 4567");
  await page.locator('input[value="11-30"]').check();
  await page.locator("#request button[type=submit]").click();
  await page.locator(".done h3").waitFor();
  await page.locator("#book").screenshot({ path: `${out}/site_${locale}_form-success_390.png` });
  await page.close();
}

await success("en");
await success("ar");

await sideBySide(`${mockups}/desktop-1440_en.png`, `${out}/site_en_desktop-1440_full.png`, `${out}/compare_en_1440.png`, 720);
await sideBySide(`${mockups}/desktop-1440_ar-rtl.png`, `${out}/site_ar_desktop-1440_full.png`, `${out}/compare_ar_1440.png`, 720);
await sideBySide(`${mockups}/mobile-390_en.png`, `${out}/site_en_mobile-390_full.png`, `${out}/compare_en_390.png`, 390);
await sideBySide(`${mockups}/mobile-390_ar-rtl.png`, `${out}/site_ar_mobile-390_full.png`, `${out}/compare_ar_390.png`, 390);

await browser.close();
console.log("screenshots written to", out);
