import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { BRAND_CONFIG } from "./src/config/brand.js";
import { setCatalogPlugin } from "./build/setCatalogPlugin.mjs";

const brandReplacements = {
  __BRAND_NAME__: BRAND_CONFIG.applicationDisplayName,
  __BRAND_SHORT_NAME__: BRAND_CONFIG.shortName,
  __BRAND_PWA_NAME__: BRAND_CONFIG.pwaName,
  __BRAND_PWA_SHORT_NAME__: BRAND_CONFIG.pwaShortName || BRAND_CONFIG.shortName,
  __BRAND_ACCESSIBLE_LOGO_TEXT__: BRAND_CONFIG.accessibleLogoText || BRAND_CONFIG.applicationDisplayName,
  __BRAND_TAGLINE__: BRAND_CONFIG.tagline,
  __BRAND_SEARCH_DESCRIPTION__: BRAND_CONFIG.searchDescription,
  __BRAND_SOCIAL_IMAGE__: new URL(BRAND_CONFIG.pwaIcon512Reference, BRAND_CONFIG.publicAppUrl).href,
  __BRAND_SITE_JSONLD__: JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: BRAND_CONFIG.applicationDisplayName,
    alternateName: BRAND_CONFIG.searchAlternateName,
    url: BRAND_CONFIG.publicAppUrl,
  }).replaceAll("<", "\\u003c"),
  __BRAND_ACCENT__: BRAND_CONFIG.primaryAccent,
  // The loading screen, offline page and offline shell show the emblem at 48 px: use the scaled copy.
  __BRAND_LOGO__: BRAND_CONFIG.logoDisplayReference,
  __BRAND_FAVICON__: BRAND_CONFIG.faviconReference,
  __BRAND_APPLE_TOUCH_ICON__: BRAND_CONFIG.appleTouchIconReference,
  __BRAND_ICON_SIZES__: `${BRAND_CONFIG.iconSize}x${BRAND_CONFIG.iconSize}`,
  __BRAND_PWA_ICON_192__: BRAND_CONFIG.pwaIcon192Reference,
  __BRAND_PWA_ICON_512__: BRAND_CONFIG.pwaIcon512Reference,
  __BRAND_PWA_MASKABLE_ICON__: BRAND_CONFIG.pwaMaskableIconReference,
  __BRAND_PWA_BACKGROUND__: BRAND_CONFIG.pwaBackgroundColor,
  __BRAND_MONOGRAM__: BRAND_CONFIG.monogram,
};

function applyBrandReplacements(source = "") {
  return Object.entries(brandReplacements).reduce((output, [token, value]) => output.replaceAll(token, value), String(source));
}

function brandMetadataPlugin() {
  return {
    name: "business-hub-brand-metadata",
    transformIndexHtml: {
      // Resolve root-relative artwork before Vite normalizes HTML asset URLs.
      // Resolving the placeholder afterward can turn /__BRAND_LOGO__ into
      // //assets/... in development, which points at an unrelated hostname.
      order: "pre",
      handler: applyBrandReplacements,
    },
    configureServer(server) {
      server.middlewares.use("/manifest.webmanifest", (_request, response) => {
        response.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
        response.end(applyBrandReplacements(readFileSync(new URL("./public/manifest.webmanifest", import.meta.url), "utf8")));
      });
    },
    generateBundle(_options, bundle) {
      const manifest = bundle["manifest.webmanifest"];
      if (manifest?.type === "asset") manifest.source = applyBrandReplacements(manifest.source);
    },
    writeBundle(outputOptions) {
      const outputDirectory = resolve(process.cwd(), outputOptions.dir || "dist");
      for (const fileName of ["manifest.webmanifest", "offline.html", "sw.js"]) {
        const filePath = resolve(outputDirectory, fileName);
        if (existsSync(filePath)) writeFileSync(filePath, applyBrandReplacements(readFileSync(filePath, "utf8")));
      }
    },
  };
}

const appVersion = [
  process.env.VERCEL_DEPLOYMENT_ID,
  process.env.VERCEL_GIT_COMMIT_SHA,
  process.env.npm_package_version,
  new Date().toISOString(),
].filter(Boolean).join("-");

function appVersionPlugin() {
  return {
    name: "code3-tcg-app-version",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "app-version.json",
        source: JSON.stringify({
          app: "code3-tcg",
          version: appVersion,
          builtAt: new Date().toISOString(),
        }, null, 2),
      });
    },
  };
}

