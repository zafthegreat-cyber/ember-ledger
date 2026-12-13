import { FAMILY_PROGRAM_SHOWN } from "../config/nativeLaunchScope.js";
import { PRIVACY_PUBLISHER, PRIVACY_SECTIONS } from "../config/privacyPolicy.js";
import { canonicalStringify } from "../features/backup/canonicalJson.js";
import { projectSourceData } from "../features/backup/sourceProjection.js";

export const BETA_READINESS_STORAGE_KEY = "et-tcg-beta-readiness";

export const KIDS_PROGRAM_COPY =
  "Code 3 TCG's Kids Program helps families and young collectors access Pokemon products more fairly through giveaways, kid-focused packs, events, and occasional near-retail product opportunities when inventory allows.";

export const KIDS_PROGRAM_ANTI_RESALE_COPY =
  "Kids Program items are intended for children and families, not resale. Abuse of the program may result in removal from Kids Program access.";

export const BETA_MODE_COPY = "Beta mode - some features are still being improved.";

export const PRODUCT_PROMISE_COPY =
  "A smarter, safer collecting app for families, collectors, and sellers.";

export const PRODUCT_TAGLINES = {
  primary: "Protect the Spark. Follow the Tide.",
  secondary: "Collect smarter. Restocks fairly. Grow together.",
};

export const PRODUCT_GLOSSARY = [
  { key: "hearth", term: "Hearth", status: "Live", body: "Your home base for the next best action, setup progress, and calm daily guidance." },
  { key: "your_next_move", term: "Your Next Move", status: "Live", body: "The main Home recommendation. It should show one useful action, not every possible tool." },
  { key: "scout", term: "Restocks", status: "Live", body: "Store Signals for fair restock reports, nearby store context, and honest confidence labels." },
  { key: "vault", term: "Vault", status: "Live", body: "Your protected collection for owned, wanted, and set-progress records." },
  { key: "forge", term: "Business", status: "Live", body: "Seller Tools for inventory, sales, receipts, mileage, expenses, and year-end record support." },
  { key: "market_watch", term: "Market Watch", status: "Live", body: "Price lookup, watchlist, fair value checks, and freshness labels. It does not imply live checkout." },
  { key: "tidepool_community", term: "Community", status: "Live", body: "A family-safe community space for helpful posts, questions, events, and shop notes." },
  ...(FAMILY_PROGRAM_SHOWN ? [{ key: "spark", term: "The Spark", status: "Live", body: "Kids Program requests, safety rules, parent-managed family interest, and kid-friendly missions." }] : []),
  { key: "quick_add", term: "Quick Add", status: "Live", body: "Adaptive add hub for items, UPCs, receipts, restock reports, and manual entries." },
  { key: "admin_command_center", term: "Admin Command Center", status: "Protected", body: "Permission-safe admin tools for beta access, review queues, invites, and cleanup controls." },
  { key: "smart_setup", term: "Smart Setup", status: "Live", body: "First-login personalization that keeps irrelevant seller or admin tools out of the way." },
  { key: "ember_watch", term: "Watch Center", status: "Planned", body: "Alerts and watchlist center for watched products, restocks, favorite stores, reminders, and announcements." },
  { key: "ember_id", term: "Public Profile", status: "Planned", body: "Public profile label for username, contribution count, Restocks level, and permission-safe badges." },
  { key: "tide_score", term: "Trust Score", status: "Live label", body: "Report and store confidence language: Needs more reports, Based on recent reports, Community confirmed, Admin reviewed, Fresh, Aging, or Expired." },
  { key: "fair_price_badges", term: "Fair Price Badges", status: "Live label", body: "Market Watch price labels: Near Retail, Fair Price, High Price, Market Estimate, Source Unknown, or Needs Price Data." },
  { key: "partner_shops", term: "Partner Shops", status: "Future", body: "Family-friendly shop system with events, stock notes, and paid-placement labels only if sponsorship exists later." },
];

