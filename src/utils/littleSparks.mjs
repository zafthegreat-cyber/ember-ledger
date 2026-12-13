// Dec 13 2026: families ask for help with one form, the Spark form. The Little Sparks form that used
// to be in Settings is gone, but a request someone already sent keeps its place in the admin queue and
// its answer in Settings > Account. The server's rules for those requests are in
// supabase/migrations/20261213220000_little_sparks_private_review.sql.

/** True when the server functions are not there yet, so the rest of the account can still load. */
export function littleSparksNotReady(error) {
  return ["42883", "PGRST202"].includes(String(error?.code || ""));
}
