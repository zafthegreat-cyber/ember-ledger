import { useMemo, useRef, useState } from 'react';
import { SecondaryButton, SectionHeader } from './operations/OperationsUI.jsx';
import { SelectField } from './operations/RecordExperience.jsx';
import ExportDisclosure from './ExportDisclosure.jsx';
import { rowsToCsvAsync } from '../features/exports/csv.js';
import { exportFile, exportFileStatus } from '../native/nativeFiles.js';
import { buildTaxRecordExportRows } from '../utils/businessTaxRecords.js';
import { buildBusinessYearEnd, businessYearRecords, yearsWithRecords } from '../utils/yearEndRecords.mjs';
import './sell-simple.css';

const FILE_FIELDS = ['section', 'label', 'value', 'count', 'notes', 'amount', 'merchant'];

/** Dec 13 2026: the year-end file, on the page where today's records are. The lists are the ones this page shows. */
export default function YearEndFile({ sales, expenses, mileage, inventory, state }) {
  const records = useMemo(() => businessYearRecords({ sales, expenses, mileage, inventory, state }), [sales, expenses, mileage, inventory, state]);
  const years = useMemo(() => yearsWithRecords(records), [records]);
  const [chosen, setChosen] = useState('');
  const [notice, setNotice] = useState('');
  const savingRef = useRef(false);
  const year = years.includes(chosen) ? chosen : years[0];
  async function save() {
    if (savingRef.current) return;
    const summary = buildBusinessYearEnd(records, { year });
    if (!summary.sales.count && !summary.refundedSales.count && !summary.expenses.count && !summary.mileage.tripCount && !summary.stockOnHand.units) {
      setNotice(`Nothing is saved for ${year} yet. Record a sale, an expense or a trip first.`);
      return;
    }
    savingRef.current = true;
    setNotice('Preparing your file…');
    try {
      const csv = await rowsToCsvAsync(buildTaxRecordExportRows(summary));
      const result = await exportFile({ blob: new Blob([csv], { type: 'text/csv;charset=utf-8;' }), filename: `code3tcg-tax-records-${year}.csv` });
      const without = summary.sales.salesWithoutCost;
      setNotice(`${exportFileStatus(result)}${without ? ` ${without === 1 ? '1 sale has no saved cost. It is' : `${without} sales have no saved cost. They are`} listed on ${without === 1 ? 'its' : 'their'} own, not in the profit.` : ''}`);
    } catch (error) {
      setNotice(error?.name === 'AbortError' ? 'Not saved. Your records are unchanged.' : 'The file could not be made. Your records are unchanged, so you can try again.');
    } finally {
      savingRef.current = false;
    }
  }
  return <section className="year-end-file" aria-label="Year-end file" data-testid="year-end-file">
    <SectionHeader title="Year-end file" description="One year of sales, expenses and miles, plus your unsold stock, for you or your tax preparer. It opens in any spreadsheet app. It's not tax advice." />
    <div className="year-end-file__save">
      <SelectField label="Year" value={year} onChange={setChosen} options={years.map(value => ({ value, label: value }))} />
      <SecondaryButton aria-describedby="year-end-file-contents" onClick={save}>Save {year} file</SecondaryButton>
    </div>
    <ExportDisclosure id="year-end-file-contents" format="csv" fields={FILE_FIELDS} redactions={['receipt images', 'buyer names']} />
    {notice ? <p className="year-end-file__notice" role="status">{notice}</p> : null}
  </section>;
}
