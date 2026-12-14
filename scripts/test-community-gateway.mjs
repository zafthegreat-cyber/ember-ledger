// The restock feed that runs live is integrations/discord/community-feed. Its own tests need the
// shared place list beside it, which git ignores there, so this runs them on a copy with the list added.
import test from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const work = mkdtempSync(join(tmpdir(), "code3-community-feed-"));
process.on("exit", () => rmSync(work, { recursive: true, force: true }));
cpSync(repo("integrations/discord/community-feed"), join(work, "community-feed"), { recursive: true });
copyFileSync(repo("src/data/usLocationIndex.json"), join(work, "community-feed/usLocationIndex.json"));
copyFileSync(repo("src/utils/nationwideLocation.mjs"), join(work, "community-feed/nationwideLocation.mjs"));
cpSync(repo("integrations/discord/test/community-feed.test.mjs"), join(work, "test/community-feed.test.mjs"));
await import(pathToFileURL(join(work, "test/community-feed.test.mjs")));

// An older copy lived in supabase/functions until Dec 13 2026. It refused the nearby and online reads the
// app makes, so publishing it would have broken the feed.
test("the restock feed has one copy, the one that runs live", () => {
  assert.equal(existsSync(repo("supabase/functions/code3-community-feed")), false);
});
