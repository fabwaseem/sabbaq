import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const content = path.resolve(siteRoot, "../../content/site");
const pub = path.join(siteRoot, "public");
const brand = path.join(pub, "brand");
mkdirSync(brand, { recursive: true });

for (const name of [
  "icon-192.png",
  "icon-512.png",
  "icon-192-maskable.png",
  "icon-512-maskable.png",
  "og-image.png",
  "og-image-ar.png",
]) {
  copyFileSync(path.join(content, "brand", name), path.join(pub, name));
}

for (const name of [
  "logo-en.svg",
  "logo-ar.svg",
  "sadu-band_dark.svg",
  "sabbaq_seal_transparent-dark.svg",
  "kufic-field_dark.svg",
]) {
  copyFileSync(path.join(content, "brand", name), path.join(brand, name));
}

copyFileSync(
  path.join(content, "042fe4d680815bf7b231d645f35f058b.txt"),
  path.join(pub, "042fe4d680815bf7b231d645f35f058b.txt"),
);
