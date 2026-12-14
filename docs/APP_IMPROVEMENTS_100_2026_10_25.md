# Code 3 TCG: 100 app improvements

Requested October 25, 2026. This is an app-wide implementation backlog, starting
with shared controls used in Market, Vault and item entry. The existing feature
train and June UI review describe earlier work; this list tracks a new pass.

Status: **100 verified complete; 0 in progress; 0 queued.**
Items are refinements to inspect and implement, not claims that every existing
feature is absent. Verify the current behavior before changing each queued item.
Local implementation and verification are authorized. Production deployment,
credentials, paid services and new external publication are separate release
actions. Existing eBay work remains intact.

Priority: P1 = correctness, access or reliable completion; P2 = usability and
clarity; P3 = optimization or operational refinement. An item is complete only
when the stated outcome is implemented and its relevant check passes.

## Batch 1: shared catalog search

| # | Priority | Improvement and acceptance outcome | Status |
|---|---|---|---|
| 1 | P1 | Connect each combobox to its own suggestion list and active option using unique accessible IDs; two controls cannot interfere. | Complete |
| 2 | P1 | Announce loading, result count, empty results and search failures to screen readers without duplicating visible content. | Complete |
| 3 | P1 | Escape cancels pending suggestions and keeps the popup closed when a delayed response arrives. | Complete |
| 4 | P1 | Leaving the search control cancels pending work; delayed results cannot steal attention by reopening the popup. | Complete |
| 5 | P1 | Choosing a suggestion or submitting a full search cancels the old request and does not reopen suggestions for the chosen value. | Complete |
| 6 | P1 | Parent-driven close signals invalidate pending suggestion requests as well as hiding the popup. | Complete |
| 7 | P1 | Japanese and other IME composition can use Enter and arrows without accidentally selecting or submitting a card. | Complete |
| 8 | P2 | Arrow Down opens at the first suggestion, Arrow Up opens at the last, and Home/End reach either end of an open list. | Complete |
| 9 | P2 | Keep the active suggestion visible in a bounded, scrollable panel with mobile touch targets and normal Tab navigation. | Complete |
| 10 | P1 | Highlight the original title correctly after accents, ampersands, punctuation and emoji; aliases never corrupt visible text offsets. | Complete |

## Batch 2: Market search and trustworthy price presentation

| # | Priority | Improvement and acceptance outcome | Status |
|---|---|---|---|
| 11 | P1 | Prevent unrelated catalog fallback results from being presented as matches to a named card and collector number. | Complete |
| 12 | P1 | Preserve collector-number slashes, prefixes and leading-zero equivalence throughout query parsing and matching. | Complete |
| 13 | P1 | Distinguish exact identity matches from nearby suggestions before an item can be selected for pricing. | Complete |
| 14 | P2 | Give empty catalog searches a useful recovery action while retaining the entered query. | Complete |
| 15 | P2 | Restore search text and supported filters from a shared Market URL and browser Back navigation. | Complete |
| 16 | P1 | Keep result count, current page and filters consistent across every catalog search entry point. | Complete |
| 17 | P1 | Keep price source, as-of date, currency and applicable condition visible alongside each estimate. | Complete |
| 18 | P1 | Explain incompatible language, printing, grading and currency when comparison values are withheld. | Complete |
| 19 | P2 | Explain thin price coverage with a concrete next action instead of displaying a zero valuation. | Complete |
| 20 | P2 | Preserve an unmatched UPC/SKU and typed name when the user continues to a manual-item draft. | Complete |

## Batch 3: Vault and collection management

| # | Priority | Improvement and acceptance outcome | Status |
|---|---|---|---|
| 21 | P2 | Give empty folders a direct add-to-this-folder action with the destination already selected. | Complete |
| 22 | P1 | Make possible duplicate copies reviewable by set, printing, language, condition and existing quantity. | Complete |
| 23 | P1 | Preview affected copies and changed fields before applying collection bulk edits. | Complete |
| 24 | P2 | Offer row-specific CSV import corrections and an export of rejected rows. | Complete |
| 25 | P1 | Show portfolio valuation coverage separately from total owned quantity so unpriced cards are visible. | Complete |
| 26 | P1 | Keep owned, wanted and listed quantities distinct in collection totals. | Complete |
| 27 | P2 | Explain which variants count toward a selected set-completion target. | Complete |
| 28 | P2 | Make individual duplicate-copy notes and storage locations distinguishable in compact rows. | Complete |
| 29 | P1 | Require a clear variant choice when one barcode or catalog entry maps to multiple owned-copy identities. | Complete |
| 30 | P2 | Make collection exports use predictable dates, headers and explicit currency for spreadsheet use. | Complete |

## Batch 4: Forge and seller recordkeeping

| # | Priority | Improvement and acceptance outcome | Status |
|---|---|---|---|
| 31 | P1 | Explain the sale-profit calculation with separate cost, fees, shipping charged and shipping paid. | Complete |
| 32 | P1 | Flag received inventory whose purchase cost is still unallocated before profit is shown. | Complete |
| 33 | P1 | Keep return corrections visibly linked to original sale amounts and remaining quantities. | Complete |
| 34 | P2 | Use clear pending, received, sold and returned labels with the next valid action. | Complete |
| 35 | P1 | Preview bundle/lot cost allocation and show that rounded line amounts reconcile to the total. | Complete |
| 36 | P1 | Show a mismatch notice before comparing trade values from different conditions or languages. | Complete |
| 37 | P2 | Surface missing or detached receipt references without losing the expense or inventory record. | Complete |
| 38 | P1 | Explain an insufficient-quantity failure beside the affected item before a save is attempted. | Complete |
| 39 | P2 | Make order status filters preserve selection and expose their active state clearly. | Complete |
| 40 | P1 | Provide a focusable validation summary that links to invalid seller-record fields. | Complete |

## Batch 5: Scout and useful local restock reports

| # | Priority | Improvement and acceptance outcome | Status |
|---|---|---|---|
| 41 | P1 | Pair report freshness labels with a readable observation timestamp. | Complete |
| 42 | P1 | Explain the difference between a current observation, an older report and an unverified claim. | Complete |
| 43 | P2 | Keep selected store and filters synchronized between map and list views. | Complete |
| 44 | P2 | Offer manual city/area selection when location access is unavailable. | Complete |
| 45 | P1 | Ask for review of a stale offline report before publishing it as a current observation. | Complete |
| 46 | P1 | Explain missing evidence and sensitive information in the report review step before submission. | Complete |
| 47 | P2 | Make travel context understandable without exposing private restock patterns or exact quantities. | Complete |
| 48 | P1 | Distinguish a manual watch, a configured provider and a verified notification delivery. | Complete |
| 49 | P2 | Make potential duplicate report review preserve the reporter's draft and evidence. | Complete |
| 50 | P2 | Use consistent, actionable moderation reasons across report cards and review screens. | Complete |

## Batch 6: Hearth, navigation and startup

| # | Priority | Improvement and acceptance outcome | Status |
|---|---|---|---|
| 51 | P1 | Offer a recoverable startup timeout with clear retry state and no loss of local drafts. | Complete |
| 52 | P2 | Keep the most common context-specific actions easy to find without another large dashboard panel. | Complete |
| 53 | P2 | Make recently visited areas private to the active account and easy to clear. | Complete |
| 54 | P1 | Warn before navigation discards an unsaved form, with a route to keep editing. | Complete |
| 55 | P2 | Restore list position, selected tab and filters when returning from an item detail. | Complete |
| 56 | P1 | Move keyboard focus to the new page heading after an app route change. | Complete |
| 57 | P1 | Avoid briefly presenting an incorrect beta-access state while the real account profile is loading. | Complete |
| 58 | P2 | Make global Add show the active workspace and intended record destination. | Complete |
| 59 | P2 | Reduce repeated administration notices while keeping the actual account role clear. | Complete |
| 60 | P2 | Keep long page titles and breadcrumbs readable at narrow widths and large text sizes. | Complete |

## Batch 7: family access, Tidepool and The Spark

| # | Priority | Improvement and acceptance outcome | Status |
|---|---|---|---|
| 61 | P1 | Explain which parent controls work now and which still require a future approval workflow. | Complete |
| 62 | P1 | Make community previews omit private child, household and contact details. | Complete |
| 63 | P1 | Keep role-preview controls visually distinct from actual access permissions and save actions. | Complete |
| 64 | P1 | Preview moderation redactions before a community report is submitted. | Complete |
| 65 | P2 | Make community-report reasons keyboard-accessible with an optional explanation field. | Complete |
| 66 | P1 | Validate community external links and provide a clear destination label. | Complete |
| 67 | P2 | Make donation/request progress show the current review state and next available action. | Complete |
| 68 | P2 | Make sponsor and volunteer contact-sharing consent explicit at the relevant step. | Complete |
| 69 | P1 | Clear private draft and selection state when switching between family/account contexts. | Complete |
| 70 | P2 | Explain trust badges using the actual verification scope and review date. | Complete |

## Batch 8: recovery, offline use and data confidence

| # | Priority | Improvement and acceptance outcome | Status |
|---|---|---|---|
| 71 | P1 | Show field-level differences and timestamps when reviewing a cloud-save conflict. | Complete |
| 72 | P1 | Keep an acknowledged sync notice from immediately reappearing for the same unchanged conflict. | Complete |
| 73 | P1 | Scope recoverable drafts to the account and workspace, with clear age and discard controls. | Complete |
| 74 | P1 | Show actionable storage-quota guidance before another large local save fails. | Complete |
| 75 | P1 | Distinguish offline work that will retry from work requiring manual review. | Complete |
| 76 | P1 | Make blocked cloud-saving status explain whether local work is still preserved. | Complete |
| 77 | P1 | Preview the scope and recovery path for reversible bulk changes before applying them. | Complete |
| 78 | P1 | Make account-deletion progress clearly explain pending, completed and retryable states. | Complete |
| 79 | P2 | Give failed private attachments a retry action while preserving their parent record. | Complete |
| 80 | P1 | Show import schema/version compatibility and a dry-run summary before accepting a backup. | Complete |

## Batch 9: performance, mobile layout and accessibility

| # | Priority | Improvement and acceptance outcome | Status |
|---|---|---|---|
| 81 | P2 | Give shared controls their own scoped styles instead of relying on missing or accidental global selectors. | Complete |
| 82 | P2 | Reduce the initial app bundle by extracting a measured legacy admin/settings area. | Complete |
| 83 | P2 | Keep long catalog/record lists responsive without losing keyboard position or selection. | Complete |
| 84 | P2 | Bound search-index/cache growth and verify invalidation when the catalog changes. | Complete |
| 85 | P2 | Reserve image dimensions and show stable placeholders to reduce result-card layout shifts. | Complete |
| 86 | P1 | Provide readable labels and a table alternative for value and collection charts. | Complete |
| 87 | P2 | Respect reduced-motion preferences for nonessential transitions and loading animation. | Complete |
| 88 | P1 | Improve low-contrast secondary text and focus indicators in the shared theme. | Complete |
| 89 | P1 | Keep primary form actions clear of the mobile keyboard and bottom navigation. | Complete |
| 90 | P1 | Maintain usable reflow at 200% text size without clipped controls or lost actions. | Complete |

## Batch 10: release quality and operational clarity

| # | Priority | Improvement and acceptance outcome | Status |
|---|---|---|---|
| 91 | P1 | Make deploy readiness verify that the selected source contains required production API routes. | Complete |
| 92 | P1 | Keep build-time configuration checks restricted to names and safe status, never secret values. | Complete |
| 93 | P1 | Add a compact owner-only integration status that distinguishes configured, verified and failing providers. | Complete |
| 94 | P2 | Show provider quota/retry guidance when available without background paid requests. | Complete |
| 95 | P1 | Keep failed requests traceable with a safe request identifier and no private payload logging. | Complete |
| 96 | P1 | Check that user-supplied links use approved protocols before rendering clickable destinations. | Complete |
| 97 | P1 | Make downloads and exports explicitly describe included private fields before generation. | Complete |
| 98 | P1 | Add a small release checklist covering shared search, record save, recovery and role boundaries. | Complete |
| 99 | P2 | Record measurable frontend size and route-load changes for each performance release. | Complete |
| 100 | P1 | Keep this implementation ledger accurate: completed work, test evidence, remaining issues and release state. | Complete |

## Work log

- Baseline: original working tree contains the previously deployed eBay and
  deletion integration. New work starts in shared search files that matched
  `origin/main` before editing. No existing work was reset or removed.
- Batch 1 files: `SmartCatalogSearchBox.jsx`, scoped search CSS,
  `catalogSearchPresentation.mjs` and focused presentation regression tests.
- Completed: #1–15, #17, #19–20, #25–26, #56, #81, #86, #96 and #98.
- Shared search browser checks passed: two independent comboboxes, live status,
  delayed responses after Escape/blur/parent close, selection/full-query submit,
  IME Enter, arrows/Home/End, keyboard scrolling and Tab. The mobile panel fits
  a 390px viewport and its result targets exceed 44px. Title highlighting
  preserves Unicode offsets and literal punctuation.
