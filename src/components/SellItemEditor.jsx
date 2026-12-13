import { useState } from 'react';
import { GuidedFormPage, SelectField, TextField } from './operations/RecordExperience.jsx';
import { QuietButton } from './operations/OperationsUI.jsx';
import { STORAGE_LOCATION_LIST_ID, canonicalStorageLocation, knownStorageLocations } from '../utils/storageLocations.mjs';

const CONDITIONS = ['Near Mint', 'Mint', 'Lightly Played', 'Played', 'Poor', 'Damaged', 'Sealed', 'Box damage', 'Missing wrap', 'Unknown'];
const STATUSES = [['In Stock', 'In stock'], ['Ready to List', 'Ready to list'], ['Listed', 'Listed']];
const typed = value => (Number(value) > 0 ? String(value) : '');
const withCurrent = (options, value) => (value && !options.some(option => option.value === value) ? [{ value, label: value }, ...options] : options);

const draftOf = item => ({
  quantity: String(item.quantity ?? ''), unitCost: typed(item.unitCost), salePrice: typed(item.salePrice || item.plannedSalePrice),
  condition: item.conditionName || item.condition || 'Near Mint', status: /personal|collection|vault/i.test(item.status || '') ? 'In Stock' : item.status || 'In Stock', storageLocation: item.storageLocation || '',
});

/**
 * Dec 13 2026 (seller review): the things a seller changes, on one page inside Sell. Edit used to
 * open the old Business page with the form far below the part of the page that showed.
 */
export default function SellItemEditor({ item, inventory = [], soldCount = 0, onSave, onCancel, onMoreDetails }) {
  const [start] = useState(() => draftOf(item));
  const [draft, setDraft] = useState(start);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = key => value => { setDraft(current => ({ ...current, [key]: value })); setError(''); };
  const changed = Object.keys(draft).filter(key => draft[key] !== start[key]);
  const cancel = () => { if (!changed.length || window.confirm('Leave without saving your changes?')) onCancel(); };
  const save = async () => {
    if (saving) return;
    const quantity = Number(draft.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) { setError('How many must be a whole number, 1 or more.'); return; }
    if (quantity < soldCount) { setError(`You already sold ${soldCount} of these, so the number can't be lower than ${soldCount}.`); return; }
    if (['unitCost', 'salePrice'].some(key => draft[key] !== '' && !(Number(draft[key]) >= 0))) { setError('Prices must be 0 or more.'); return; }
    if (!changed.length) { onCancel(); return; }
    setSaving(true);
    const patch = Object.fromEntries(changed.map(key => [key, key === 'storageLocation' ? canonicalStorageLocation(draft[key], inventory) : ['quantity', 'unitCost', 'salePrice'].includes(key) ? Number(draft[key] || 0) : draft[key]]));
    const saved = await onSave(item, patch);
    setSaving(false);
    if (saved) onCancel(saved); else setError('Your changes were not saved. Try again.');
  };
  return <GuidedFormPage title={item.name || item.title || 'Edit item'} description="" steps={['Edit']} onCancel={cancel} onSubmit={save} canContinue={!saving} submitLabel={saving ? 'Saving…' : 'Save changes'} draftLabel={changed.length ? 'Not saved yet' : 'No changes yet'} error={error}>
    <div className="ops-form-group" data-testid="sell-item-editor"><div className="ops-form-grid">
      <TextField label="What you paid for each" type="number" inputMode="decimal" min="0" step="0.01" value={draft.unitCost} onChange={set('unitCost')} helper="Used to work out your profit when it sells." />
      <TextField label="Your price for each" type="number" inputMode="decimal" min="0" step="0.01" value={draft.salePrice} onChange={set('salePrice')} />
      <TextField label="How many" type="number" inputMode="numeric" min="1" step="1" value={draft.quantity} onChange={set('quantity')} helper={soldCount > 0 ? `Counting the ${soldCount} you already sold.` : ''} />
      <SelectField label="Condition" value={draft.condition} onChange={set('condition')} options={withCurrent(CONDITIONS.map(value => ({ value, label: value })), draft.condition)} />
      <TextField label="Storage location" value={draft.storageLocation} onChange={set('storageLocation')} list={STORAGE_LOCATION_LIST_ID} placeholder="Box, shelf or binder" />
      <datalist id={STORAGE_LOCATION_LIST_ID}>{knownStorageLocations(inventory).map(location => <option key={location} value={location} />)}</datalist>
      <SelectField label="Status" value={draft.status} onChange={set('status')} options={withCurrent(STATUSES.map(([value, label]) => ({ value, label })), draft.status)} />
      {onMoreDetails ? <div className="is-wide"><QuietButton onClick={() => { if (!changed.length || window.confirm('Leave without saving your changes?')) onMoreDetails(item); }}>Name, photo and more details</QuietButton></div> : null}
    </div></div>
  </GuidedFormPage>;
}
