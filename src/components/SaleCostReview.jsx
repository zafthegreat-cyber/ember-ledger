import { useState } from 'react';
import { QuietButton, SecondaryButton, SectionHeader } from './operations/OperationsUI.jsx';
import './sell-simple.css';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const STEP = 5;

/**
 * Dec 13 2026 (seller review): sales saved before the app read the cost typed in the Add sheet.
 * Each one says what its profit is now and what it would be. Nothing changes until a button is pressed.
 */
export default function SaleCostReview({ rows = [], nameFor, dateFor, onSave }) {
  const [limit, setLimit] = useState(STEP);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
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
  return <section className="everyday-attention sale-cost-review" aria-label="Sales missing a cost" data-testid="sale-cost-review">
    <SectionHeader title="Sales missing a cost" description={one ? 'This sale was saved without what you paid, so its profit is too high.' : `These ${rows.length} sales were saved without what you paid, so their profit is too high.`} />
    <ul>{rows.slice(0, limit).map(row => <li key={row.sale.id}>
      <div><strong>{nameFor(row.sale)}</strong><span>{dateFor(row.sale)} · {row.sale.quantitySold} sold</span>
        <span>Profit {currency.format(row.profitBefore)} → <b>{currency.format(row.profitAfter)}</b></span></div>
      <div className="sale-cost-review__actions">
        <SecondaryButton disabled={busy} aria-label={`Add the ${currency.format(row.cost)} cost to ${nameFor(row.sale)}`} onClick={() => save([{ row, cost: row.cost }], 'Cost added.')}>Add {currency.format(row.cost)} cost</SecondaryButton>
        <QuietButton disabled={busy} aria-label={`${nameFor(row.sale)} cost nothing`} onClick={() => save([{ row, cost: '0' }], 'Saved as free.')}>It was free</QuietButton>
      </div>
    </li>)}</ul>
    <div className="sale-cost-review__all">
      {rows.length > limit ? <QuietButton onClick={() => setLimit(limit + STEP * 4)}>Show {Math.min(STEP * 4, rows.length - limit)} more</QuietButton> : null}
      {one ? null : <SecondaryButton disabled={busy} onClick={() => save(rows.map(row => ({ row, cost: row.cost })), `Costs added to ${rows.length} sales.`)}>{busy ? 'Saving…' : `Add the cost to all ${rows.length}`}</SecondaryButton>}
    </div>
    {notice ? <p role="status" className="sale-cost-review__notice">{notice}</p> : null}
  </section>;
}
