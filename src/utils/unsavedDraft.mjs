// #54 (Nov 29 2026): one wording and one rule for "this form has something the person typed".
// Escape, Cancel, the browser's Back button and closing or reloading the tab all ask before
// an unsaved form is thrown away; "Cancel" in the browser's dialog keeps the form open.

export const UNSAVED_FORM_PROMPT = "Discard your unsaved changes? Choose Cancel to keep editing.";

const filled = (value) => String(value ?? "").trim() !== "";

/** Scanned or typed card rows in the Add sheet count the same way saving them does. */
export function scannedRowsToSave(rows = []) {
  return (Array.isArray(rows) ? rows : []).filter((row) => row && (filled(row.cardName) || row.matchedProduct || String(row.cardNumber || "").includes("/")));
}

/**
 * True when the global Add sheet holds something not saved yet: scanned card rows, a typed
 * item, an unsaved receipt or an unsaved restock screenshot report. Moving between screens
 * or searching does not count.
 */
export function quickAddHasDraft(wizard) {
  if (!wizard || typeof wizard !== "object") return false;
  if (scannedRowsToSave(wizard.cardScanRows).length) return true;
  if (["manualItemName", "manualSetName", "manualCardNumber", "manualAmountPaid", "manualNote"].some((key) => filled(wizard[key]))) return true;
  if (!wizard.receiptSaved && ["receiptMerchant", "receiptTotal", "receiptPhotoUrl", "receiptNote"].some((key) => filled(wizard[key]))) return true;
  if (!wizard.scoutScanSavedReport && ["scoutScanSourceText", "scoutScanItems", "scoutScanNotes", "scoutScanPhotoUrl"].some((key) => filled(wizard[key]))) return true;
  return false;
}

/**
 * The page-close warning. Browsers show their own words; returning true from the handler's
 * point of view means "ask". Kept here so the rule can be tested without a browser.
 */
export function warnBeforeUnload(event) {
  if (!event) return;
  event.preventDefault?.();
  // Older Chrome and Safari need returnValue set to show the prompt.
  event.returnValue = "";
}
