// Owner-only integration status (tracker #93, Nov 29 2026). Nothing is checked until the owner asks,
// and each check is a free health read, never a paid search.
import { useState } from "react";
import { SecondaryButton, StatusBadge } from "../../components/operations/OperationsUI.jsx";
import { getEbayHealth, getEbaySoldHealth } from "../flipScout/ebayClient.js";
import { ebayBrowseState, soldPricesState } from "./integrationStatus.mjs";

export default function IntegrationStatusList({ ebayHealth = null }) {
  const [ebayCheck, setEbayCheck] = useState(null);
  const [sold, setSold] = useState(null);
  const [busy, setBusy] = useState("");
  async function run(key, task, save) {
    setBusy(key);
    try { save(await task()); } catch (error) { save({ ok: false, failed: true, message: error?.message || "" }); } finally { setBusy(""); }
  }
  const rows = [
    { key: "ebay", name: "eBay listings", state: ebayBrowseState(ebayCheck || ebayHealth), check: () => run("ebay", () => getEbayHealth({ verify: true }), setEbayCheck) },
    { key: "sold", name: "eBay sold prices", state: soldPricesState(sold), check: () => run("sold", () => getEbaySoldHealth(), setSold) },
  ];
  return <section className="owner-integration-status" aria-labelledby="owner-integration-status-title" data-integration-status="true">
    <h3 id="owner-integration-status-title">Integration status</h3>
    <p>Set up is not the same as working. Check now reads the server's settings or signs in to the provider; it never runs a paid search.</p>
    <ul>{rows.map((row) => <li key={row.key} data-integration={row.key} data-integration-state={row.state.key}>
      <div><strong>{row.name}</strong><span>{row.state.detail}</span></div>
      <StatusBadge tone={row.state.tone}>{row.state.label}</StatusBadge>
      <SecondaryButton aria-label={`Check ${row.name} now`} disabled={Boolean(busy)} onClick={row.check}>{busy === row.key ? "Checking…" : "Check now"}</SecondaryButton>
    </li>)}</ul>
  </section>;
}