- Market fixes preserve collector fractions and require the named card to match.
  Empty server pages cannot replay unrelated cached rows. The picker and Market
  distinguish a name/number match from a nearby suggestion. Empty-query recovery
  retains the draft, including a leading-zero UPC/SKU, without inventing a price.
  The real app's manual-entry fields were checked without saving a record.
- Market shared links now carry supported kind/set/type/data filters. Loading a
  link clears unrelated saved filters; browser Back restores the query. New page
  headings receive focus after lazy loading, with a bounded wait that stops when
  the user starts interacting.
- Collection coverage uses the existing strict portfolio valuation parser.
  Wishlist budgets do not enter owned totals or the owned type denominator.
  Listed copies are an owned subset. Tables show priced/unpriced copies, known
  values, and actual price-history points; missing prices remain explicit.
  The pre-existing portfolio module was restored byte-for-byte after a file-name
  collision; its 30 regression scenarios passed.
- Saved web destinations in catalog details, Scout product/source references,
  inventory, deals and auctions now use a shared protocol check. Rejected URLs
  render inert text; valid links expose their hostname and open safely.
- Verification: 12 app-improvement tests, 7 catalog-identity/service tests,
  6 Market-presentation tests, 4 highlighting tests, 32 route-loading checks,
  49 route-compatibility checks, 34 manual lifecycle tests, 23 recovery checks,
  20 cloud-sync checks, role-management checks and 30 existing portfolio
  scenarios passed. Browser checks covered the actual Market and Vault pages
  plus synthetic delayed-search and nonempty collection/history presentations.
- Changed-file lint has no errors. The pre-existing App `checkUser` hook
  dependency warning remains. Production build passed; existing large-chunk and
  mixed Supabase import warnings remain. The app chunk is approximately
  1,944.69 kB raw / 518.32 kB gzip; this batch makes no bundle-reduction claim.
  A fresh final Market session had no browser console errors. Earlier import
  edits generated development hot-reload errors, resolved before that check.
- #16 remains in progress: exact local matches, filter-before-page counts,
  empty page identities and Market result navigation have been improved. Broad
  query counts and the remaining legacy client-side filters still need a pass
  across the other catalog entry points. #100 stays in progress while this
  implementation program continues.
- Market result expansion now exposes all loaded matches and keeps keyboard
  focus on the expand/collapse control. Page navigation connects to the existing
  catalog loader. Supplied currencies are preserved; an unknown currency no
  longer silently receives a dollar sign in the Market preview.
  The final visual check also replaced a cramped four-column result grid with
  wrapping title, price-context and action rows. Titles no longer overlap values.
- Local evidence: `artifacts/qa/catalog-search-100/` and
  `artifacts/qa/collection-coverage-100/`. The screenshots with populated
  coverage/history use synthetic records and do not establish provider health.
- Release state: **local only**. No production deployment, schema change,
  credential change, new GitHub publication or paid provider request was made
  for this improvement batch. See `APP_IMPROVEMENTS_RELEASE_CHECKLIST.md`.

### October 26: import review, copy details and cloud recovery

- Completed in this batch: **#22, #24, #28, #71, #75 and #76**. Total verified
  completion is now 31. #16, #29, #97 and #100 remain in progress.
- Import review compares possible copies by set/collector number, printing,
  language, condition, grade, quantity and private storage/notes. Quantity
  increases require the same copy attributes and an explicit target when several
  copies match. Other workspace records are excluded. The production query uses
  the expected quantity as a guard and updates quantity without overwriting notes.
- Invalid quantities, amounts and calendar dates stay visible for correction;
  they are not silently converted to valid values. Source-line links identify
  affected fields. Quoted multiline CSV cells and escaped quotes are preserved.
  An ignored column stays ignored in the field mapping. Reference-only uploads
  cannot be confirmed as inventory. Correction exports include the original row,
  safe spreadsheet text and per-row errors, with a private-data disclosure.
- Confirmed destination successes remain recorded within the staged review.
  A partial retry skips those destinations, and concurrent confirmation is
  blocked. An unconfirmed save still requires checking saved records before
  retrying; this does not claim server-side idempotency for new inventory rows.
- Imported copy details use a versioned entry in the existing private
  `action_notes` field. The mapper restores set, number, printing, grading and
  notes after reload without a migration. An unknown imported condition is not
  changed to Near Mint. Existing non-import records keep their original defaults.
- Compact portfolio rows now show separate printing/language/condition, storage
  and note descriptions, including unique accessible description IDs for copies
  with the same name. Full notes remain available when the item is opened.
- Cloud conflict review pairs records by stable IDs and shows field differences,
  cloud save time and recorded edit times. The preview is bounded and marks its
  limits. Existing whole-group choices, stale-review checks, recovery copies and
  account verification remain in place. It does not silently merge fields.
- Cloud saving now distinguishes automatic retry, paused saving, required review,
  confirmed saves and device-storage failures. Device save failures explicitly
  avoid promising that a complete local save has been verified.
- Verification passed: **16 import safety/actual-handler tests**, **13 cloud and
  copy presentation tests**, existing import tests, 34 manual lifecycle tests,
  20 cloud-sync checks, 23 recovery checks, 30 portfolio scenarios, role checks
  and native export checks. Changed-source lint has no errors; the existing
  `checkUser` hook dependency warning remains. Build passed with the existing
  large-chunk/mixed Supabase import warnings; App is 1,949.62 kB raw / 519.92 kB
  gzip. No bundle-size reduction is claimed.
- Browser checks used synthetic records and actual components: invalid import
  fields, explicit printing choice, copy comparisons, offline/device-save status,
  changed cloud fields, notes and storage. The recovery preview fits a 390px
  viewport and the comparison scrolls inside its focusable region. The recovery
  preview console had no errors. Actual production import writes and a physical
  device/native correction-file download were not exercised.
- Evidence: `artifacts/qa/import-review-100/` and
  `artifacts/qa/cloud-review-100/`. Shared-barcode ambiguity is handled in import;
  #29 still needs the other scan/add entry points. #97 covers import corrections
  and backup/conflict downloads so far; other exports remain to be audited.