export const PRODUCT_ROADMAP_NOTES = [
  {
    key: "grade_assist",
    term: "Grade Assist",
    status: "Future",
    body: "Manual grade-readiness planning for condition checklists, centering notes, value comparisons, and prep-before-you-send guidance. Any scan, AI, or photo-supported workflow needs reviewed backend support before it can be live.",
    caution: "Grade Assist is an estimate, not a guaranteed grade.",
  },
  {
    key: "set_mastery",
    term: "Set Mastery",
    status: "Future",
    body: "Set completion with owned and missing cards, variants, holo and reverse holo tracking, sealed products, card number sorting, and wishlist gaps.",
  },
  {
    key: "scan_anything",
    term: "Scan Anything",
    status: "Future",
    body: "A scan-first add system for cards, sealed products, UPCs, slabs, binders, and later receipts. No OCR or AI extraction is promised until it is supported.",
  },
  {
    key: "ember_watch",
    term: "Watch Center",
    status: "Future",
    body: "A unified alert center for watched products, price drops, restock alerts, favorite stores, Set Mastery reminders, giveaways, and admin announcements.",
  },
  {
    key: "ember_id",
    term: "Public Profile",
    status: "Future",
    body: "A public profile label with username, Restocks level, contribution count, family-safe status, seller status, and protected admin/founder badges.",
  },
];

export const SIGNUP_NAME_HELPER =
  `Please use your real name. This helps us keep Code 3 TCG fair, especially for ${FAMILY_PROGRAM_SHOWN ? "Kids Program access, giveaways, and " : ""}community reports.`;

export const UPLOAD_SAFETY_WARNING =
  "Do not upload photos containing personal, financial, medical, or sensitive information.";

export const SUPPORT_EMAIL = PRIVACY_PUBLISHER.supportEmail;
export const PRODUCTION_APP_URL = "https://code3tcg.app";
export const BRAND_LEGAL_NOTICE =
  "© 2026 Anchor & Wing LLC DBA Code 3 TCG. All rights reserved.";
export const POKEMON_AFFILIATION_NOTICE =
  "Pokémon is a trademark of its respective owner. Code 3 TCG is not affiliated with or endorsed by The Pokémon Company, Nintendo, Game Freak, or Creatures.";

// Audit 2026-11-14: the required consent box also confirms age (Play target audience 13+, no age gate before).
export const SIGNUP_TERMS_TEXT = "I am 13 or older and I agree to the Terms of Use and Privacy Policy.";
export const SIGNUP_BETA_ACK_TEXT = "I understand Code 3 TCG is in development and features may change.";

export const BETA_ACCESS_MODES = ["open_beta", "invite_only", "waitlist"];
export const BETA_ACCESS_STATUSES = ["pending", "approved", "paused", "denied"];
export const DATA_REQUEST_TYPES = ["data_export", "account_deletion", "profile_correction", "privacy_question", "other"];

export const KIDS_PROGRAM_ACCESS_OPTIONS = [
  "giveaways",
  "kids packs",
  "retail/near-retail product opportunities",
  "events",
  "learning/trading days",
];

export const SPONSOR_PARTNERSHIP_TYPES = [
  "Donate product",
  "Sponsor kids packs",
  "Sponsor giveaway",
  "Host an event",
  "Become a card shop partner",
  "Offer retail/fair-access product",
  "Other",
];

export const BETA_FEEDBACK_TYPES = [
  "Bug",
  "UI issue",
  "Missing product",
  "Wrong catalog info",
  "Scanner problem",
  "Receipt problem",
  "Store report issue",
  "Forecast/prediction issue",
  ...(FAMILY_PROGRAM_SHOWN ? ["Kids Program question"] : []),
  "Feature request",
  "Other",
];

export const BETA_REVIEW_SECTIONS = [
  "Store Reports",
  "Guesses / Planner Inputs",
  "Forecast Flags",
  "Catalog Corrections",
  "Missing Product Submissions",
  "Kids Program Applications",
  "Data Requests",
  "User Management",
  "App Error Logs",
  "Suspicious Activity / Abuse Flags",
  "Sponsor Interest",
  "Beta Feedback",
];

