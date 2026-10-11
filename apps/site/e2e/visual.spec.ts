import { expect, test } from "@playwright/test";

const pages = [
  ["", "home"],
  ["/pricing", "pricing"],
  ["/how-it-works", "how-it-works"],
  ["/book", "book"],
] as const;

for (const locale of ["en", "ar"] as const) {
  for (const [path, name] of pages) {
    for (const width of [390, 1440] as const) {
      test(`${locale} ${name} ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/${locale}${path}`, { waitUntil: "domcontentloaded" });
        await page.evaluate(() => document.fonts.ready);
        await expect(page).toHaveScreenshot(`${locale}-${name}-${width}.png`, {
          fullPage: true,
          animations: "disabled",
          maxDiffPixelRatio: 0.01,
        });
      });
    }
  }
}
