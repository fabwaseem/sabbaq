import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import lighthouse from "lighthouse";
import desktopConfig from "lighthouse/core/config/desktop-config.js";

const { launch } = createRequire(createRequire(import.meta.url).resolve("lighthouse"))("chrome-launcher");

const base = process.env.LH_BASE || "http://127.0.0.1:3002";
const outDir = process.env.LH_OUT || "/opt/cursor/artifacts/lighthouse";
const paths = ["/en", "/ar"];

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

async function run(url, config) {
  const chrome = await launch({
    chromePath: process.env.CHROME_PATH || "/usr/local/bin/google-chrome",
    chromeFlags: ["--headless=new", "--no-sandbox", "--disable-gpu"],
  });
  try {
    const result = await lighthouse(url, { port: chrome.port, output: "json", logLevel: "error" }, config);
    const scores = {};
    const audits = {};
    for (const [key, cat] of Object.entries(result.lhr.categories)) {
      scores[key] = Math.round((cat.score ?? 0) * 100);
    }
    for (const id of ["largest-contentful-paint", "cumulative-layout-shift", "total-blocking-time"]) {
      audits[id] = result.lhr.audits[id]?.numericValue ?? null;
    }
    return { scores, audits, lhr: result.lhr };
  } finally {
    await chrome.kill();
  }
}

const rows = [];
await mkdir(outDir, { recursive: true });
for (const path of paths) {
  for (const preset of ["mobile", "desktop"]) {
    const samples = [];
    for (let i = 1; i <= 3; i++) {
      const result = await run(`${base}${path}`, preset === "desktop" ? desktopConfig : undefined);
      samples.push(result);
      const file = `${outDir}/${path.slice(1)}-${preset}-${i}.json`;
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify(result.lhr));
      console.log(path, preset, i, result.scores, result.audits);
    }
    const scoreKeys = Object.keys(samples[0].scores);
    const scores = {};
    for (const key of scoreKeys) scores[key] = median(samples.map((sample) => sample.scores[key]));
    const audits = {};
    for (const key of Object.keys(samples[0].audits)) audits[key] = median(samples.map((sample) => sample.audits[key] ?? 0));
    rows.push({ path, preset, scores, audits });
  }
}
await writeFile(`${outDir}/median.json`, JSON.stringify(rows, null, 2));
console.log(JSON.stringify(rows, null, 2));