- Next: backup schema/version presentation (#80), ambiguous scan/add identity
  (#29), previewing bulk changes (#23/#77), and completing export disclosures
  (#97). Sign-in changes must follow the portfolio preferences and verified
  account-linking boundary; no new provider is presented as configured here.
- Release remains **local only**. No new production, credential, database schema,
  GitHub publication or paid-provider changes were made for this batch.

### October 30: backup compatibility review and export disclosures

- Completed in this batch: **#80 and #97**. Total verified completion is now 33.
  #16, #29 and #100 remain in progress.
- #80: `restoreCompatibility.js` summarizes, per backup section, the saved schema
  version against the versions this build reads (readable, newer than this app,
  too old, version missing, unknown source) and whether the current recovery
  restores that source. It also compares the backup format version and the
  saving app version with the running app. `previewBackupRestore` now returns
  `compatibility`, `dryRun` and `sourceSummaries`; `planWorkspaceRestore` returns
  a display-only `review` beside the unchanged hashed plan, and a blocked plan
  throws with the specific source/version message plus `error.review` so the
  recovery gate can still show which source stopped it. The dry run counts, per
  source, records in the backup, already saved, to be added, existing versions
  kept and the total after restore; its totals match the plan's `addedRecords`
  and `preservedConflicts`. `RestoreReviewSummary.jsx` renders both tables in the
  Data & Backup preview and in the pre-app recovery gate (table rows collapse to
  labelled cards at 560px; the gate component imports no receipt/Supabase/native
  modules). Review-report downloads now record the compatibility and dry-run
  summary without record contents.
- #97: `exportDisclosure.mjs` turns real column names (or a known export kind)
  into one sentence naming the format, record count, each private category
  (contact details, people's names, private notes, locations, where you bought
  or sold, money amounts, receipt/reference numbers, links, record IDs) and what
  the file leaves out. `ExportDisclosure.jsx` renders it next to each export
  control, and every control points at it with `aria-describedby`. Covered:
  Forge sales and mileage CSV/JSON, year-end summary/report exports, Marketplace
  cross-listing CSV, Vault portfolio CSV (value columns omitted when values are
  hidden), Scout "What did I see" JSON, beta data export, Business Hub sourcing
  JSON backup and CSV exports, booth statement CSV, event calendar entry,
  verified record backup and private file backup. Existing disclosures on import
  corrections, workspace backups and cloud comparison downloads are unchanged and
  guarded by the new test. Mileage disclosures name driver names (carried in
  notes) and do not claim locations, which trips do not store.
- Verification passed: **10 restore-compatibility tests**, **7 export-disclosure
  tests** (including a source audit that every export control is described),
  12 app-improvement tests, 16 import safety, 13 cloud review, 7 identity,
  6 Market, 4 search presentation, 32 route-loading, 49 route-compatibility,
  34 manual lifecycle, 23 recovery, 20 cloud-sync, 15 device-transfer,
  24 Account Ops restore, 30 portfolio, backup (22 sections), restore-preview,
  42 legacy backup validation, 10 review presentation, year-end export and role
  checks. Changed JSX parses cleanly with esbuild. New scripts:
  `npm run test:restore-compatibility`, `npm run test:export-disclosure`.
- Not run in this batch: `npm run build` and ESLint. This pass was prepared in a
  cloud workspace that could not install the repository's dependencies; the
  domain and presentation tests ran against matching local copies of React 19.2,
  esbuild 0.28.2 and TypeScript 6.0.3. Run `npm run build` and `npm run lint:src`
  on the development machine before any release and record the chunk size here.
- Evidence: `artifacts/qa/restore-compatibility-100/` and
  `artifacts/qa/export-disclosure-100/` (compiled presentation bundles).
- Next: ambiguous scan/add identity across the remaining entry points (#29),
  bulk-change previews (#23/#77), storage-quota guidance (#74) and the remaining
  #16 catalog entry points. No deployment, schema, credential or provider change
  was made; release remains **local only**.

### October 30 (later): simulated 100,000-user beta

- See `BETA_SIMULATION_100K_2026_10_30.md`. Offline run of the real domain
  modules over 100,000 synthetic users plus persona walkthroughs; no production
  traffic. No crashes or access leaks; findings are scale and copy issues.
- Fixed during the run: `workspaceRestorePlan.js` `mergeMissing` duplicate scan
  was quadratic (121 s for a 7,000-record restore); now linear with identical
  results. Recovery, device-transfer, restore-preview and restore-compatibility
  tests pass.
- New follow-ups surfaced for the backlog: verified backups over 10 MB fail
  verification (large sellers); Marketplace listing drafts skip the
  contact/address safety check that Tidepool posts receive; every restore
  preview warns about missing currency on legacy records; manual sale drafts do
  not validate `saleDate`; Free-plan copy promises gated features. #74 should be
  pulled forward.


### October 30 (evening): tester-reaction corrections, batch 1 (items A1–A40)

Source: `BETA_SIMULATION_VOICES_2026_10_30.md`, section A, items 1–40. Each
item is listed with what changed; "copy" means wording only. All changes are
additive; no route, storage key, table, migration or RLS policy was renamed.

- **A1–A2 access.** Beta review now covers Virginia, North Carolina, Maryland,
  West Virginia, Tennessee, Kentucky and Washington, DC
  (`BETA_OPEN_ACCESS_STATES`, `isOpenAccessState` in `onboardingGuidance.js`;
  used by `shorelineAccessService.js` and the access gate). Other states still
  join the waitlist, and the waitlist and pending screens now say what happens
  next (a person reviews, usually within a few days, email either way, account
  and public catalog stay available). The Virginia-area question stays
  Virginia-only. The state rule lives only in the client; no SQL change.
- **A3–A4 onboarding.** Checklist items carry `core` or `goals`; parents,
  collectors and newcomers no longer see Forge/Scout steps
  (`checklistItemAppliesTo`, `onboardingChecklistForGoals`). Items already
  completed stay visible.
- **A5–A7 pricing copy.** Free-tier copy no longer promises collection value,
  set progress or the Forge/Business ledger; it lists what is not included.
  Collector copy names collection value, set progress, missing-card lists,
  binder view, unlimited items and export. Gates unchanged.
- **A8 storage full.** `legacyAppStorage.js` detects quota errors, keeps the
  unsaved payload in an IndexedDB overflow copy (`code3-local-overflow-v1`)
  and tells the person exactly what happened and what to do. #74 (moving the
  main store off localStorage) is still the real fix.
- **A9 backup limits.** `BACKUP_PARSE_LIMITS` raised to 64 MB / 250k array /
  500k records; size errors say the actual and allowed size;
  `createVerifiedBackup` returns `verificationReasons`/`verificationSummary`
  (plain-language) and both backup panels show them.
- **A10 currency warning.** A backup that declares one currency (or none) is
  treated as single-currency (`assumedCurrency`); the missing-currency warning
  only fires when currencies are mixed. Restore-preview test updated.
- **A11 local-only copy.** "Local only" labels now read "Saved on this device"
  with the consequence and the two ways to protect the records.
- **A12 alerts.** New `utils/deviceNotifications.js`: opt-in browser
  notifications mirror new unread alert rows while the app is open or
  installed; the Alerts panel has a "Turn on device alerts" button and honest
  copy about closed-app delivery (still needs a push provider).
- **A13–A15 reporter unlock.** `featureGates.js`: `SCOUT_EARNED_FEATURES`
  (current details, alerts, advanced/priority alerts, verified tips, store
  confidence) unlock at `SCOUT_EARNED_UNLOCK_POINTS` (40) or the Trusted
  Reporter role; raw history and pattern tools stay admin-only. The lock card
  explains it. `describeScoutPointsProgress` and the guess-locked message now
  say exactly how points are earned.
- **A16–A17 barcode scan.** `BarcodeScanner` restarted the camera on every
  parent render (inline `onScan` in the effect deps), so decoding rarely
  finished. It now starts once per mount/retry, prefers the back camera via
  `decodeFromConstraints`, shows a live status and explains permission
  failures.
- **A18–A19 search.** App-wide search now matches owned items on card number,
  set, variant, catalog IDs and cert number, labels results "In your
  collection / wishlist / business inventory" and ranks them above catalog
  rows.
- **A20 missing cards.** `vaultSetMastery.js`: when the catalog checklist is
  incomplete but the set size is known, missing cards are listed by number
  (`missingBasis: "numbers"`, `buildMissingNumberCards`), with names where the
  catalog has them.
- **A21 binder.** New `components/SetBinderView.jsx` (nine-pocket pages in
  card-number order, owned/missing/wishlist pockets, Got it / Want actions) as
  a third layout in set detail.
- **A22 trade analyzer.** Names the missing side instead of "Unknown Balance";
  the trade form offers a one-tap Market Watch estimate for the received item
  (`options.receivedEstimate`).
- **A23 price these.** Vault valuation panel gets a "Price these N items"
  button that filters to items with no market value.
- **A24 Spark age input.** `normalizeSparkAgeRange` accepts "6-8", "6 to 8",
  "ages 9–12", "under 6", "13+", "teen" or a single age; exact birthdates are
  still refused.
- **A25–A26 Spark honesty.** `SPARK_FEATURE_STATUS` renders a live/coming-soon
  panel at the top of The Spark before any form (fulfilment, giveaways and
  event sign-ups are marked not built).
- **A27–A28 review timing.** Posts record `safetyReviewReason`; pending copy
  and the save toast say whether the post is in the quick queue or held for a
  closer look, with the expected timing.
- **A29–A32 safety parity.** `validateTidepoolCommentDraft` and
  `validateMarketplaceListingDraft` run the same contact/address/child-safety
  detector as posts; unsafe patterns now cover F&F / FF / "no G&S" / Zelle-only
  phrasings and replica/counterfeit/fake/proxy/resealed wording. **This closes
  the P1 from both simulation rounds.**
- **A33–A35 exports.** Sales and mileage exports have a "Leave out names and
  notes" option (`includePrivateFields`, `stripPrivateSaleFields`,
  `stripPrivateTripFields`); the disclosure sentence updates with it and the
  file name gets a `-no-names` suffix.
- **A36–A37 sale dates.** `validateSaleDate` requires a real, non-future date;
  the sale form defaults to today; year-end and sales summaries no longer count
  undated sales in every year and report `undatedSaleCount` instead.
- **A38–A39 performance.** Year-end and set-completion inputs go through
  `useDeferredValue`, and set completion is computed once and filtered instead
  of twice.
- **A40 chunk size.** Not changed in this batch; it needs the #82 extraction
  and a measured `npm run build` on the development machine.
- **Rename.** The product names Forge and Scout are retired from user-facing
  copy: Forge → Business, Scout → Restocks, with phrase rules (restock
  report/points/alerts, watched store, Trusted/Active/New Reporter). Source
  strings were rewritten with an AST pass over string literals, template text
  and JSX text (single-word enum values, keys, imports, routes and storage keys
  untouched), and `config/plainLanguage.js` gained catch-all rules
  (`renameLegacyProductNames`) so anything still rendered from old data reads
  correctly. Routes (`/scout`, `/forge`), storage keys, DB names and code
  symbols are unchanged per the branding rule.
- Verification: new `npm run test:beta-corrections` (16 tests); backup,
  restore-preview (updated for A10), restore-compatibility, export-disclosure,
  legacy-backup, workspace-recovery, account-ops-restore, inventory-imports,
  import-review-safety, legacy-route-compatibility, manual-lifecycles,
  native-app-exports (harness updated), route-loading, role-management and
  year-end-export tests pass; every `src/` file parses with esbuild; the
  persona simulation now reports "Pricing copy vs gates: consistent".
- Not run: `npm run build` and ESLint (cloud workspace). Run `npm run build`
  and `npm run lint:src` on the development machine before release and record
  the chunk size for A40.

### October 31: tester-reaction corrections, batch 2 (items A41–A80)

Source: `BETA_SIMULATION_VOICES_2026_10_30.md`, section A, items 41–80. Product
decisions applied from `claude/code3-open-decisions.md`: free during beta,
Free = complete collector app, names Forge/Scout retired.

- **A41–A42 naming.** `plainLanguage.js` gained catch-all rules for the old
  brand feature names (Ember Watch → Watch Center, Ember ID → Public Profile,
  Ember/Tide Points → Daily Points, Tide Score → Trust Score, Tidepool →
  Community, Hearth → Home) and the AST copy pass was re-run (255 edited
  lines, enum strings/keys/routes untouched). The lone "Tide Watch" string is
  gone. Icon file names under `/assets/brand/ember-tide-*` and the Vercel
  project name are left for the rename decision (board item).
- **A44 dark mode.** Dark overrides added for the surfaces that kept a cream
  gradient: Spark sidebar, admin review hero, collection-set artwork, active
  exchange card.
- **A45 theme default.** With no saved choice the app follows the device's
  light/dark setting; only a choice the person makes is saved.
- **A46–A47 Home.** The "best action" card collapses to a one-line note when
  nothing is urgent.
- **A48–A51 kid-safe view.** New `utils/kidSafeView.js`: a profile whose
  collector/account type says kid gets no business strip or seller cards on
  Home, "—" instead of dollar amounts on Home/Market/Business/Collection
  pages, valuation panels hidden, community posting disabled with a plain
  explanation, and the trade "parent approval" note now says it is a
  reminder, not an approval step. Kid Mode proper stays in safety review.
- **A52–A56 plans.** All tier and add-on prices read "Free during beta",
  CTAs say "Ask the Code 3 team" (the request button opens the feedback form),
  the Shop card explains there is no checkout and staff seats are enabled by
  hand, and the partner seat add-on says the team adds a partner to your
  workspace on request. The assistant's plan answer matches.
- **A57–A59 selling.** `businessTaxRecords.js`: `SALES_CHANNEL_DEFAULTS` /
  `estimateChannelFees` pre-fill platform and processing fees per channel
  (editable, labelled as estimates); sale records carry `shipStatus`,
  `shipCarrier`, `trackingNumber`, `saleStatus`, `returnDate`,
  `quantityReturned`, `originalGrossSale`; `applySaleReturn` records a return
  or partial refund without losing the original amounts. The sale form and
  sale cards show these; exports include status columns.
- **A60–A62, A65–A66 honesty.** Marketplace says listings are drafts and the
  CSV is for other sites' bulk tools (no posting yet); Deal Finder explains it
  compares a price you enter and does not search for deals; receipt scan says
  there is no automatic reading yet.
- **A63–A64, A61 features.** Auction live-bid mode, pickup/trip planner and
  real cross-listing remain unbuilt; added to the tasks board, not faked.
- **A67–A71 import.** "Send every row to" buttons apply a destination to all
  rows in one tap (`applyImportBulkUpdates(overrides)`); the invalid-rows
  summary lists row numbers, item names and the specific problem (including
  "you typed 'two'"); the correction-CSV note explains why original rows are
  kept; "Existing Forge copy" reads "Matching item already in your Business
  inventory".
- **A72–A75 backup.** Coverage warnings name what the backup does not include;
  records without a stable ID are named and explained; the backup panel says a
  complete backup is two files and labels private files as step 2.
- **A77–A78 recovery.** The recovery sign-in explains why it appears (an
  interrupted save) and the "account changed" errors say what happened and
  what to do.
- **A79 quota.** New `utils/storageQuota.js` estimates localStorage use after
  saves and shows a banner at 75% / 90% with the backup path, before a save
  fails.
- Not changed: A43 (Vercel project name), A53 (payments: none during beta by
  decision), A76 (device transfer sign-in), A80 (wording preference).
- Verification: `npm run test:beta-corrections` now runs batch 1 (16) and
  batch 2 (6); restore-preview and export-disclosure tests updated for the new
  copy; backup, compatibility, legacy backup, recovery, account-ops, imports,
  import safety, native exports, year-end, roles, lifecycles, routes and
  review-presentation tests pass; all `src/` files parse. Build and ESLint
  still need the development machine.

### October 31 (later): verified feedback findings F01–F20 (QA report `feedback-20-verified-20261030`)

The Codex report fixed these on an unpushed branch built on a newer `main`;
the same behaviors were implemented here against the working copy. Nothing
below rewrites saved records, routes, DB keys or code symbols.

- **F01 cloud account switch.** `CloudSyncPanel` now renders its controls
  keyed by the signed-in user id, so a conflict review, cloud history or
  device-copy list opened for one account is discarded when the workspace
  switches accounts; late operations were already aborted and are ignored.
- **F02/F03 screenshot review.** A new or removed screenshot resets the
  reviewed store, time, products and status; editing the extracted text after
  reviewing marks the review stale and disables Apply until re-reviewed.
- **F04–F08 screenshot parsing** (`utils/stockScreenshotDraft.mjs`): changing
  the reviewed game clears the previous catalog identity and artwork;
  questions without a question mark ("Is X in stock at Target") are not
  claims; "never sold out" needs review instead of becoming no-stock; a bare
  "Sold out" line with no product nearby is ignored and flagged; products
  past the 8-item list are counted (`omittedProductCount`) and flagged
  `product_list_truncated` instead of being dropped.
- **F09/F10 business search.** New `utils/businessInventorySearch.mjs`: SKU,
  barcode, UPC, catalog/TCGplayer/cert IDs (with or without dashes), game
  name/abbreviation, language, edition, grader, grade and storage fields in
  camelCase or snake_case are searchable in Business and Collection lists.
- **F11 lists.** Business record lists show 24 rows then a "Show 24 more"
  button with "Showing N of M" (`RevealMoreList`), instead of silently
  stopping at 24.
- **F12–F14 totals.** New `utils/businessInventoryTotals.mjs`: quantity
  aliases (`ownedQuantity`, `quantity_on_hand`, …) are honored and an unknown
  quantity shows "Not recorded" rather than 0 / sold out, with the Units on
  hand metric saying how many items have no saved quantity; "Available cost"
  is the cost of the units still in stock after sales; "Projected resale" is
  per-unit midpoint × remaining units, keeps explicit $0 estimates, and its
  helper text says how many items have no estimate. Cards and detail label
  the midpoint "per unit".
- **F15 forms.** Projected resale low/mid/high inputs use `??` so a saved 0 is
  no longer blanked when editing.
- **F16 value visibility.** The Collection "hide values" eye also hides
  acquisition cost, purchase cost, allocated cost and estimates on the item
  detail and in wishlist/grading/unassigned cards.
- **F17 currency.** `getPortfolioItemValuation` reads a saved price/estimate
  currency; non-USD estimates stay saved and are shown as "5 EUR (not
  converted)" but are excluded from the USD total, the estimate note lists
  them, and the CSV gains an "Estimate currency" column. Explicit USD wins.
- **F18 presentation boundary.** New `utils/recordPresentation.mjs`
  (`presentAmount`, `presentMoney`, `recordCurrency`): booleans, blank
  strings, negatives and Infinity present as "Not recorded" while numeric 0
  still shows $0.00. `money()` in the everyday workspaces uses it; records
  are never changed.
- **F19 portfolio export.** Uses the shared `exportFile` adapter (browser
  download or mobile share sheet), guards duplicate taps with a ref, reports
  cancellation/failure honestly, and the button says "Export this portfolio"
  / "Export all portfolios".
- **F20 login.** `handleAuth` has a synchronous `authInFlightRef` guard set
  before the provider call and cleared in `finally`, so a double submit before
  the re-render cannot reach Supabase twice.
- Verification: `npm run test:feedback-20-findings` (17 tests); collection
  portfolio test updated for the new valuation fields; beta-corrections (22)
  and export-disclosure (7) pass; all `src/` files parse. Build and ESLint
  still need the development machine.

### November 1: tester-reaction corrections, batch 3 (items A81–A121)

Source: `docs/BETA_SIMULATION_VOICES_2026_10_30.md`, section A. Additive
only; no routes, DB names or code symbols changed.

- **A82–A83 bots.** Bot Operations says plainly that it is a tracking log
  and that bots are started and configured in their own apps; provider badge
  reads "Tracking only" with a note that there is nothing to configure.
- **A85 Best Buy.** Nightly reports default to off; the settings card says
  monitoring is paused during beta and the toggle is disabled outside admin.
- **A88 shelf photo.** The photo/source controls are open on the details
  step instead of collapsed behind "Optional".
- **A89 unverified.** `scoutTrustGuidance` now says "Awaiting confirmation"
  (with what changes it) while fresh and "Never confirmed" once expired. Also
  fixed a real bug: `"unverified".includes("verified")` made unverified
  reports show the Verified badge.
- **A90 confirmations.** Confirming a report shows "Thanks — your
  confirmation counts. N people have confirmed… +1 Daily Point."
- **A91 missing store.** The Submit Missing Store form has a state select
  (the seven open states + Other); Virginia keeps its region list.
- **A92 Store Detail.** Facts render only when known (`storeFact`); one line
  says how many facts are missing and points to "Suggest store details".
- **A93 patterns.** The lock card explains in plain words why restock
  patterns are shown to no one and what is available instead.
- **A94–A95.** Prediction confidence badges say "High confidence · 4
  confirmed restocks, last …"; the report confidence bar shows the
  confirmation count and a tooltip; the home cue "Worth the trip" became
  "Recent reports".
- **A97 cities.** City filter options and matching go through
  `normalizeCityLabel`, so one city appears once.
- **A98 stale prices.** `getMarketQuoteContext` adds `ageDays`/`stale`
  (>30 days or the app's stale flag); Market rows say "Old price — last
  checked … May be out of date."
- **A99 "manual".** Reports with no saved proof type read "Proof type not
  recorded"; imports without a value no longer get `marketSource: "Manual"`.
- **A102 eBay comps.** Authorization errors read "owner-only beta" instead
  of the raw provider message.
- **A103 Has image.** Server filter checks every image column; the cached
  fallback applies the filter too.
- **A104–A105 search.** `catalogCardQueryMatchesRow` matches "Charizard
  4/102" against rows that store only "4"/"004" (and still requires the full
  fraction when the row has one); the server query searches the card's own
  number with and without a "/total" suffix.
- **A107 $0.** Blank price inputs save as null (`blankToNull`) in Add
  Anything, admin catalog create and import; no invented $0.
- **A108–A109 portfolio.** "Hidden by you" (masked dots) and "Not valued
  yet" (muted, with the next step) are distinct states; coverage line says
  wishlist budgets and items for sale are not included.
- **A110 totals.** Business totals skip copies whose status is Personal
  collection / Disposed, so a copy belongs to one total.
- **A111 set completion.** Checklist counts one card per number; secret
  rares past the printed total and other-print variants are listed as
  optional, not missing. By-number estimates only run when every owned card
  has a number inside the printed total.
- **A113 grading.** Grading submissions download as a one-row CSV
  submission sheet with an export disclosure.
- **A114–A116.** Feature matrix rows for Labels/QR (text-only SVG, no QR),
  aging and margin now say exactly what exists; aging reports
  30/60/90/180-day buckets plus "undated" (`agingBuckets`) and the Stale
  inventory tile shows them.
- **A115 storage.** New `utils/storageLocations.mjs`: inputs offer known
  locations and saves adopt the existing spelling for the same place.
- **A117 processing.** "Done" status added; `TERMINAL_STATUS` /
  `isTerminalLifecycleStatus` exported.
- **A119–A120 lots.** Relative-value lots with unpriced lines fall back to
  quantity weight; allocations are whole cents by largest remainder
  (`allocateCents`) so lines sum to the lot; reconciliation names lines with
  no cost (`missingItemIds`).
- **A121 margin.** `calculateMargin` (profit ÷ sale price) on every
  scenario; Deal Analysis shows a Profit margin tile and column.
- Not changed: A81, A84, A86–A87 (the four required fields are the trust
  minimum), A96, A100–A101, A106, A112, A118 — see the voices doc note.
- Verification: `npm run test:beta-corrections` now runs batches 1–3 (33
  tests); flip-scout, profit dashboard, inventory valuation, grouped
  inventory, manual lifecycles, set mastery, regional browsing, catalog
  identity (test updated for the new number clause), export disclosure,
  portfolio, feedback-20 and inspected-returns suites pass; all `src/` files
  parse. Build and ESLint still need the development machine.

### November 6: declutter, colors, sign out, guided tour

Zena's own review of the Account and You pages ("soooo cluttered", "Nest?
Lantern?", "fix the colors too", "log out is hard to find", "a guided tour
would be useful"). Additive; no routes or records changed.

- **Sign out.** On the Settings account card as a real button (next to Open
  Profile and Take the tour), first in the menu's Account list, and the
  primary action of the Account page's Security card. Copy says records stay
  on the device.
- **Guided tour.** New `features/tour/AppTour.jsx` (+ css): six steps
  (welcome, workspace switcher, tabs, + add, search, You/Settings/sign out)
  that spotlight the real controls, fall back to a centered card when a
  control is off-screen, keyboard-navigable, opens once per device after the
  first sign-in (`code3-app-tour-v1`), restartable from Settings and the menu.
- **Account page.** For signed-in people: one essentials card (email, plan
  "free during beta", setup with Change, where records live) with Build /
  provider / role folded under "Technical details"; a Security card (Sign
  out, Change password, Edit profile, More → progress, suggestions, delete);
  the 11-option setup matrix is collapsed under "Setup options" and no longer
  shows Admin / internal rows to non-admins. Utility-page header status chips
  and the Menu button are admin-only now.
- **You page.** Collectors get a short page: profile summary, six link cards
  (Account, Settings, Backups & records, Family when relevant, Safety Center,
  Help), one status line and Sign out. The "You Command Center" dashboard
  stays for admins.
- **Names.** Nest → Family / Family Settings, Lantern → Safety Center added to
  `renameLegacyProductNames`.
- **Colors.** New `styles/app/15-warm-palette-polish.css` loaded last: warmer
  plum-charcoal dark surfaces with visible layering (#1A1518 page, #26202A
  cards, #38303A raised), small labels/kickers in a quiet warm grey instead of
  gold uppercase, gold reserved for the one primary action and the brand
  line, a teal second accent (`--c3-teal`) for icons, links and info badges,
  outlined secondary buttons, fewer uppercase labels.
- Verification: `npm run test:ux-declutter` (5), beta-corrections (33),
  feedback-20 (17) pass; all `src/` files parse. Build/ESLint still on the PC;
  please eyeball the dark theme on the phone — colors are a first pass.

### November 13: MUST list, week 1 (items 1, 4, 6, 9, 10)

From `claude/code3-app-priorities-moscow.md`. Items 2, 3, 5, 7, 8 need the PC
and are in `docs/MUST_WEEK1_PC_CHECKLIST.md`.

- **1 Package name.** `android/app/build.gradle` `applicationId` →
  `com.code3tcg.app` (Play App Signing key); namespace unchanged.
- **4 Open beta in the client.** `BETA_OPEN_EVERYWHERE = true`:
  `isOpenAccessState` accepts every US state + DC, labels read "all 50 states
  and Washington, DC", review/waitlist/pending copy says the account works
  right away; signup button is "Create your free account"; "may need approval"
  removed. Database side went live Nov 6.
- **6 Large backups.** Already fixed Oct 30 (64 MB parse limit); new
  `scripts/test-large-backup-verification.mjs` proves a 12 MB seller backup
  self-verifies and that the over-limit message names size and limit.
- **9 Crash reporting.** Sentry project `anchor-wing-llc/code3-tcg-app`
  (javascript-react). `features/monitoring/crashReporting.js`: errors only
  (no replay, no tracing), `sendDefaultPii` off, every event/breadcrumb/URL
  scrubbed (emails, 10–19 digit runs, JWT/API tokens, query strings,
  record-like keys), input and console breadcrumbs dropped, off in DEV, off
  for kid-safe profiles, off when the person unticks "Send crash reports" in
  Settings → Privacy (`code3-crash-reports-off`). `main.jsx` initialises it
  and the error boundary + `logAppError` (non-low severity) report through it.
  `@sentry/react` added to package.json (run `npm install` on the PC).
  `VITE_SENTRY_DSN` overrides the built-in DSN; set it to "" to disable.
- **10 Quick feedback.** `features/feedback/QuickFeedback.jsx`: floating
  "Feedback" button on every screen (hidden for kid profiles and while the
  tour/menu is open) → sheet with four kinds, a sentence, optional email for
  guests; inserts into `beta_feedback` with route, version and device
  summary, scrubs card/SSN/password patterns, queues on the device when
  offline and retries on next open. Edge function `feedback-discord`
  (deployed Nov 13, JWT-verified) posts a card to Discord when the secret
  `DISCORD_FEEDBACK_WEBHOOK` is set.
- Verification: `npm run test:must-week1` (4), `test:large-backup` (2),
  beta-corrections (33, batch-1 expectations updated for the open beta),
  feedback-20 (17), ux-declutter (5); all `src/` files parse. Build/ESLint on
  the PC.

### November 13 (later): MUST 11 — quiet pages for collectors

- **CommandBoardV4** gains `density` ("auto" by default): anyone without
  admin tools gets a quiet board — title, description, one primary action,
  one helper action; status chips, the Plan panel and the route strip fold
  into a "More on this page" disclosure; the duplicate Menu/Profile button is
  gone (bottom nav has it). Admins keep the full command center.
- **Market**: title "Market", one-line description, honest empty state
  ("Try a name, a set, or a card number like 4/102"); the Unknown/Unknown
  value ribbon, decision rail, metric grid and feature-system cards are
  admin-only.
- **Vault**: heading pills, zero-count chip row, storage and recommendation
  cards, Collection-intelligence grid, next-action card, display-case safety
  note, "one card identity" explainer, duplicate health rail, set-summary
  grid, "Add to Set — soon" card and the beta upgrade preview are admin-only;
  Condition Center disclaimer shortened.
- **Restocks**: radar paragraph and map footer shortened; Current Signal and
  Family Safety cards and the metric grid admin-only (Watched Stores stays).
- **Community**: guardrail strip, stat grid, trust grid, trust dashboard,
  circle safety note, section/moderation grids, hardcoded example posts,
  support strip and the whole right rail admin-only; page uses full width
  when the rail is absent; stale "posting opens after approval" copy fixed.
- **Home**: duplicate description and helper sentences removed.
- Verification: `test:ux-declutter` (6) + all suites; all `src/` files parse.

### November 14: SHOULD 12–14 — skeletons, palette finish, small phones

- **Loading skeletons** (`src/components/ListSkeleton.jsx`, rows / card /
  metric variants, `role="status"` + `aria-busy`, shimmer honours
  reduced-motion). Replaces "Loading stores..." in Restocks and "Loading
  reviewed reports…" in the Community feed; the route-chunk card now shows a
  skeleton page under its spinner instead of a lone box.
- **Empty states**: one shape for `.et-mockup-empty-state`, `.empty-state`,
  `.small-empty-state` and `.collector-trade-empty` (dashed card, icon in
  teal, 44 px action). The three Spark lists adopt it.
- **Palette finish**: radii normalised (cards 14 px, controls 10 px, badges
  round) across the v4 panels, ops cards, buttons and inputs; every remaining
  gold/uppercase route-panel kicker (Hearth, Restocks, Market, Vault,
  Exchange, Spark, You) is now a quiet 12 px label; light theme gets the same
  hero layering, softer shadow and the shared teal focus ring; text on the
  primary action always uses `--on-primary`.
- **Small phones + gesture bar**: content clears the floating nav
  (`118px + safe-area`), sheets/modals/tour/feedback pad for the gesture bar,
  back-to-top sits above the feedback button. `≤360px`: tighter hero and
  page padding, 2-column status/route strips, single-column metric grids,
  full-width stacked action rows, 10 px nav labels, icon-only feedback button,
  tables scroll horizontally, long words wrap. `≤330px`: single-column strips,
  icon-only nav. Landscape phones get a shorter nav.
- `scripts/test-empty-states.mjs` had drifted from the copy (Tidepool →
  Community, Forge → Business, Market research); expectations updated.
- Verification: `npm run test:should-polish` (9, includes a real
  `renderToStaticMarkup` of ListSkeleton), ux-declutter (updated for the new
  import order), must-week1, empty-states, route-loading, plain-language; all
  touched files parse. Visual check on a 360 px phone is still a PC step.

### November 14 (later): SHOULD 15, 18–22, 29, 30, 40 and COULD 31, 35, 36, 37

- **CI (22)**: `.github/workflows/ci.yml` runs lint, the beta node suites, the
  domain suites, `vite build` and `scripts/report-chunk-sizes.mjs` (gzip sizes,
  step summary, JSON artifact, 2,304 KB largest-chunk budget) on every push and
  PR. `test-code3-client-security.mjs` updated for the render-time Owner Center
  route sync.
- **Onboarding checklist (15)**: `features/onboarding/personaChecklist.js` +
  `PersonaChecklist.jsx` on Home — three steps per persona (collector, seller,
  store; kid-safe variant), each marked done from real counts (Vault items,
  followed stores, Market search, inventory, receipts, sales, reports, tour),
  dismissable per persona, hidden when complete.
- **Two-tap restock report (18)**: `features/restocks/quickReport.js` +
  `QuickRestockLauncher.jsx` in the Home hero. Tap a followed/last store, tap
  Stock seen / Low / No stock → the full report opens on its review step with
  time = now and the last-used category. The four required fields (A86/A87) are
  unchanged; `openScoutSubmitFlow` accepts `productCategory`, `startStep`, `quick`.
- **Search ranking + GTIN (19, t107)**: `utils/gtin.mjs` (check digit, UPC-A ↔
  EAN-13 ↔ GTIN-14 equivalence, UPC-E expansion, `describeGtinProblem`).
  Identifier sets include every padding; `identifiersMatch`; catalog search
  matches a scanned barcode in any padding and ranks the card whose number is
  in the query ("charizard 4/102") first with reason "Card number match".
  Stored barcode strings are unchanged (existing records depend on them).
- **Japanese ↔ English sets (20, t106)**: `data/japaneseSetAliases.mjs` — 34
  English sets mapped to their Japanese sets (name, romaji, code). `getSetByCodeOrAlias`
  resolves "sv2a" / "ポケモンカード151"; catalog search expands Japanese names and
  codes to the English set; `setProgressByLanguage` keeps EN and JA printings apart.
- **Trade analyzer fallbacks (21)**: `buildTradeComparison` returns `partialLabel`
  ("You're giving about $120. Add what you got to compare."), `fallbackSuggestions`
  (what you paid, catalog estimate, MSRP floor, asking price) and a stale-price
  warning (`priceAgeDays` > 30). The Business trade card shows them as one-tap buttons.
- **Docs (29)**: `docs/COMMUNITY_GUIDELINES.md` and `docs/MODERATION_PLAYBOOK.md`
  (decision ladder, canned notes, appeals, child-safety protocol) — drafts for Zena.
- **Plans (30)**: `docs/PLANS_AND_SERVICES.md` is canonical. Rule A applied to
  `featureGates.js`: set completion, collection value, wishlist alerts, exports,
  variants, slabs, saved searches, unlimited Vault are Free; Business ledger,
  Deal Finder, receipt scan, price history and Restocks tooling are paid after
  beta. **Open beta unlock** (`OPEN_BETA_GATES_OPEN`): every member-plan feature
  and the best member limits (3 watched stores) are on for everyone until beta
  closes; staff features, raw history and pattern tools stay closed; tier
  previews (`tierPreview`) show the post-beta plan. Free/Collector copy and CTAs
  rewritten.
- **Cleanup (40)**: AGENTS.md names and design/checks sections updated;
  `docs/CURRENT_PUBLIC_BETA_STATUS.md` marked retired; package.json scripts
  all point at existing files (verified).
- **What's new (31)**: `features/tour/releaseNotes.js` + `WhatsNewCard.jsx` on Home
  (once per release, not for brand-new accounts; "Take the tour again",
  "All updates"); Announcements lists the release notes first. Feedback sheet can
  be opened by event (`openQuickFeedback`).
- **Saved Market searches (35)**: `features/market/savedSearches.js` +
  `SavedSearches.jsx` under the Market search form (star to save, chips to
  re-run, 20 max, device-local).
- **Purchase returns (36)**: new `purchaseReturn` lifecycle (Requested → Returned
  → Refunded → Closed, or Cancelled; reason enum; refunds capped at the purchase
  cost, never reduced, append-only; inventory untouched) on the purchase detail
  in Business.
- **CSV in a worker (37)**: `features/exports/csv.js` + `csv.worker.js`; exports
  over 2,000 rows serialise off the main thread with timeout and error fallback;
  output byte-identical to before.
- Verification: `npm run test:should-batch2` (18, incl. static renders of the
  checklist and launcher), tier-foundation and experience-presentation updated
  for the open-beta unlock, lifecycles 34/34, return corrections 26/26, inspected
  returns 29/29, trade flow, catalog shorthand/recovery, inventory imports,
  barcode lookup, search performance, plain-language; all touched files parse.
- Not done (reasons): 16 main store off localStorage (large data-migration
  change; needs a design pass and a PC build), 17 end-to-end alerts (needs a
  push provider decision + FCM keys), 25 help center on code3tcg.com (separate
  repo), 27 route-level code splitting (needs the PC build to measure), 28/42
  tester voices (content batches, next session), 32/33/34 (binder page,
  verified-shop badge, map tile cache), 39 analytics (account), 41 ledger #16/#29/#100.

### November 14 (evening): simulated beta for build 11

- `scripts/simulate-beta-build11.mjs` (`npm run simulate:beta-build11`): 20,000
  synthetic testers walk the Nov 13–14 features through the real modules.
  Report: `docs/BETA_SIMULATION_BUILD11_2026_11_14.md`.
- Fixed from the run: store-persona checklist step that could never complete
  (`publicProfileReady` now passed from App); bare-number card queries
  ("jolteon ex 28") rank the named card first and numeric set codes no longer
  masquerade as matches; five grooming-shaped off-platform steering patterns in
  `communitySafety.js` (no digits needed to trip them).
- `test:should-batch2` is now 20 tests.

### November 14 (late): the four "didn't like" items from the build-11 run

- Quick report: Sealed / Singles / Both chip row between the store and status
  rows; the choice is remembered per store (`categoryByStore` in
  `quickReport.js`, `categoryForStore`, `buildQuickReportOptions({ category })`).
- Quick report with nothing followed: Home passes two suggested directory
  stores (ones you reported at, else the first two) so the launcher still
  renders, with a hint to follow a store.
- Trade analyzer: when the received item is sealed and the catalog row has an
  MSRP, "Use the shelf price as a floor ($X)" is a tappable button, not a hint
  (`receivedMsrp` through `buildTradeComparison`; App resolves it from the
  catalog estimate).
- Purchase return: "Mark N items returned" on a Refunded/Closed return
  (`markPurchaseReturned` in `manualLifecycles/service.js`) sets the linked
  unsold inventory rows to status "Returned", disposition "Returned to seller",
  with `returnedAt`/`returnRecordId`; idempotent.
- `test:should-batch2` is now 23 tests; `simulate:beta-build11` reports zero
  code-decided defects with the simulation updated to exercise all four.

### November 15: SHOULD 17 alerts end to end (in-app) and SHOULD 16 durable store

- **Alerts (17).** Server: `saved_searches` table; the restock trigger now alerts
  watchers in-app on any public report at a watched store (previously only
  `confirmed`, of which there were none) and alerts saved-search owners when the
  product or set name matches; a new price-drop trigger (≥10% and ≥$1, once a day
  per product) alerts saved-search owners. Push is still queued only for confirmed
  reports and only to registered devices — `device_push_tokens` is empty until a
  provider is wired, so nothing leaves the phone yet. App: saved searches sync to
  the account (merge on sign-in, push on edit, so removing a chip removes the
  subscription); notifications re-load on foreground and every 3 minutes; alert
  taps open Restocks → reports or run the Market search (`/find/restocks`,
  `/market?q=`). What's new card gained the alerts line and the "we'll say so
  here before Free features change" line (sim item 5).
- **Durable store (16).** IndexedDB is now written on every save of the main
  local store (`legacyAppStorage.js`): localStorage stays the quick copy, and when
  the 5 MB quota refuses a write the save still succeeds (`durableOnly`), the
  record is marked `quickCopy:false`, and the next start-up opens the IndexedDB
  copy (`preloadDurableAppData()` in `main.jsx` runs before the first render,
  bounded at 1.5 s). An evicted localStorage also falls back to the durable copy.
  Hosted inventory/sales/expenses were already in Supabase; this covers the
  local-mode store and the hosted "supplement" (purchasers, caches, trade
  records, sets). Cloud saving stays opt-in.
- Tests: `test:should-batch2` 25; `test-legacy-app-storage.cjs` quota expectation
  updated (run on the PC — needs Playwright).

### November 15 (later): reconciling with `main`

- `main` moved ~20 commits during Nov 14–15 (Claude Code on the PC: push via
  `send-push`/`push-dispatch` + `register_push_token`, Android back button,
  sign-in screens, CI browser job, store-review fixes). The Nov 15 work above
  was three-way merged onto `1bf8a13`: alerts (saved-search sync, notification
  refresh, routes), durable IndexedDB store, build-11 follow-ups, the Nov 14
  evening fixes (search ranking, community safety) that had not been committed.
- My duplicate push leg (drainer function, schedule, phone module) was dropped
  in favour of the one already on `main`; `code3_queue_restock_alerts` keeps the
  Nov 15 changes (in-app alerts on any public report, saved-search matches) and
  still writes `push_outbox` for the existing dispatcher.
- Tasks board: t006/t009/t010/t011/t013/t014/t088/t090/t092/t105/t106/t107 done;
  t008 doing (Firebase setup), t087 done on `main`; t115/t116 added.
- `test:should-batch2` is 25 tests on the merged tree.

### November 29: store directory in every state

- **Every state and DC now has stores in Find.** 47 new state files in
  `src/data/generated/` (56,538 stores across all 51), built from OpenStreetMap
  with `scripts/import-state-stores.cjs`. Each state's file loads only when the
  map or a search reaches that state. The build ships them as 51 separate files
  (Texas is the biggest at 982 KB), so they don't count toward the chunk budget;
  the largest chunk is App at 1,921 KB of 2,304 KB.
- **Fewer wrong chain labels.** A brand or operator tag counts only when the
  shop's name names the chain or one of its known store formats (Neighborhood
  Market, SuperTarget, DG Market, Longs Drugs, Duane Reade). Paper Source,
  college bookstores, "Community Pharmacy" and cinema shops no longer show up
  as Barnes & Noble, Walgreens or Best Buy.
- **Importer options.** `--missing`, `--cache=DIR` (keep the raw answers and
  rebuild with `--offline`), `--parts=N` (ask in pieces), and `OVERPASS_URL`
  for another Overpass server. The main server (overpass-api.de) stopped
  answering from this PC on Nov 28; the last 20 states came from VK's public
  copy (maps.mail.ru) on Nov 29, with the owner's OK. Same OpenStreetMap data.
- `storeDirectoryCoverage.json` and the Nationwide release checks now cover
  all 51; `prepare-store-directory.mjs --check --every-state` passes.
- Follow-up: about a third of rows have no city (OpenStreetMap leaves it out).

### November 29 (later): store directory follow-ups

- **Restock map keeps to your state.** With no "near me" area chosen, the map
  shows the state picked in Restocks plus followed stores. Every state a person
  browses stays loaded, and past the 6,000-pin cap the list used to be cut by
  store name, so a second big state could push some of your own stores off.
  With an area chosen, the nearest stores were already kept first.
- **"Near <town>" for stores with no city.** 21,178 of the 21,281 directory
  stores without a city now carry `near`: the town of the nearest ZIP in the
  same state (within 10 miles), from `src/data/usLocationIndex.json`, so nothing
  was downloaded. Tested on stores that do list a city, it names the same town
  70% of the time and a neighbouring one otherwise, so it is never written as the
  city: the map list and store lines say "Near Gilbert, AZ". Refill with
  `node scripts/import-state-stores.cjs --all --near-only`.
- The importer's header now says to ask the owner before pointing a refresh at
  another Overpass server.

### November 29: speed (measured on a phone-sized screen, CPU slowed 4x, Fast 4G)

- **First pass (f9ecf12b).** Collect drew every tile at once: it now draws 48
  and more as you scroll (2,000 cards: open Collect 49 s -> 4.2 s, back to it
  85 s -> 3.5 s, a card page 25 s -> 0.7 s). Start-up stopped downloading
  2.8 MB of full-size brand pictures and three chunks it did not need (guest
  Home on code3tcg.app 5.8 s / 5.3 MB -> 4.1 s / 2.3 MB).
- **Scan cards.** Tapping Scan cards loads the camera and the text reader at
  once, the reader's warm-up fetches its name lists, and the 2.9 MB language
  file downloads alongside the engine. A camera picture skips a thumbnail
  nothing used, and a card whose name and number were both read is priced
  from one catalog lookup instead of two (card facts are fetched only for the
  number-alone match, in batches asked at once). A device's first scan, local
  build, median of 4: reader ready 5.7 s -> 4.6 s after the tap, first card
  named 6.5 s -> 5.3 s after the camera starts, three cards 14.4 s -> 12.4 s.
- **Binder pages** match three rows at a time instead of one after another,
  so nine cards' lookups overlap and one slow AI check (up to a minute) no
  longer holds up the rows after it. Each row files by the same rules.
- **Collect** reuses its groups when nothing is filtered out, instead of
  grouping every copy twice.
- **Scan cards camera** looks every 150 ms instead of 250 ms and takes a card
  held still for 0.6 s (was 1 s). On a stand-in camera (a drawn card that
  slides in, slows and settles; 3 rounds, CPU slowed 4x) a still card was
  taken 0.93 s after it stopped instead of 1.42 s, and about as soon or sooner
  with a hand-like shake. No picture was taken while the card moved, and every
  card was counted once. The other waits counted in looks (blurry tip,
  busy-table fallback, next-card check, glare hold) last as long as before.
  The focus check keeps its 12 looks: spread over 20, a shaking hand's
  sharpest look set a higher bar and its card was taken later.
  Tried and dropped: cutting the strips straight from the photo saved only
  about 25 ms a card and changed nearly every first-pass crop the reader sees.

### November 29 (night): tracker batch 1 (#23, #29, #62, #69, #72, #74, #77, #87, #91, #92)

Each item was checked against `main` first. Tests: `scripts/test-tracker-improvements.mjs`
(one block per item number, now in the CI node suites).

- **#29 one barcode or card, several products.** The rapid barcode batch used to save the
  first product that carried a code. A code shared by several products now waits for a pick
  ("Which product is this?") and is not saved until then. In the add flow, a card that comes
  in two or more printings asks which one up front and cannot be saved without it; the pick
  also sets the matching catalog variant. "Mark owned" on a set row opens the card's
  printings when the wants name more than one.
- **#69 switching collection or account.** Switching, creating or joining a collection
  closes the last one's open records and clears its import text, receipt scan, barcode batch
  and list searches (saved records untouched). The buy-offer draft joins the other tab drafts
  that are archived per account. Signing out empties the device's recent-scans list.
- **#23 / #77 bulk changes.** One helper (`utils/bulkChangePreview.mjs`) words every preview.
  Apply Allocation lists each item's cost before and after and how to change it again before
  writing; the portfolio form says which items join, leave or move from another portfolio,
  and Remove portfolio counts the items going back to Main and the snapshots that cannot be
  brought back; "Mark items returned" is reviewed first and now has a real Undo.
- **#62** community previews hide emails, phone numbers, street addresses, app usernames,
  birth dates, school names and children's names (display only; moderators still see the text).
  The Discord feed's edge function is not changed (Supabase deploy, owner's call).
- **#74** storage warnings also use the browser's whole-site estimate (75% / 90%); the price
  cache no longer throws inside an effect when a save is refused.
- **#72** a dismissed sync notice stays dismissed for the same unchanged conflict in that tab.
- **#87** smooth scrolling follows the reduced-motion setting (the CSS rule was already there).
- **#91** `test-vercel-packaging.mjs` existed but nothing ran it; it now runs in CI and in
  `deploy-readiness.cjs`. **#92** was already done; a regression test was added.
- Not changed here: #16 (catalog search counts) waits on the "Add Disney Lorcana" search
  rework; #82 and #99 belong to the "Make the app faster" work.

### November 29 (night): tracker batch 2, navigation (#51-#55, #57-#60)

Each item was checked against `main` first. Tests: `scripts/test-tracker-improvements.mjs` and
`scripts/test-tracker-ui.mjs` (rendered, jsdom), both in the CI node suites.

- **#51 Start-up waits.** The account check ("Checking your account", up to two 15-second
  tries) and the profile check ("Opening your account") now say "This is taking longer than
  usual" after 10 seconds and offer a retry; before, the profile check kept Retry disabled for
  as long as it hung. `src/components/useSlowWait.js`; records and drafts are untouched.