// Speed (Nov 29 2026): productInspectionFaces.json keeps the research behind each product photo
// (where it came from, checksums of originals, review notes). The app reads none of these fields,
// yet every start downloaded and parsed them. The shipped copy leaves them out; the file in
// src/data and the scripts that check it are unchanged. Remove a name here before reading it in app code.
const INSPECTION_RESEARCH_FIELDS = new Set([
  "aliasEvidence", "barcodeSourcePages", "dimensionEvidence", "dimensionsEvidence", "dimensionsSource",
  "galleryAspectEvidence", "identityEvidence", "optimization", "optimizedAt", "optimizedDimensions",
  "orientationEvidence", "orientationReviewPending", "orientationSources", "originalDimensions",
  "originalSha256", "packagingIdentifiers", "photoNotes", "qualityNotes", "qualityReview",
  "sourceContentType", "sourceImage", "sourcePixelDimensions", "sourceRequestHeaders", "verificationNotes",
]);
function shippedInspectionFacesPlugin() {
  const drop = (value) => Array.isArray(value) ? value.map(drop)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).filter(([key]) => !INSPECTION_RESEARCH_FIELDS.has(key)).map(([key, entry]) => [key, drop(entry)]))
      : value;
  return {
    name: "code3-shipped-inspection-faces",
    enforce: "pre",
    transform: {
      filter: { id: /productInspectionFaces\.json(?:\?.*)?$/ },
      handler(code, id) {
        if (!id.replace(/\\/g, "/").split("?")[0].endsWith("/src/data/productInspectionFaces.json")) return null;
        return { code: JSON.stringify(drop(JSON.parse(code))), map: null };
      },
    },
  };
}

function emberManualChunks(id) {
  const normalizedId = id.replace(/\\/g, "/");

  if (normalizedId.includes("node_modules")) {
    // Exact packages only: "/react" also matched @sentry/react, which pulled crash reporting
    // (all of @sentry/*) into the chunk every start waits for. Sentry loads on its own now.
    if (/\/node_modules\/(react|react-dom|scheduler)\//.test(normalizedId)) {
      return "react-vendor";
    }
    if (normalizedId.includes("/@sentry/")) return "sentry-vendor";
    if (normalizedId.includes("/@supabase/")) return "supabase-vendor";
    if (normalizedId.includes("/@zxing/")) return "scanner-vendor";
    // Receipt PDFs only: keep pdf.js out of the shared vendor chunk so it loads on demand.
    // Speed (Nov 29 2026): no named group for it. A named group also takes in what its modules
    // import, and pdf.js's own lazy import pulled in the helper behind every lazy import, so every
    // start downloaded pdf.js (148 KB compressed) for that helper. Left alone, pdf.js still gets
    // its own chunk, loaded only when a receipt PDF is read.
    if (normalizedId.includes("/pdfjs-dist/")) return undefined;
    // The restock map's sharp base map only (Nov 28 2026): MapLibre loads when that map opens, not with the app.
    if (normalizedId.includes("/maplibre-gl/")) return "map-vendor";
    return "vendor";
  }

  if (normalizedId.includes("/src/data/pokemonProductCatalog") ||
      normalizedId.includes("/src/data/generated/sealedProducts") ||
      normalizedId.includes("/src/data/generated/catalogRecoveryProducts")) {
    return "catalog-seed";
  }

  if (normalizedId.includes("/src/data/generated/virginiaStores")) return "store-directory";

  // Keep reviewed identifier evidence independently cacheable as the catalog
  // grows; UI-only releases should not rebundle it into the app shell.
  if (normalizedId.includes("/src/data/catalogBarcodeEvidence.mjs")) return "catalog-barcode-evidence";

  if (normalizedId.includes("/src/data/generated/releaseCalendar") ||
      normalizedId.includes("/src/data/generated/dropCalendarSeed") ||
      normalizedId.includes("/src/data/generated/calendarSyncStatus")) {
    return "calendar-data";
  }

  return undefined;
}

export default defineConfig({
  // Match resolved module paths when Windows opens the workspace through a junction.
  root: realpathSync(process.cwd()),
  define: {
    "import.meta.env.VITE_SENTRY_DSN": JSON.stringify(process.env.VITE_SENTRY_DSN || process.env.SENTRY_DSN || ""),
    __EMBER_TIDE_APP_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [shippedInspectionFacesPlugin(), react(), brandMetadataPlugin(), appVersionPlugin(), setCatalogPlugin()],
  server: {
    watch: {
      ignored: [
        "**/artifacts/**",
        "**/backend/**",
        "**/copy/**",
        "**/design/**",
        "**/dist/**",
        "**/docs/**",
        "**/mock-data/**",
        "**/pokemon_market_ingestion_kit/**",
        "**/seeds/**",
        "**/supabase/**",
        "**/.vercel/**",
      ],
    },
  },
  build: {
    modulePreload: {
      resolveDependencies(_filename, deps) {
        return deps.filter((dep) => ![
          "catalog-seed",
          "store-directory",
          "scanner-vendor",
          "pdf-vendor",
        ].some((chunkName) => dep.includes(chunkName)));
      },
    },
    rollupOptions: {
      input: {
        main: "index.html",
        screenSet: "screen-set.html",
      },
      output: {
        manualChunks: emberManualChunks,
      },
    },
  },
});
