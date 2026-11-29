// #58 (Nov 29 2026): the global Add sheet says which workspace it adds to and where new
// records go, so nobody adds a card to the wrong collection or to Sell by mistake.

const clean = (value) => String(value ?? "").trim();

/**
 * One plain line for the top of the Add sheet.
 * `sellerTools` is true only when the person can add to Sell and a business workspace exists.
 */
export function addDestinationNote({ workspaceName = "", businessName = "", sellerTools = false } = {}) {
  const workspace = clean(workspaceName) || "your collection";
  const business = clean(businessName);
  if (!sellerTools) return `Adding to ${workspace}. New items go to Collect.`;
  if (!business || business === workspace) return `Adding to ${workspace}. You pick Collect or Sell for each item.`;
  return `Adding to ${workspace}. You pick Collect or Sell for each item; items to sell go to ${business}.`;
}