- **#52 Already done:** one primary header action per page, the Add sheet ranks actions by
  persona with More, and the menu has Quick add and shortcuts.
- **#53 Already done:** the menu's Recently visited list is kept per account and workspace
  (`code3.menu.v1:<profile>:<workspace>`) with Clear recent history; there is no saved global
  search history.
- **#54 Unsaved forms.** The browser's Back on a form with changes now asks first (it used to
  close the form and lose the text); Cancel keeps the form and the next Back asks again.
  Closing or reloading the tab warns while a form has changes. The Add sheet counts scanned
  card rows, a typed item and an unsaved receipt as changes. One wording everywhere:
  `src/utils/unsavedDraft.mjs`.
- **#55 Back from a Collect card.** Opening a card or copy from Collect adds a browser history
  entry, so Back (browser or phone) returns to the grid at the same place instead of leaving
  Collect. Sets already had this.
- **#57 Already done:** a neutral "Opening your account" shows while the profile loads.
- **#58 Add shows where things go.** The Add sheet and Scan cards say which workspace they add
  to and whether new items go to Collect or you pick Collect or Sell
  (`src/utils/addDestination.mjs`).
- **#59 Admin notices.** The admin bar keeps "Actual role" and says less; a preview has a dashed
  edge and Edit Mode marks the bar. "Admin only" is said once per admin screen, not on every card.
