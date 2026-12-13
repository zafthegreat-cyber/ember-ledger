import { useState } from 'react';
import { EmptyState, QuietButton, SectionHeader } from './operations/OperationsUI.jsx';
import { monthLabel } from '../utils/salesHistory.mjs';
import './sell-simple.css';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** Dec 13 2026 (seller review): what each month made, from completed sales and saved expenses. */
export default function MonthlyProfit({ months = [] }) {
  const [limit, setLimit] = useState(12);
  return <section className="monthly-profit" aria-label="Profit by month" data-testid="monthly-profit">
    <SectionHeader title="Profit by month" description="What your sales made after costs, then after your expenses." />
    {months.length ? <ul>{months.slice(0, limit).map(row => { const noProfitYet = row.unknown > 0 && row.unknown === row.sales; return <li key={row.month || 'none'}>
      <header><h3>{monthLabel(row.month)}</h3><strong>{noProfitYet ? 'Not known' : currency.format(row.net)}</strong></header>
      <dl>
        <div><dt>{row.sales === 1 ? '1 sale' : `${row.sales} sales`}</dt><dd>{currency.format(row.revenue)}</dd></div>
        <div><dt>Profit</dt><dd>{noProfitYet ? 'Not known' : currency.format(row.profit)}</dd></div>
        <div><dt>Expenses</dt><dd>{currency.format(row.expenses)}</dd></div>
      </dl>
      {row.unknown ? <p>{row.unknown === 1 ? '1 sale has no saved cost, so it is' : `${row.unknown} sales have no saved cost, so they are`} not in the profit.</p> : null}
    </li>; })}</ul> : <EmptyState title="No months yet">Record a sale or an expense and its month shows here.</EmptyState>}
    {months.length > limit ? <QuietButton onClick={() => setLimit(limit + 12)}>Show older months</QuietButton> : null}
  </section>;
}
