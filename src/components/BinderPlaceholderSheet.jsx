import { useId, useMemo, useState } from "react";
import { BottomSheet, PrimaryButton, QuietButton } from "./operations/OperationsUI.jsx";
import { exportFile } from "../native/nativeFiles.js";
import { defaultPlaceholderPaper, formatPageList, hasSeveralPrintings, layoutPlaceholderSheets, PLACEHOLDER_PAPERS, placeholderFilename, placeholderSlots } from "../utils/binderPlaceholders.mjs";
import "./binder-placeholders.css";

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const PICK_PAGE = 40;

function Choices({ legend, name, value, onChange, options }) {
  return <fieldset className="binder-placeholder-choices"><legend>{legend}</legend>{options.map(option => <label key={option.value} className="binder-placeholder-choice"><input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} /><span><strong>{option.label}</strong>{option.detail ? <small>{option.detail}</small> : null}</span></label>)}</fieldset>;
}

// Card-sized slips that hold each card's binder pocket until the card arrives.
export default function BinderPlaceholderSheet({ open = true, onClose, entries = [], setName = "" }) {
  const id = useId();
  const [cards, setCards] = useState("missing");
  const [printings, setPrintings] = useState("card");
  const [arrangement, setArrangement] = useState("pockets");
  const [paper, setPaper] = useState(() => defaultPlaceholderPaper(globalThis.navigator?.language));
  const [picked, setPicked] = useState([]);
  const [pickQuery, setPickQuery] = useState("");
  const [pickLimit, setPickLimit] = useState(PICK_PAGE);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const severalPrintings = useMemo(() => hasSeveralPrintings(entries), [entries]);
  const slots = useMemo(() => placeholderSlots(entries, { printings: severalPrintings ? printings : "card" }), [entries, printings, severalPrintings]);
  const layout = useMemo(() => layoutPlaceholderSheets(slots, { cards, picked, arrangement }), [slots, cards, picked, arrangement]);
  const missingCount = slots.filter(slot => !slot.owned).length;
  const pickedSet = new Set(picked);
  const needle = pickQuery.trim().toLowerCase();
  const pickable = needle ? slots.filter(slot => [slot.number, slot.name, slot.printing].join(" ").toLowerCase().includes(needle)) : slots;
  const unit = severalPrintings && printings === "each" ? "printing" : "card";
  const change = setter => value => { setter(value); setMessage(""); };

  async function makePdf() {
    if (busy || !layout.slipCount) return;
    setBusy(true); setMessage("");
    try {
      const { buildPlaceholderPdf, createCanvasTextRasterizer } = await import("../utils/binderPlaceholderPdf.mjs");
      const bytes = await buildPlaceholderPdf({ setName, sheets: layout.sheets, paper, rasterizer: createCanvasTextRasterizer() });
      const result = await exportFile({ blob: new Blob([bytes], { type: "application/pdf" }), filename: placeholderFilename(setName) });
      setMessage(result.shared ? "Share sheet closed. Open the PDF in a PDF or print app and print it at 100% (Actual size)." : "PDF downloaded. Open it and print at 100% (Actual size).");
    } catch (error) {
      setMessage(error?.name === "AbortError" ? "Cancelled. No PDF was saved." : "The PDF could not be made. Please try again.");
    } finally { setBusy(false); }
  }

  const summary = !layout.slipCount ? (cards === "picked" ? "Pick at least one card to print." : cards === "missing" ? "You have every card in this set, so there is nothing to print." : "This set has no card list to print yet.")
    : `${plural(layout.slipCount, "slip")} on ${plural(layout.sheetCount, "sheet")}${arrangement === "pockets" && layout.binderPages.length ? ` · for binder ${layout.binderPages.length === 1 ? "page" : "pages"} ${formatPageList(layout.binderPages)}` : ""}`;

  return <BottomSheet open={open} title="Print placeholders" onClose={busy ? undefined : onClose} className="binder-placeholder-sheet">
    <p className="binder-placeholder-intro">A placeholder is a card-sized slip that holds a card’s pocket in your binder until you get the card.</p>
    <Choices legend="Which cards" name={`${id}-cards`} value={cards} onChange={change(setCards)} options={[
      { value: "missing", label: "Cards I’m missing", detail: plural(missingCount, unit) },
      { value: "all", label: "Whole set", detail: plural(slots.length, unit) },
      { value: "picked", label: "Cards I pick", detail: cards === "picked" ? `${picked.filter(key => slots.some(slot => slot.key === key)).length} picked` : "" },
    ]} />
    {cards === "picked" ? <div className="binder-placeholder-picks">
      <label className="binder-placeholder-find">Find a card<input type="search" value={pickQuery} placeholder="Name or number" onChange={event => { setPickQuery(event.target.value); setPickLimit(PICK_PAGE); }} /></label>
      <div className="binder-placeholder-pick-actions"><QuietButton onClick={() => setPicked(slots.filter(slot => !slot.owned).map(slot => slot.key))}>Pick missing cards</QuietButton><QuietButton disabled={!picked.length} onClick={() => setPicked([])}>Clear picks</QuietButton></div>
      <ul aria-label="Cards to print">{pickable.slice(0, pickLimit).map(slot => <li key={slot.key}><label><input type="checkbox" checked={pickedSet.has(slot.key)} onChange={event => { setMessage(""); setPicked(current => event.target.checked ? [...current, slot.key] : current.filter(key => key !== slot.key)); }} /><span><strong>{slot.number ? `${slot.number} · ` : ""}{slot.name}</strong><small>{[slot.printing, slot.owned ? "You have this one" : ""].filter(Boolean).join(" · ")}</small></span></label></li>)}</ul>
      {!pickable.length ? <p className="binder-placeholder-note">No cards match “{pickQuery}”.</p> : null}
      {pickable.length > pickLimit ? <QuietButton onClick={() => setPickLimit(limit => limit + PICK_PAGE)}>Show more cards ({pickable.length - pickLimit} more)</QuietButton> : null}
    </div> : null}
    {severalPrintings ? <Choices legend="Printings" name={`${id}-printings`} value={printings} onChange={change(setPrintings)} options={[
      { value: "card", label: "One slip per card", detail: "One pocket for each card number." },
      { value: "each", label: "One slip per printing", detail: "A pocket for each printing, such as Reverse Holo, for a master set." },
    ]} /> : null}
    <Choices legend="Layout" name={`${id}-layout`} value={arrangement} onChange={change(setArrangement)} options={[
      { value: "pockets", label: "Match my binder pages", detail: "9 per sheet in set order. Spots for cards you have stay empty, so each slip lines up with its pocket." },
      { value: "packed", label: "Pack slips tight", detail: "No empty spots, so fewer sheets." },
    ]} />
    <Choices legend="Paper" name={`${id}-paper`} value={paper} onChange={change(setPaper)} options={Object.values(PLACEHOLDER_PAPERS).map(option => ({ value: option.id, label: option.label, detail: option.detail }))} />
    <p className="binder-placeholder-summary" role="status">{summary}</p>
    <p className="binder-placeholder-note">Print at 100% or “Actual size”, not “Fit to page”. Each slip is 63 × 88 mm (about 2.5 × 3.5 in), the size of a real card. Black and white, with light lines to cut along.</p>
    <PrimaryButton className="binder-placeholder-make" disabled={busy || !layout.slipCount} onClick={makePdf}>{busy ? "Making PDF…" : "Make PDF"}</PrimaryButton>
    {message ? <p className="binder-placeholder-message" role="status" aria-live="polite">{message}</p> : null}
  </BottomSheet>;
}