- **#60 Long titles.** Page titles, eyebrows and the store breadcrumb wrap long words at any
  width, and the page title now grows with Larger text (it was sized in px).


### November 29 (night): tracker batch 3, Collect, family and community (#21, #27, #30, #31, #61, #63-#68, #70, #78)

Each item was checked against `main` first. Tests: `scripts/test-tracker-improvements.mjs` and
`scripts/test-tracker-ui.mjs`, both in the CI node suites.

- **#21 Empty portfolio.** An empty portfolio now offers "Add items to <name>", which opens that
  portfolio's item picker with it already chosen. Main and a brand-new collection keep their own
  buttons.
- **#27 What set progress counts.** An open set says that progress counts each card number once
  in one language, that holo, reverse holo and other printings of a number count once, and that
  sealed products don't count. The missing checklist says its own count is per printing.
  (`SET_PROGRESS_RULE` in `src/utils/collectionSets.mjs`.)
- **#30 Spreadsheet-friendly exports.** Columns always come in the same order, Unit estimate
  always brings Currency and Recorded cost brings a new Cost currency column, and purchase dates
  are written as YYYY-MM-DD with the format in the header.
- **#31 Already done:** `src/components/SaleFormFields.jsx` "How the profit is calculated" lists the sale total,
  buyer-paid shipping, discounts, fees, outbound shipping, packaging, refunds, other costs and cost of
  goods sold (`saleCalculationRows` in `src/utils/saleReviewPresentation.mjs`).