export const TRUST_PAGE_CONTENT = [
  ...PRIVACY_SECTIONS,
  {
    key: "terms",
    title: "Terms of Use",
    body: "Use Code 3 TCG honestly. Do not abuse store reports, family programs, shared workspaces, or account access. No unauthorized scraping, automated purchasing, harassment, fraud, or unsafe marketplace conduct is permitted. Prices and community restock reports are estimates or observations, not guarantees. Review records before acting on them.",
  },
  ...(FAMILY_PROGRAM_SHOWN ? [{
    key: "kids_rules",
    title: "Kids Program Rules",
    body: `${KIDS_PROGRAM_COPY} ${KIDS_PROGRAM_ANTI_RESALE_COPY} We collect minimal child information and admins make all application decisions manually.`,
  }] : []),
  {
    key: "community",
    title: "Community Guidelines",
    body: "Keep reports factual, label guesses, share only information you have permission to share, meet safely, and report abusive behavior for review.",
  },
  {
    key: "acceptable_use",
    title: "Acceptable Use / Anti-Scalping Rules",
    body: "Do not use Code 3 TCG for auto-buying, checkout automation, unauthorized retailer scraping, shelf-clearing abuse, or resale abuse of family-focused programs.",
  },
  {
    key: "brand",
    title: "Brand / Trademark Notice",
    body: `${BRAND_LEGAL_NOTICE} ${POKEMON_AFFILIATION_NOTICE}`,
  },
  {
    key: "support",
    title: "Contact / Support",
    body: `${PRIVACY_PUBLISHER.legalName}. Contact ${SUPPORT_EMAIL} for privacy or account help. Do not email passwords or private backups.`,
  },
];

export const KNOWN_LIMITATIONS = [
  "Reading text from photos is still being built, so type details in when a scan misses.",
  "Photo lookup can miss a match; search by name or number instead.",
  "Grade Assist is an estimate, not a guaranteed grade.",
  "Market values may be incomplete or unavailable.",
  "Forecasts are estimates, not guarantees.",
  "Catalog may have missing products.",
  "Store data may be incomplete.",
  "Some reports/guesses may need admin review.",
  "Some features are still being tested.",
  "Receipt/photo upload features should not include sensitive information.",
];

export const AUTH_COPY_REVIEW = [
  {
    key: "confirmation",
    title: "Confirmation email",
    expected: "Account confirmation links should route to https://code3tcg.app.",
  },
  {
    key: "reset",
    title: "Reset password email",
    expected: "Password reset links should route to https://code3tcg.app/reset-password.",
  },
  {
    key: "signup_success",
    title: "Sign-up confirmation required",
    expected: "Check your email to confirm your account. After confirming, return here to log in.",
  },
  {
    key: "password_success",
    title: "Password reset success",
    expected: "Password updated. Please log in with your new password.",
  },
];

export const PRODUCTION_CONFIG_AUDIT = [
  "Supabase project ref: gxsfququorfczvhrkudl",
  "Production app URL: https://code3tcg.app",
  "Auth Site URL should be https://code3tcg.app",
  "Redirect URLs should include https://code3tcg.app, https://code3tcg.app/, and https://code3tcg.app/reset-password",
  "Local dev reset URLs may be included as secondary development redirects only.",
  "No development or old Vercel URL should be primary production auth redirect.",
  "Custom SMTP should send Code 3 TCG branded emails.",
  "Frontend environment variables must not expose service-role keys or secrets.",
  "Guest preview must not expose private data.",
  "Admin tools must stay hidden from Regular Mode and guests.",
];

