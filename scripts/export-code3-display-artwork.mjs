import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { BRAND_CONFIG } from "../src/config/brand.js";

// Speed (Nov 29 2026): smaller copies of the approved emblem and wordmarks for the app's own
// screens. The originals are 1254 px and 2172 px wide (1.9 MB and 0.9 MB) but show at 40-48 px
// and about 240 px, so every start spent its first seconds on 4G downloading them.
// Each copy is the unchanged artwork scaled down whole: no redrawing, recoloring or cropping.
// The originals stay in place for install icons, sharing and print.
// Run --check to compare checked-in copies with a fresh export.
const root = fileURLToPath(new URL("../", import.meta.url));
const verifyOnly = process.argv.includes("--check");
const copies = [
  { from: BRAND_CONFIG.logoReference, to: BRAND_CONFIG.logoDisplayReference, width: 1254, height: 1254, scale: 1 / 4.898 },
  { from: BRAND_CONFIG.wordmarkReference, to: BRAND_CONFIG.wordmarkDisplayReference, width: 2172, height: 724, scale: 0.35 },
  { from: BRAND_CONFIG.wordmarkOnDarkReference, to: BRAND_CONFIG.wordmarkOnDarkDisplayReference, width: 2172, height: 724, scale: 0.35 },
];

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.route("**/*", route => route.abort());
  for (const copy of copies) {
    const source = readFileSync(resolve(root, `public${copy.from}`));
    const result = await page.evaluate(async ({ dataUrl, copy }) => {
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      if (image.naturalWidth !== copy.width || image.naturalHeight !== copy.height) throw new Error(`Unexpected source dimensions ${image.naturalWidth}x${image.naturalHeight}`);
      const target = { width: Math.round(copy.width * copy.scale), height: Math.round(copy.height * copy.scale) };
      // Halve in steps, then draw the final size, so fine lines stay smooth.
      let current = image, width = copy.width, height = copy.height;
      while (width / 2 >= target.width) {
        const step = document.createElement("canvas");
        step.width = width = Math.round(width / 2); step.height = height = Math.round(height / 2);
        const context = step.getContext("2d");
        context.imageSmoothingEnabled = true; context.imageSmoothingQuality = "high";
        context.drawImage(current, 0, 0, width, height);
        current = step;
      }
      const canvas = document.createElement("canvas");
      canvas.width = target.width; canvas.height = target.height;
      const context = canvas.getContext("2d");
      context.imageSmoothingEnabled = true; context.imageSmoothingQuality = "high";
      context.drawImage(current, 0, 0, target.width, target.height);
      return { png: canvas.toDataURL("image/png").split(",")[1], ...target };
    }, { dataUrl: `data:image/png;base64,${source.toString("base64")}`, copy });
    const bytes = Buffer.from(result.png, "base64");
    const file = resolve(root, `public${copy.to}`);
    if (verifyOnly) assert.deepEqual(readFileSync(file), bytes, `${copy.to} must be a scaled copy of ${copy.from}`);
    else { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, bytes); }
    console.log(`${verifyOnly ? "Verified" : "Exported"} ${copy.to}: ${result.width}x${result.height}, ${Math.round(bytes.length / 1024)} KB (original ${Math.round(source.length / 1024)} KB)`);
  }
} finally {
  await browser.close();
}