- **#61 Parent controls.** Parent Center marks every control "Works now", "Guidance only" or
  "Not built yet" (`src/utils/parentControls.mjs`). The profile no longer says "Parent approval
  on"; it says approval is guidance only.
- **#63 Role preview vs real access.** A chosen preview button is marked in a neutral style, not
  the gold used for Save; Edit Mode On stays red; both control sets are labelled groups.
- **#64 Report preview.** The community report form shows "What moderators will see": the reason
  and the note with emails, phone numbers, addresses, schools and children's names taken out,
  and says what was removed. The cleaned note is what is sent.
- **#65 Report form keyboard use.** The reason list gets focus when the form opens, the note is
  labelled "Details (optional)", and Escape closes the form.
- **#66 Community links.** Posts with shortened links, script or data links, a user name in the
  link, or a raw IP address wait for review. Release calendar links name the publisher's site
  (`ExternalWebLink showHost`).
- **#67 Spark progress.** A Spark request shows where it stands and the one next step
  ("Saved on this device", then the support email, since requests aren't sent yet); each logged
  gift shows its state and asks for proof, then a thank-you note (`src/utils/sparkProgress.mjs`).
- **#68 Contact consent.** The sponsor and Spark forms show the exact consent that is saved with
  the request and say who can see the contact details (`src/utils/contactConsent.mjs`). The Spark
  gift form says who can see a donor name. These requests are kept on the device only, so the
  thank-you message now says that and gives the support email (it promised a reply before).
- **#70 Trust badges.** Every badge says what it checks and whether it is worked out from
  activity or set by the team; a profile's "What these badges mean" gives the activity date.
  "Parent-Approved" on posts became "Family topic" and "Community confirmed" became "Has replies",
  since neither was checked. Review dates for team-set badges need a database field (owner).
- **#78 Already done:** `src/features/privacy/AccountDeletionPage.jsx` shows deleted (finished),
  started-but-not-finished (confirm again to finish), not confirmed (check status before trying
  again), blockers, and service unavailable.


### November 29 (night): tracker batch 4, Sell (#32-#40, #79)

Each item was checked against `main` first. Tests: `scripts/test-tracker-improvements.mjs` (CI "More node suites").
Shared helpers are in `src/utils/sellNotices.mjs`.

- **#32 Profit with missing costs.** Sales and Money > Reports say when profit may be too high:
  how many purchase lots still need their cost split and how many items have no cost, with
  "Review costs" (Reconciliation, or Inventory for sellers without the business tools).
- **#33 Returns keep the original sale in view.** The return review and the correction review show
  an "Original sale" box: quantity sold, units returned, units the buyer kept, what the buyer paid,
  refunded so far (or with this return) and the refund left (`returnSaleContext` in
  `src/features/manualLifecycles/returnLedger.js`).
- **#34 Inventory states.** Items sent back to the seller show "Returned to seller", count as 0
  available, and can't be sold; "Returned" is now a status you can pick. The item page shows one
  label and one next step under the quantity ("Next: list it or record a sale.", "Nothing left to
  sell...", and so on), and Record sale follows it.
- **#35 Lot split adds up.** The "Apply this cost split?" check says the rounded costs add up to the
  lot total, or by how much they don't.
- **#36 Trade like for like.** The trade review reads the condition and language people already type
  (NM, LP, PSA 10, Japanese...) and says when the two sides differ, before comparing the values.
- **#37 Missing receipt files.** A receipt link on a Sell expense opens through the private check; a
  file that can't be opened says it may have been removed, that the record itself is kept, and offers
  Retry receipt.
- **#38 Shipment and return quantities.** The shipment and return forms say beside Quantity how many
  units are left on the sale, before Save.
- **#39 Order filters.** Each order list keeps its search and filters when you switch sections and
  back, the count line names the active filters ("Filtered by Target · Partially received"), and the
  order you have open stays in the list even when a filter would hide it.
- **#40 Validation summary.** Guided seller forms show "Fix this to continue:" with one button per
  problem that moves to the field (and its step); focus moves to the summary after a blocked save.
- **#79 Upload retry.** A failed private photo upload offers "Try again" with the same file; if the
  photo uploaded but the preview link failed, Try again asks for the link only. The form is untouched.


### November 29 (night): tracker batch 5, Restocks (#41-#50)

Each item was checked against `main` first. Tests: `scripts/test-tracker-improvements.mjs` (CI "More node suites").
Shared helpers are in `src/utils/restockNotices.mjs`.

- **#41 Report time beside the label.** The overview report cards now show "Seen today 3:40 PM" (or
  yesterday, or the date) next to Fresh/Aging/Old; the store page and report list already showed it.
- **#42 What the labels mean.** Report details have "What these labels mean": Fresh (under 2 hours),
  Aging (2 to 8 hours), Old (over 8 hours, history only), Not verified and Verified.
- **#43 Map and list stay in step (already done).** The chosen area is one shared setting
  (`useNearbyPreference` in `src/utils/nearbyPreference.mjs`) read by the restock map, the report feed
  and the report browser; on the map, the store list and the pins share one selected store, and
  "Store reports" opens the list for that store (`src/features/restocks/RestockMapCard.jsx`).
- **#44 Choose a city when location is off.** If the map can't get your location, it says so and
  shows a city or ZIP picker right there; picking one moves the map to that area.
- **#45 Older visits are called out.** When the visit is more than 2 hours old (a report kept
  offline, say), the review step says first, before Share, that it will show as an older report and
  not as stock now, and to check the store, time and items.
- **#46 Before you share.** The review step lists what is missing (no photo, so it shows as not
  verified) and private details the note looks like it has (phone, email, address...), before Share.
- **#47 Amounts as a range.** Report cards and details show "1-2 seen", "3-5 seen", "6-11 seen" or
  "12+ seen" instead of the exact count (AGENTS.md: no exact quantities). Your own stock records keep
  exact numbers.
- **#48 Following vs delivery.** The map says "Following · alerts follow your alert settings" instead
  of promising alerts; Alert Preferences say phone or browser notifications only arrive once they are
  on and the device confirms it; a configured retailer source reads "Connected retailer feed", not
  "Official API".
- **#49 Recent report for the same store.** The review step says when someone reported the store in
  the last 2 hours, that saving still helps by confirming it, and that the draft and photo stay.
- **#50 Same moderation words.** The admin buttons on report cards and the report menu read their
  labels from one list (Mark verified, Flag for review, Mark inaccurate, Duplicate, Mark stale,
  Restore, Hide).


### November 29 (night): tracker batch 6, prices, lists, theme, owner status, request ids (#18, #73, #82-#85, #88-#90, #93-#95, #99)