export const DEFAULT_NOTIFICATION_SETTINGS = {
  confirmed_restocks: true,
  predicted_windows: true,
  community_guesses: true,
  favorite_stores: true,
  saved_products: true,
  family_friendly_shop_updates: true,
  ember_assist_admin_replies: true,
  business_forge_reminders: true,
  system_announcements: true,
  stock_alerts: true,
  restock_predictions: true,
  wishlist_matches: true,
  kids_program_updates: true,
  giveaways: true,
  receipt_review_reminders: true,
  inventory_value_changes: false,
  catalog_updates: false,
  workspace_invites: true,
  admin_review_alerts: false,
  email_enabled: true,
  sms_enabled: false,
  phone: "",
  quiet_hours_enabled: false,
  quiet_hours_start: "",
  quiet_hours_end: "",
};

export const BETA_READINESS_SECTIONS = [
  "Auth Status",
  "Inventory Status",
  "Mobile UI Status",
  "Admin Tools Status",
  "Core Feature Status",
  "Beta Feedback Status",
  "Known Blockers",
  "Launch Decision",
];

export const BETA_LAUNCH_STATES = [
  "Not ready",
  "Internal testing",
  "Ready for limited beta",
  "Ready for public beta",
];

export const DEFAULT_BETA_BLOCKERS = [
  { title: "Live Supabase Phase 2 migrations", severity: "blocking", owner: "Admin", status: "open", notes: "Apply and verify pending database foundations before wider beta." },
  { title: "Provider integrations deferred", severity: "medium", owner: "Product", status: "planned", notes: "SMS, billing, OCR providers, and market providers require separate approval." },
];

export const DEFAULT_MARKETING_MATERIALS = [
  { title: "Beta announcement", contentType: "social", platform: "Facebook/Instagram", status: "drafted", caption: "Code 3 TCG beta is opening soon for collectors, parents, sellers, and local restock scouts." },
  { title: "Parent-focused post", contentType: "social", platform: "Facebook", status: "drafted", caption: "Pokemon collecting should still be fun, fair, and family-friendly." },
  { title: "Card shop/sponsor post", contentType: "outreach", platform: "Email/DM", status: "idea", caption: "Partner with Code 3 TCG to support kid-friendly Pokemon access and fair local collecting." },
  { title: "Kids Program post", contentType: "social", platform: "Facebook/Instagram", status: "drafted", caption: KIDS_PROGRAM_COPY },
  { title: "Printable flyer", contentType: "flyer", platform: "Print", status: "needs_image", caption: "Bring Pokemon Collecting Back to Kids | https://code3tcg.app | support@code3tcg.com | QR placeholder" },
];

export const DEFAULT_ROADMAP_ITEMS = [
  { section: "Now", title: "Beta readiness foundations", status: "in_progress" },
  { section: "Next", title: "Live persistence verification", status: "planned" },
  { section: "Later", title: "Provider integrations after approval", status: "planned" },
  { section: "Do Not Build Yet", title: "Auto-buying, checkout automation, unauthorized scraping, SMS blasting, public child profiles, exact child birthdates, full ecommerce, sponsor payments, bank sync, tax filing, heavy 3D pipeline, marketplace auto-posting", status: "deferred" },
];

export const BETA_REF_CODES = [
  "flyer-beta",
  "flyer-cardshop",
  "flyer-kids-program",
  "flyer-sponsor",
  "event-table",
  "instagram-bio",
  "facebook-bio",
  "tiktok-bio",
];

export function createEmptyBetaReadinessData() {
  return {
    kidsApplications: [],
    sponsorInterest: [],
    dataRequests: [],
    userAdminNotes: [],
    appErrorLogs: [],
    notifications: [],
    notificationPreferences: DEFAULT_NOTIFICATION_SETTINGS,
    betaFeedback: [],
    auditLogs: [],
    readiness: {
      launchState: "Not ready",
      betaAccessMode: "open_beta",
      authCopyReviewed: false,
      productionConfigReviewed: false,
      blockers: DEFAULT_BETA_BLOCKERS,
      checklist: {
        backupsVerified: false,
        exportPathPlanned: true,
        adminRecoveryNotes: false,
        importRollbackStrategy: false,
        softDeletePlanned: true,
      },
    },
    marketingMaterials: DEFAULT_MARKETING_MATERIALS,
    roadmapItems: DEFAULT_ROADMAP_ITEMS,
    onboarding: {
      completedAt: "",
      dismissedAt: "",
      preferences: [],
      goals: [],
      manualChecklist: [],
      firstLoginSeen: false,
      smartSetup: {
        completedAt: "",
        dismissedAt: "",
        purposes: [],
        enabledToolsets: [],
        primaryMode: "not_sure",
        businessTools: "maybe_later",
        homeArea: "",
        favoriteStores: [],
        hiddenStores: [],
        hideIrrelevantStores: false,
        preferredRadius: "",
        recommendedPlanType: "",
      },
    },
  };
}

