import { useState } from 'react';
import { QuietButton, SecondaryButton, SectionHeader } from './operations/OperationsUI.jsx';
import { TextField } from './operations/RecordExperience.jsx';
import './sell-simple.css';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const STEP = 5;

/**
 * Dec 13 2026 (seller review): sales with no saved cost. Until someone says what the item cost, the
 * sale has no profit. Where the item has a cost it is offered; otherwise the person types it. Nothing
 * changes until a button is pressed.
 */
export default function SaleCostReview({ rows = [], nameFor, dateFor, onSave }) {
  const [limit, setLimit] = useState(STEP);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [typed, setTyped] = useState({});
  if (!rows.length) return notice ? <p role="status" className="sale-cost-review__notice">{notice}</p> : null;
  const save = async (changes, message) => {
    if (busy) return;
    setBusy(true);
    setNotice('');
    let saved = 0;
    for (const { row, cost } of changes) if (await onSave(row.sale, cost)) saved += 1;
    setBusy(false);
    setNotice(saved === changes.length ? message : `${saved} of ${changes.length} saved. Try the rest again.`);
  };
  const one = rows.length === 1;
  const ready = rows.filter(row => row.cost !== null);
  const usable = id => /^\d+(?:\.\d{1,2})?$/.test(String(typed[id] ?? '').trim());
  return <section className="everyday-attention sale-cost-review" aria-label="Sales missing a cost" data-testid="sale-cost-review">
    <SectionHeader title="Sales missing a cost" description={one ? 'This sale was saved without what you paid, so it is not in your profit yet.' : `These ${rows.length} sales were saved without what you paid, so they are not in your profit yet.`} />
    <ul>{rows.slice(0, limit).map(row => <li key={row.sale.id}>
      <div><strong>{nameFor(row.sale)}</strong><span>{dateFor(row.sale)} · {row.sale.quantitySold} sold</span>
        <span>{row.cost === null ? 'Profit not known. The item has no saved cost either.' : <>Profit would be <b>{currency.format(row.profitAfter)}</b></>}</span></div>
      {row.cost === null ? <form className="sale-cost-review__ask" onSubmit={event => { event.preventDefault(); if (usable(row.sale.id)) save([{ row, cost: String(typed[row.sale.id]).trim() }], 'Cost added.'); }}>
        <TextField label={Number(row.sale.quantitySold) > 1 ? `What you paid for all ${row.sale.quantitySold}` : 'What you paid'} type="number" inputMode="decimal" min="0" step="0.01" value={typed[row.sale.id] ?? ''} onChange={value => setTyped(current => ({ ...current, [row.sale.id]: value }))} />
        <SecondaryButton type="submit" disabled={busy || !usable(row.sale.id)} aria-label={`Save the cost of ${nameFor(row.sale)}`}>Save cost</SecondaryButton>
      </form> : null}
      <div className="sale-cost-review__actions">
        {row.cost === null ? null : <SecondaryButton disabled={busy} aria-label={`Add the ${currency.format(row.cost)} cost to ${nameFor(row.sale)}`} onClick={() => save([{ row, cost: row.cost }], 'Cost added.')}>Add {currency.format(row.cost)} cost</SecondaryButton>}
        <QuietButton disabled={busy} aria-label={`${nameFor(row.sale)} cost nothing`} onClick={() => save([{ row, cost: '0' }], 'Saved as free.')}>It was free</QuietButton>
      </div>
    </li>)}</ul>
    <div className="sale-cost-review__all">
      {rows.length > limit ? <QuietButton onClick={() => setLimit(limit + STEP * 4)}>Show {Math.min(STEP * 4, rows.length - limit)} more</QuietButton> : null}
      {ready.length < 2 ? null : <SecondaryButton disabled={busy} onClick={() => save(ready.map(row => ({ row, cost: row.cost })), `Costs added to ${ready.length} sales.`)}>{busy ? 'Saving…' : `Add the cost to ${ready.length === rows.length ? 'all ' : ''}${ready.length}`}</SecondaryButton>}
    </div>
    {notice ? <p role="status" className="sale-cost-review__notice">{notice}</p> : null}
  </section>;
}