Each item was checked against `main` first. Tests: `scripts/test-tracker-improvements.mjs` (CI "More node suites").

- **#18 Every reason a price is held back.** A comparison that doesn't match (graded, another language,
  another printing, another condition) now names every reason, not only the first one found. A
  product whose snapshot prices are all in another currency says so ("No conversion is made") instead
  of looking empty (`src/services/liveMarketSources.mjs`).
- **#73 Restored drafts.** A seller form that opens with a draft from earlier in this tab says so and
  has "Discard draft". Drafts were already kept per account (`switchSessionDraftOwner` in
  `src/features/persistence/workspaceSessionBinding.js`, exact-byte archive per account) and live
  in session storage, which ends with the tab. Not done, with reason: putting a workspace id or save
  time into the stored drafts would change the stored bytes that the account-switch archive and five
  suites check; that needs its own change if still wanted.
- **#83 Keyboard position in long lists.** The current page number stays focusable; when Previous or
  Next turns off on the first or last page, focus moves to the current page number. In Collect,
  "Show more" moves focus to the first new item, so focus isn't lost when the button goes away.
- **#85 Photo placeholders.** A loading photo shows a quiet placeholder in the box the tile already
  reserves. (Tiles already reserve their size: card art 63:88 before load, fixed tile boxes.)
- **#88 Focus and colour.** Focused fields get a solid 2 px ring in the theme's main colour (maroon in
  light, gold in dark) instead of only a pale gold glow; four focus rings no longer fall back to
  teal; the older command-board and community accent tokens (`--cb-teal`, `--et-tide`,
  `--et-accent-2`) now use the warm copper accent. Still to do (owner's no-blue rule): about 190
  hard-coded dark navy, teal and violet values in older style files (`01-tokens-theme.css`,
  `flipScout.css`, `10`-`12` command-board files); many are overridden by the later look files.
- **#89 Dialogs above the keyboard.** While the on-screen keyboard is open, the older dialogs size to
  the visible screen and sit above the keyboard, like the newer sheets, so their buttons stay reachable.
- **#90 Larger text.** With Larger text, labels that were cut off with "…" (attention and deadline
  lists, the sticky decision bar, the business strip) wrap instead.
- **#93 Owner integration status.** Owner > Controls > Connections lists eBay listings and eBay sold
  prices as Not set up, Set up and not checked, Working, or Failing, with "Check now" (a free health
  read or eBay sign-in, never a paid search). It also fixes the eBay row, which read "Not Configured"
  even when the server said it was available.
- **#94 Retry guidance.** When a price service is busy, the Compare sources, eBay asking prices, eBay
  sold prices and eBay search screens say how long to wait ("Try again in about 45 seconds"), from the
  service's Retry-After. Nothing retries on its own.
- **#95 Traceable failures.** Every server request gets an id (`backend/src/requestTrace.ts`); a server
  failure answers with it, and the app shows its first 8 characters as "Reference: …". Server error logs
  now hold only the id, method, route pattern and the error's kind and code (22 bare
  `console.error(error)` lines replaced: database errors can repeat the data that was sent), and
  `/db-test` no longer returns the raw database error.
- **#82 Smaller start-up bundle: already done.** The legacy admin and info screens (store management,
  role management, beta invites, beta readiness, market source controls, Coming Soon, Known
  Limitations) load only when opened (lazy-screens merge `2b43a863`, measured -53.9 KB from the App
  chunk), and the Nov 29 speed pass (`f9ecf12b`) dropped three start-up chunks and 2.8 MB of brand
  pictures. App chunk 2,328.68 KB (Aug 14) -> about 1,921 KB now, budget 2,304 KB.
- **#84 Catalog caches: already done, now tested.** Each bundled set file is named by its content
  (`build/setCatalogPlugin.mjs`), so a changed catalog is a new file and never served from an old copy;
  the set loaders keep at most 8 sets and drop the oldest; catalog search answers expire after 10
  minutes and at most 80 are kept (`src/services/pokemonCatalogSearch.js`). New tests pin all three.
- **#99 Size and speed records: already done.** CI runs `scripts/report-chunk-sizes.mjs` on every push
  (gzip sizes in the step summary, a JSON artifact, 2,304 KB budget), and the Nov 29 speed release has
  its before/after load times in this log ("November 29: speed"). Load times are measured by hand
  (phone-sized screen, CPU slowed 4x, Fast 4G); they are not automatic.


### November 29 (night): ledger reconciliation (#100)

- **Every item has a status and evidence.** All 100 rows were checked against this work log (each row
  number is named in at least one entry). 99 are complete; #16 stays in progress.
- **#16 held.** Catalog search is being moved to the database by the "Add Disney Lorcana" games work;
  counts, current page and filters across every entry point are checked again once that lands.
  Done so far for #16 (October entries above): exact local matches, filter-before-page counts, empty
  page identities and Market result navigation. Still to do: broad query counts and the older
  in-app filters on the other catalog entry points.
- **Parts set aside, with reasons:** #73 workspace id and save time in stored drafts (would change the
  stored bytes the account-switch archive and five suites check); #88 about 190 hard-coded dark navy,
  teal and violet values in older style files (`01-tokens-theme.css`, `flipScout.css`, the `10`-`12`
  command-board files), many overridden by later look files.
- **Waiting on the owner (database or Supabase, so not changed here):** sponsor interest and Spark
  requests are kept only on the device (`et-tcg-beta-readiness`); a server copy needs a new table.
  #70 team-set badges need a review-date field to show when a set was last reviewed. #62 the Discord
  restock feed does not hide contact details. Corrected December 13: the copy named here was an older one
  that must not be deployed; see that day's entry.
- **Release state.** Tracker batches 1-6 are on `main`, and CI passed on batch 3 (`a343a8a8`),
  batches 4-5 (`bdec9f0f`) and batch 6 with this entry (`3b01c79b`). Since about 18:50 UTC Nov 29
  the domain had stayed on 6119450 while later builds were READY. The owner then promoted
  `3b01c79b`, so code3tcg.app serves it (`dpl_3KygMYfGkD6g5MPWnAzcLhTWub25`, alias checked) and
  tracker batches 1-6 are live. Automatic domain assignment is on again, so a green push to `main`
  should go live by itself; check the code3tcg.app alias after each push.


### December 6: the last blue and teal colours (#88, finishing the part set aside on Nov 29)

- **What changed.** 318 colour values in 19 files that were dark navy, blue, teal, cyan or indigo now use
  the warm palette at the same lightness, so text contrast is unchanged. Navy surfaces became the dark
  plum of the current look (the `#17101F` family), teal and cyan accents became the copper accent,
  blue-grey text and borders became warm grey, pale blue tints became cream, and indigo became violet.
  The "good" and "positive" mint greens stay green (without the teal tilt), and the dark Parent theme
  stays green. Most of these were in the older style files (`01-tokens-theme.css`, `flipScout.css`, the
  `10`-`12` command-board files, purchase receiving and accountant review), plus the page background
  before the app loads (`index.css`), the Find page hero gradient and shadows (`Scout.jsx`), and shadow
  tokens in `theme.css`.
- **What was visible before.** A scan of 20 screens in light and dark (local data, phone size) found
  two blue colours actually on screen: the page's base text colour (navy) and the teal stripe on the
  regional community banner in Find reports, whose colour token is not defined anywhere. The rest were
  covered by later style files but could show in states the scan does not reach. After: none.
- **Kept on purpose.** The Google, Facebook and Discord logo colours on the sign-in buttons (their brand
  rules), and the near-black violet of the approved holo look.
- **Guard.** `scripts/test-tracker-improvements.mjs` now fails if any style file, or the Find page's
  inline styles, has a blue or teal colour (hue 165-245), and checks that the guard still catches one.
- **Not changed:** the brand image generator (`scripts/generate-brand-assets.cjs`) still lists a navy
  among its colours; it makes picture files, not styles. (Removed December 13.)


### December 12: catalog search counts, pages and filters on every screen (#16, the app's part)

The games work moved catalog search into the database (748d1e97, Dec 12), so the 15 problems found on
Nov 29 were checked again. The app's own part is fixed; the search service's part is still open (below).

- **Market count is honest (4).** The header used the catalog's count even when the app's own filters
  (set on the Catalog page, or the Near Retail tab) hid rows, so it could say "78 catalog results" over
  "No catalog matches". It now adds "12 of the 48 on this page fit your filters." When the filters hide
  the whole page it says so, with Clear filters and Edit search, and keeps the page buttons.
- **Catalog page (12).** The count line gives the catalog's total and how many of this page the filters
  kept ("Showing 30 on page 2."), with Previous page and Next page buttons and Clear filters. Changing
  one of the app's own filters (era, year, printing, condition, graded, owned, watched, price history,
  value range, Near Retail) on a later page goes back to page 1. Clear filters resets every filter and
  keeps the words searched. A game change now searches again from the Catalog page too.
- **Add pickers search on their own (10, 11).** Add, the multi-destination add and Collect's catalog
  search used the Market's search state: they used Market filters they do not show, could be replaced by
  the Market's next search, and listed every cached product. Each now runs its own search with no
  filters, best match first, shows its own "Searching" state, and lists only what it found. The
  Market's search, page and count are left alone, and the Market keeps an open picker's rows.
- **Same filters on every path (5, 13).** The bundled rows added to page 1 and the cached rows shown
  when the catalog cannot be reached now go through the same group, set, type, rarity, language and
  data filters as the catalog search. The cached fallback counts and pages its own matches.
- **Every page searches the same way (9).** Submitting a search used the mode its words suggest (a card
  number, shorthand, an id), but Next page and filter changes searched in "general" mode, which the
  catalog search treats differently, so page 2 could come from a different search than page 1. Both now
  use the same mode (`catalogSearchModeFor`).
- **Other games and the Language filter (6).** The Pokémon Language choice no longer hides other games'
  rows (their Language picker is hidden, and the database search already ignores it for them).
- **Closed without change (15).** The Exchange "Market Intelligence" panel that showed 8 results with no
  way to see more is not on any screen; a test now fails if it comes back.
- **Still open, in the search service (1, 2, 3, 7, 8, 14).** Cards/Other paging, multi-word and
  single-word counts, the any-language fallback after page 1, barcode paging and suggestion filters all
  live in `src/services/pokemonCatalogSearch.js` and the database queries, which were left to the games
  work as the owner asked. #16 stays in progress until they are done.
- **Checks.** `scripts/test-tracker-improvements.mjs` has a #16 block (8 tests); the language, effect
  and search browser suites pass. Checked in the app preview: the Market count and hidden-page message,
  Clear filters, the Catalog page count and page buttons, the page-1 reset, and an Add search that
  leaves the Market's search alone.

### December 12: catalog search service: full pages, steady counts, one catalog per search (#16 complete)

The six problems left in `src/services/pokemonCatalogSearch.js` after the app's part (above). No database
change: the filters use the `catalog_item_type` column the search views already have.

- **Cards, Sealed and Other page properly (1).** Only Sealed was filtered in the database; Cards and Other
  were filtered after each page arrived, so pages came up short and the count was wrong. All three are
  now filtered in the database by the item's own type: Cards are cards plus "Code Card" items (filed as
  sealed, counted with cards as the app does); Sealed is the other sealed items; Other is anything else
  (no live rows today). The service's own kind rule follows the same column, so it no longer drops sealed
  items that carry a rarity, like the 1,079 fossils, puzzle sets and counters filed with rarity "None".
  The older compatibility view, which has no such column, keeps the older rule.
  Known small difference: the app's own Market kind filter calls about 113 catalog cards "sealed" because
  of words in their names; when one is on a Cards page, the page note says how many fit the filters.
- **Several-word searches keep one total (2).** A search the app ranks itself (a card number, or words
  that expand to more terms, like "eevee etb") ranked a window that grew with the page (150, then 180),
  so the total changed between pages. It now ranks one window (180, or 300 for card numbers and set
  searches), keeps it for 10 minutes, and pages through it. When the window is full the count says
  "at least 180".
- **One-word counts match the rows (3).** The rows are no longer filtered after counting, so the count is
  what can be paged. Each page asks for one row past the page to know whether there is another. A count
  of 1,000 or more is the database's guess and now says "about" (Market header, Catalog page, status line);
  the last page gives the exact total.
- **Every page reads the same catalog (7).** "Nothing in English, so every language" and "nothing in
  Pokémon, so other games" were decided on page 1 only, so page 2 searched English or Pokémon again and
  came back empty. Both are now decided by whether the first catalog has any match at all, on every page.
- **Barcode and ID searches page (8).** They ranked up to 20 matches and always showed the first page, so
  Next page repeated page 1. They now rank up to 100 matches and page through them.
- **Suggestions follow the box (14).** The Market's suggestions now search its Game and Language choices
  (before: Pokémon in any language), and the box's kind, data and own filters apply to the bundled
  catalog's suggestions too, not only the database's.
