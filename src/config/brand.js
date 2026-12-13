export const BRAND_CONFIG = Object.freeze({
  applicationDisplayName: "Code 3 TCG",
  shortName: "Code 3 TCG",
  businessDisplayName: "",
  legalBusinessDisplayName: "",
  tagline: "",
  searchDescription: "Track your trading card collection, inventory and prices with Code 3 TCG. Find and share local restock reports.",
  publicAppUrl: "https://code3tcg.app/",
  searchAlternateName: "Code3TCG",
  monogram: "",
  primaryAccent: "#7A0F1E",
  secondaryAccent: "#4B1B6B",
  logoReference: "/assets/brand-system/artwork/code3-emblem-icon.png",
  wordmarkReference: "/assets/brand-system/artwork/code3-wordmark.png",
  wordmarkOnDarkReference: "/assets/brand-system/artwork/code3-wordmark-on-dark.png",
  bannerReference: "/assets/brand-system/artwork/code3-banner.png",
  // Scaled copies of the artwork above for the app's own screens (scripts/export-code3-display-artwork.mjs).
  // They show at 40-48 px and about 240 px, so the full-size files only slowed every start.
  logoDisplayReference: "/assets/brand-system/display/v1/code3-emblem-256.png",
  wordmarkDisplayReference: "/assets/brand-system/display/v1/code3-wordmark-760.png",
  wordmarkOnDarkDisplayReference: "/assets/brand-system/display/v1/code3-wordmark-on-dark-760.png",
  faviconReference: "/assets/brand-system/icons/v1/favicon-32.png",
  appleTouchIconReference: "/assets/brand-system/icons/v1/apple-touch-icon.png",
  // Versioned install exports let browsers discover the new home-screen artwork.
  // Keep the supplied artwork above separate from these resized files.
  pwaIcon192Reference: "/assets/brand-system/icons/v1/icon-192.png",
  pwaIcon512Reference: "/assets/brand-system/icons/v1/icon-512.png",
  pwaMaskableIconReference: "/assets/brand-system/icons/v1/icon-maskable-512.png",
  iconSize: 1254,
  pwaBackgroundColor: "#FBF4E6",
  accessibleLogoText: "Code 3 TCG",
  pwaName: "Code 3 TCG",
  pwaShortName: "Code 3 TCG",
  browserTitleTemplate: "Code 3 TCG — {pageTitle}",
  supportEmailPlaceholder: "support@example.invalid",
  defaultSocialHandle: "",
  defaultCurrency: "USD",
  defaultTimeZone: "America/New_York",
});

export function formatBrandText(value = "") {
  return String(value ?? "").replace(/\b(?:ember[\s-]*(?:(?:&(?:amp;)?|and|\/)[\s-]*)?tide|E\s*&(?:amp;)?\s*T)(?:[\s-]+TCG)?\b/gi, BRAND_CONFIG.applicationDisplayName);
}

export function formatBrowserTitle(pageTitle = "") {
  const title = String(pageTitle || "").trim();
  if (!title) return BRAND_CONFIG.applicationDisplayName;
  if (BRAND_CONFIG.browserTitleTemplate.includes("{pageTitle}")) {
    return BRAND_CONFIG.browserTitleTemplate.replaceAll("{pageTitle}", title);
  }
  return BRAND_CONFIG.browserTitleTemplate.replace("%s", title);
}

export function applyBrandDocumentMetadata(pageTitle = "") {
  if (typeof document === "undefined") return;
  document.title = formatBrowserTitle(pageTitle);
  document.documentElement.style.setProperty("--brand-primary", BRAND_CONFIG.primaryAccent);
  document.documentElement.style.setProperty("--brand-secondary", BRAND_CONFIG.secondaryAccent);
  const appName = document.querySelector('meta[name="application-name"]');
  if (appName) appName.setAttribute("content", BRAND_CONFIG.applicationDisplayName);
  const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (appleTitle) appleTitle.setAttribute("content", BRAND_CONFIG.pwaShortName || BRAND_CONFIG.shortName);
}
