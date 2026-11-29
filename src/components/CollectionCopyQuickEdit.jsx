import { useEffect, useLayoutEffect, useRef, useState } from "react";
import CardScanRowDetails from "./CardScanRowDetails.jsx";
import { copyDetailsRow } from "../utils/copyQuickEdit.mjs";

// Nov 28 2026 (simpler app): change a saved card's condition, printing, grade or language
// right on its card page, with the same one-tap buttons as the scanner. A tap saves on its
// own a moment later (typing a certificate number saves once you stop), so there is no
// separate form or Save button to find.
export default function CollectionCopyQuickEdit({ record, title = "this card", onSave, delay = 600 }) {
  const [draft, setDraft] = useState(() => copyDetailsRow(record));
  const [status, setStatus] = useState("");
  const pending = useRef({});
  const timer = useRef(null);
  const latest = useRef({ record, onSave });
  useLayoutEffect(() => { latest.current = { record, onSave }; });

  const flush = useRef(null);
  useLayoutEffect(() => {
    flush.current = async () => {
      clearTimeout(timer.current);
      timer.current = null;
      const patch = pending.current;
      pending.current = {};
      if (!Object.keys(patch).length) return;
      setStatus("Saving…");
      try {
        const saved = await latest.current.onSave?.(latest.current.record, patch);
        setStatus(saved ? "Saved" : "Not saved. Try again.");
        if (!saved) setDraft(copyDetailsRow(latest.current.record));
      } catch (error) {
        setStatus(error?.message || "Not saved. Try again.");
        setDraft(copyDetailsRow(latest.current.record));
      }
    };
  }, []);
  // Leaving the page right after a tap still saves it.
  useEffect(() => () => { if (timer.current) flush.current?.(); }, []);

  const change = (patch) => {
    setDraft((current) => ({ ...current, ...patch }));
    pending.current = { ...pending.current, ...patch };
    setStatus("");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush.current?.(), delay);
  };

  return <div className="collection-copy-quick-edit">
    <CardScanRowDetails row={draft} cardTitle={title} onChange={change} />
    <p className="collection-copy-quick-edit__status" role="status" aria-live="polite">{status}</p>
  </div>;
}