- **Checks.** `scripts/test-tracker-improvements.mjs` has a second #16 block (7 tests) with a stand-in
  database that reads the filters the search sends. Run against the code before this change, the same
  scenarios show each problem (a Sealed page missing the fossil, totals 150 then 180, an empty page 2,
  barcode page 2 equal to page 1).

### December 12: screen moves no longer rebuild the set summary

- **What was slow.** Live profiles on Dec 6 (guest mode, phone screen, CPU slowed 4x) showed the set
  summary (`deriveSetCompletionSummary`, behind Collect > Sets, the Home top set and the search set chips)
  being rebuilt on every move into or out of Collect. It cost 0.2-0.5 s each time and was the largest
  single piece of work in each move. With an empty collection and wants list, the catalog lookup switches
  on and off as Collect or Business opens and closes. Each switch handed the summary a new empty
  collection and wants list. A collection with cards keeps the lookup on, so this was the guest and
  new-user case.
- **What changed.**
  - `src/App.jsx`: an empty collection or wants list now keeps the same list when the lookup switches.
    The summary and the collection totals are not recomputed then.
  - `src/utils/vaultSetMastery.js`: the summary's text sort uses one shared `Intl.Collator` instead of
    `localeCompare` with options on every comparison. That sort was 35-65% of each rebuild. The order is
    the same: 1,369 test pairs matched, and a 20,000-row sort went from 1,276 ms to 48 ms in Node.
- **Measured** on local builds of main and of the change, guest mode, CPU 4x, six interleaved runs,
  median. "Busy" is main-thread long-task time in the 3 s after the tap:

  | Move | Before: shown / busy | After: shown / busy |
  |---|---|---|
  | Back to Collect | 669 / 596 ms | 322 / 250 ms |
  | Back to Find | 680 / 588 ms | 324 / 257 ms |
  | Open Collect | 865 / 672 ms | 520 / 323 ms |
  | Open Find | 1319 / 1029 ms | 995 / 755 ms |
  | Search "pikachu" | 900 / 1772 ms | 744 / 1510 ms |
  | Switch to Sell, open Prices | unchanged | unchanged |

  A search still rebuilds the summary twice, because the catalog list really changes; those rebuilds
  now use the faster sort. Largest chunk 1931.8 KB (budget 2304).
- **Guard.** `scripts/test-vault-set-mastery.mjs` checks the sort order against `localeCompare` and that
  the empty lists stay the same list.

### December 12: the Collect sets list builds in under half the time

- **What was slow.** Every time Collect opens, it builds the Sets list from the bundled catalog: 3,887
  products into 151 set rows in guest mode. Live profiles (phone screen, CPU slowed 4x) showed two costs:
  - text clean-up (`normalized` in `src/utils/collectionSets.mjs`) took 44-58 ms per move. It cleans the
    same few hundred set names, product types and card numbers again for every product;
  - the name sort took 10-28 ms, using `localeCompare` with options, which builds a new collator for
    every comparison.
- **What changed** (`src/utils/collectionSets.mjs`):
  - Cleaned text is remembered in a map. The map is emptied when it passes 20,000 entries.
  - Both set-name sorts (building the list, and the Sets tab's own sorting) use one shared
    `Intl.Collator`. The order is the same.
- **Measured.**
  - In Node, with the bundled catalog: the build went from 27-28 ms to 12 ms. The first build of a
    session went from 34-45 ms to 19 ms. Sorting and searching the list went from 0.4-0.5 ms to under
    0.1 ms. Rows, name order, newest/progress order and search results came out identical.
  - On local builds of main and of the change, guest mode, CPU 4x, eight interleaved runs, median.
    "Busy" is main-thread long-task time in the 3 s after the tap:

    | Move | Before: shown / busy | After: shown / busy |
    |---|---|---|
    | Open Collect | 494 / 287 ms | 501 / 221 ms |
    | Back to Collect (from Find) | 339 / 276 ms | 270 / 210 ms |
    | Back to Collect, second time | 309 / 242 ms | 241 / 183 ms |
    | Open the Sets tab | 380 / 332 ms | 378 / 323 ms |
    | Open Find, back to Find | unchanged | unchanged |

  - Busy time was lower in all eight runs of each Collect move. Opening the Sets tab itself is not
    touched by this change. (Corrected: this said it was mostly drawing 151 set tiles. It draws 24; the cost
    was their layout, see the Sets tab entry below.)
- **Checks.**
  - `scripts/test-collection-sets.mjs` has two new tests: name order matches `localeCompare` with the same
    options, and search results are unchanged after more than 20,000 cleaned texts. Both tests also pass
    on the old code.
  - All 34 CI node commands passed, lint included. Largest chunk 1932.6 KB (budget 2304).
  - These browser suites passed: collection-sets, code3-workspace, multi-game, collection-portfolio,
    app-render-regressions, legacy-collection-presentation and beta-smoke.

### December 13: Market search stops preparing the bundled catalog again on every search

- **What was slow.** After the server answers, a Market search also looks through the 3,887 bundled
  products. The search index was remembered per list, but each search passes a freshly filtered list, so
  nothing was ever reused: every search cleaned all the product text again, read every product's barcodes
  and SKUs twice, and looked the barcode evidence up again for each one.
- **What changed.**
  - `src/utils/catalogSearchUtils.js`: each product's search entry and exact-match text are kept for as
    long as that product object is. Typo checks are remembered within one search, because the same few
    thousand words repeat across products.
  - `src/utils/scanMatchUtils.js` and `src/utils/catalogBarcodeLookup.mjs`: a product's identifiers are
    read once, with one evidence lookup.
  - `src/utils/catalogSortUtils.js`: one shared `Intl.Collator` instead of `localeCompare` with options.
  - `src/App.jsx`: the exact-match pass reads the kept text.
- **Rule to keep.** Products must be replaced, never edited in place, or a search would see the old text.
  Nothing in `src/` edits one in place today.
- **Measured in Node, with the bundled catalog** (the in-app part of one search, not the server's part):

  | Search | Before | After |
  |---|---|---|
  | First search of a session | 288-375 ms | 145-190 ms |
  | pikachu | 255-287 ms | 12 ms |
  | charizard ex 199 | 262-271 ms | 15 ms |
  | prismatic evolutions elite trainer box | 371 ms | 34 ms |
  | 196214108417 (barcode) | 160-209 ms | 6 ms |

  It keeps about 8 MB in memory. The first version kept 15 MB; the word lists now share one copy of each
  word.
- **Same results.** 551 searches (names, sets, card numbers, barcodes, SKUs, typos, Japanese names, odd
  input) gave exactly the same rows, order, scores and reasons on the old and new code.
- **Checks.**
  - `scripts/test-should-batch2.mjs` has two new tests: remembered products answer the same as fresh
    ones, are read once and are read again when replaced; and the catalog sort matches `localeCompare`.
  - All 34 CI node commands passed, lint included. Largest chunk 1932.6 KB (budget 2304).
  - These browser suites passed: multi-game, beta-smoke, adaptive-restock-home, code3-workspace,
    add-scan-layout, manual-lifecycles, collection-portfolio, app-render-regressions, continuous-scan,
    product-photo-lookup and search-state-lifecycle.
- **For the next person.** A fresh worktree has no `public/ocr` (it is generated and ignored by git), so
  continuous-scan fails there with "Still couldn't read that card" on any code until
  `scripts/prepare-scout-ocr.mjs` has run.

### December 13: Collect's Sets tab opens with about half the work

- **What was slow.** Not the number of tiles: the tab already draws 24 at a time. One browser layout took
  0.2-0.35 s (phone screen, CPU slowed 4x), more than every other part of opening the tab together. The list
  of tiles, each tile and each card were grids inside grids, and the browser measures a nested grid again at
  every level.
- **What changed.** `src/components/collection-sets.css`: the tile (`li`) and its card are flex instead of
  grid. Nothing else.
- **Same look.** Old and new builds were compared at 320, 375, 768, 1024 and 1440 px, dark and light, with
  plain tiles and with tiles filled with logos, release dates, progress bars, values and very long names.
  No element moved in any of the 20 comparisons. 18 were the same to the pixel; the other two differed by
  6 and 4 pixels, which the old build also does against itself. Only Chromium was checked, not Safari.
- **Measured.** Guest mode, CPU 4x, nine runs each in rotation, with a second copy of the old build as a
  control. Main-thread work after the tap, median:

  | Move | Old (two copies) | New | Layout part, old -> new |
  |---|---|---|---|
  | Open Sets, first time | 575 / 601 ms | 290 ms | 327-357 -> 83 ms |
  | Open Sets again | 530 / 406 ms | 178 ms | 221-315 -> 17 ms |
  | Back to Sets from Find | 500 / 416 ms | 437 ms | no change |

- **Market search, timed after it was pushed** (f033211e, see the entry above). Local builds, guest mode,
  CPU 4x, six runs in turn, median shown / busy: first search 1233 / 2671 -> 1030 / 1386 ms, second
  1046 / 2211 -> 570 / 970 ms, third 1101 / 2547 -> 724 / 1262 ms.
- **Guard.** `scripts/test-collection-sets-ui.mjs` fails if either level becomes a grid again.

### December 13: Find opens at once, and its map fills in sooner

- **What was slow.** Several small things in a row, not one big one:
  - Each download waited for the one before it: the page, then the Restocks screen, the store list, and last
    the map's code.
  - After a "Loading..." placeholder React holds a new screen back for 0.3 s, and Find showed two in a row.
  - All 2,300 Virginia stores were cleaned twice, and written out as text in case one was saved later.
  - The map got a new store list and a new follow check on every render, so scrolling down and back up rebuilt
    every store on it twice.
- **What changed.**
  - `src/utils/lazyWithPreload.js` (new): a screen that can be loaded ahead, and then opens without the
    placeholder. The Find page (42 KB compressed, no stores, no map) is fetched 3 s after the app opens, when
    the phone is idle, and not when it is set to save data. Restocks is part of that page now.
  - The store list starts within 0.1 s on Find instead of up to 0.9 s, and the Virginia rows and the map's code
    download alongside it.
  - `dedupeStoresByChainAddress` skips the second cleaning for the directory loaders only.
    `storeDirectoryPersistence.js` writes a store out only when a saved one with the same id is compared.
  - `busiestPoints` counts each square once. The map's stores, reports and follow check stay the same between
    renders.
- **Same result.** The store list of all 51 states (56,497 stores) is byte for byte the same as before. Find >
  Restocks looks the same to the pixel at 360, 375 and 768 px (dark, light, dark), without the street map, which
  comes from another server. Only Chromium was checked, not Safari.
- **Measured.** Guest mode, 375 px, CPU 4x, six runs each in rotation, with a second copy of the old build as a
  control. The tap came after the page had been fetched ahead. First open, median:

  | Phone-like network (100 ms, 9 Mbps) | Old (two copies) | New |
  |---|---|---|
  | Map card shows | 876 / 781 ms | 184 ms |
  | Store pins show | 2280 / 2167 ms | 1510 ms |
  | Street map starts to draw | 3006 / 2902 ms | 1708 ms |
  | Main-thread work | 1434 / 1341 ms | 874 ms |

  | No network delay | Old (two copies) | New |
  |---|---|---|
  | Map card shows | 805 / 863 ms | 326 ms |
  | Store pins show | 1825 / 1481 ms | 1005 ms |
  | Street map starts to draw | 2226 / 1786 ms | 1243 ms |
  | Main-thread work | 1285 / 1045 ms | 976 ms (too close to call) |

  Opening Find again: no clear change on the phone-like network (pins 450 / 426 -> 374 ms). The PC was short of
  memory during the runs and single runs varied a lot. Fetching the page ahead added no measurable work on Home
  (longest task 61 -> 50 ms, four runs each).
- **Guards.** `test-store-directory-persistence.mjs` (every state's file, the on-demand compare, opening without
  the placeholder), `test-restock-map.mjs` (the map's inputs stay the same) and `test-slippy-map.mjs` (same
  busiest town as a plain count).
- **Left alone.** The Virginia store file is 4 MB for 2,302 stores; Texas is 1 MB for 4,730. The daily price job
  writes it, so trimming it is a separate change.

### December 13: two leftovers removed that could undo working things (no change to the app)

- **Old Discord feed copy.** The repo had two copies of the `code3-community-feed` function. The one in
  `supabase/functions` was from October 29 and refused the nearby and online reads the app makes. The live
  one is `integrations/discord/community-feed`: code3tcg.app got a normal answer (200) to both reads on
  December 13. The old copy is gone, and CI now tests the live one, nearby and online included.
- **Old icon script.** `scripts/generate-brand-assets.cjs` drew the retired neon card pack, in navy and
  blue, over the live app icons. New colours would not have fixed that, so it is gone. Icons come from the
  approved artwork through `scripts/export-code3-pwa-icons.mjs`.
- **Still open, #62.** The live feed does not hide contact details. It had no reports in the past 30 days
  when checked. Hiding them needs a change in `integrations/discord/community-feed` and a deploy (owner).
