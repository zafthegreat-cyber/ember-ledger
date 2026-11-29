import { readFile, writeFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { STORE_DIRECTORY_STATES } from "../src/data/storeStates.js";

export async function storeDirectoryManifest(root = process.cwd()) {
  const files = new Set(await readdir(resolve(root, "src/data/generated")));
  const directories = {};
  for (const state of STORE_DIRECTORY_STATES) {
    if (!files.has(state.file)) continue;
    const bytes = await readFile(resolve(root, "src/data/generated", state.file));
    const rows = JSON.parse(bytes.toString("utf8"));
    if (!Array.isArray(rows) || !rows.length || rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) throw new Error(`${state.code}: the cached store directory is invalid. Existing files were not changed.`);
    // Hash the rows, not the file's spacing: Git checks out CRLF on Windows and
    // LF on Linux, and the daily price job rewrites virginiaStores.json with its
    // own indentation. The same stores pass the release checks either way.
    const canonicalText = JSON.stringify(rows);
    directories[state.code] = { file: state.file, count: rows.length, sha256: createHash("sha256").update(canonicalText).digest("hex") };
  }
  return { version: 1, directories };
}

export async function prepareStoreDirectory({ root = process.cwd(), check = false } = {}) {
  const manifest = await storeDirectoryManifest(root);
  const target = resolve(root, "src/data/storeDirectoryCoverage.json");
  const expected = `${JSON.stringify(manifest, null, 2)}\n`;
  const current = await readFile(target, "utf8").catch(error => { if (error.code !== "ENOENT") throw error; return ""; });
  const matches = current.replace(/\r\n/g, "\n") === expected;
  if (check && !matches) throw new Error("The directory coverage manifest needs updating. Run node scripts/prepare-store-directory.mjs.");
  if (!check && !matches) await writeFile(target, expected);
  return manifest;
}

// --every-state fails when any of the 50 states or DC has no store directory.
if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  const manifest = await prepareStoreDirectory({ check: process.argv.includes("--check") });
  const missing = STORE_DIRECTORY_STATES.filter((state) => !manifest.directories[state.code]).map((state) => state.code);
  const stores = Object.values(manifest.directories).reduce((sum, entry) => sum + entry.count, 0);
  console.log(`Store coverage checked: ${Object.keys(manifest.directories).length} of ${STORE_DIRECTORY_STATES.length} states and DC have a store directory (${stores.toLocaleString("en-US")} stores). No prices or owner records changed.`);
  if (missing.length) console.log(`No store directory yet: ${missing.join(", ")}.`);
  if (process.argv.includes("--every-state") && missing.length) {
    console.error("Every state and DC needs a store directory. Run node scripts/import-state-stores.cjs --missing.");
    process.exit(1);
  }
}
