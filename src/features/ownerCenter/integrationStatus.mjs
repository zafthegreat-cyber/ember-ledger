// Owner integration status (tracker #93, Nov 29 2026): one plain state per provider, so a key that is
// merely set up is never shown as working. Not set up: the server has no settings for it. Set up, not
// checked: settings exist but nothing has proved they work. Working: a check passed. Failing: the last
// check failed. The checks are free health reads; none runs a paid search.
const STATES = {
  failing: { key: "failing", label: "Failing", tone: "danger" },
  missing: { key: "missing", label: "Not set up", tone: "neutral" },
  working: { key: "working", label: "Working", tone: "success" },
  unchecked: { key: "unchecked", label: "Set up, not checked", tone: "warning" },
  unknown: { key: "unknown", label: "Not checked", tone: "neutral" },
};

export function integrationState({ configured = null, verified = false, failed = false } = {}) {
  if (failed) return STATES.failing;
  if (configured === false) return STATES.missing;
  if (configured && verified) return STATES.working;
  if (configured) return STATES.unchecked;
  return STATES.unknown;
}

/** eBay listings: `configured` from the server, `healthy: true` only after Check now signs in to eBay. */
export function ebayBrowseState(health) {
  if (!health) return { ...STATES.unknown, detail: "Not checked yet." };
  const failed = health.failed === true || (health.ok === false && health.configured !== false);
  const configured = typeof health.configured === "boolean" ? health.configured : null;
  const state = integrationState({ configured, verified: health.healthy === true, failed });
  const detail = state.key === "working" ? "Signed in to eBay on the last check."
    : state.key === "unchecked" ? "Settings are on the server. Check now signs in to eBay to prove they work."
      : state.key === "missing" ? "The server has no eBay settings yet."
        : state.key === "failing" ? "The last check failed. Searches stay off until a check passes."
          : String(health.message || "Not checked yet.");
  return { ...state, detail };
}

/** eBay sold prices: the health read only shows the settings; a real search is what proves it works. */
export function soldPricesState(health) {
  if (!health) return { ...STATES.unknown, detail: "Not checked yet." };
  if (health.failed === true || health.ok === false) return { ...STATES.failing, detail: "The server could not be reached for this check." };
  const state = integrationState({ configured: Boolean(health.configured) });
  return { ...state, detail: state.key === "missing" ? "The server has no sold-price settings yet." : "Settings are on the server. The first sold-price search proves they work." };
}