export function loadBetaReadinessData() {
  if (typeof localStorage === "undefined") return createEmptyBetaReadinessData();
  try {
    const parsed = JSON.parse(localStorage.getItem(BETA_READINESS_STORAGE_KEY) || "{}");
    return { ...createEmptyBetaReadinessData(), ...parsed };
  } catch {
    return createEmptyBetaReadinessData();
  }
}

export function saveBetaReadinessData(updater) {
  const current = loadBetaReadinessData();
  const businessContent = (value) => {
    const content = { ...projectSourceData("beta-readiness-records", value) };
    delete content.updatedAt;
    // Compare the same JSON values that this service persists, ignoring order.
    return canonicalStringify(JSON.parse(JSON.stringify(content)));
  };
  const originalContent = businessContent(current);
  const hadTimestamp = Object.hasOwn(current, "updatedAt");
  const originalTimestamp = current.updatedAt;
  const next = typeof updater === "function" ? updater(current) : { ...current, ...updater };
  const payload = { ...createEmptyBetaReadinessData(), ...next };
  // Logging an error must not manufacture a business edit during cloud review.
  // Every other changed field still advances the saved source timestamp.
  if (originalContent !== businessContent(payload)) payload.updatedAt = new Date().toISOString();
  else if (hadTimestamp) payload.updatedAt = originalTimestamp;
  else delete payload.updatedAt;
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(BETA_READINESS_STORAGE_KEY, JSON.stringify(payload));
  }
  return payload;
}

export function normalizePersonName(value = "") {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function validateSignupName(value = "", fieldLabel = "Name") {
  const normalized = normalizePersonName(value);
  if (!normalized) return `${fieldLabel} is required.`;
  if (normalized.length < 2 || normalized.length > 50) return `${fieldLabel} must be 2-50 characters.`;
  if (!/^[A-Za-z][A-Za-z' -]*[A-Za-z]$/.test(normalized) && !/^[A-Za-z]{2}$/.test(normalized)) {
    return `${fieldLabel} can use letters, spaces, hyphens, and apostrophes only.`;
  }
  const suspicious = [
    "test user",
    "fake name",
    "john doe",
    "jane doe",
    "ash ketchum",
    "pikachu",
  ];
  if (suspicious.includes(normalized.toLowerCase())) return `Please use your real ${fieldLabel.toLowerCase()}.`;
  return "";
}

export function validateSignupFullName(firstName = "", lastName = "") {
  const firstError = validateSignupName(firstName, "First name");
  if (firstError) return firstError;
  const lastError = validateSignupName(lastName, "Last name");
  if (lastError) return lastError;
  const fullName = `${normalizePersonName(firstName)} ${normalizePersonName(lastName)}`.trim().toLowerCase();
  if (["test user", "fake name", "john doe", "ash ketchum"].includes(fullName)) return "Please use your real name.";
  return "";
}

export function getEffectivePlan(profile = {}) {
  if (isTrialActive(profile)) return profile.trialTier || profile.trial_tier || profile.planTier || profile.plan_tier || "free";
  return profile.planTier || profile.plan_tier || profile.tier || "free";
}

export function isTrialActive(profile = {}) {
  const expires = profile.trialExpiresAt || profile.trial_expires_at;
  return Boolean(profile.trialTier || profile.trial_tier) && expires && new Date(expires).getTime() > Date.now();
}

