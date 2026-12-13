import { remainingStockCost } from '../utils/businessInventoryTotals.mjs';
import { useId, useState } from 'react';
import { DetailList, SelectField, TextField } from './operations/RecordExperience.jsx';
import { BottomSheet, EmptyState, QuietButton, SearchField } from './operations/OperationsUI.jsx';
import { SALE_STATUSES } from '../features/flipScout/constants.js';
import { possibleDuplicateSales, saleStockPreview, saleCalculationRows } from '../utils/saleReviewPresentation.mjs';
import { saleCostIsMissing } from '../utils/saleCostReview.mjs';
import './sell-simple.css';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = value => value === '' || value == null || !Number.isFinite(Number(value)) ? 'Not recorded' : currency.format(Number(value));
// A phone can't scroll a list of thousands: past this many, the search box finds the rest.
const CHOICE_LIMIT = 40;
const SEARCH_FROM = 9;

/**
 * Dec 13 2026 (seller review): one page instead of three. What sold, how many, for how much, fees
 * and shipping, with the profit worked out as you type. Everything else is under More details.
 */
export default function SaleFormFields({ form, set, selectedInventory, choices, inventoryQuery, onInventoryQuery, quantityError, priceError = '', available, suggestedCogs, saleResult, onAddInventory, sales = [], editing = false }) {
  const channelId=useId(),inventoryPickerId=useId(),[peek,setPeek]=useState(null);
  const managed=selectedInventory?.provenanceManaged===true;
  const channels=[...new Set(sales.map(row=>String(row.salesChannel||'').trim()).filter(Boolean))].sort();
  const duplicates=possibleDuplicateSales(sales,form),stock=saleStockPreview(available,form);
  const cogs=managed||form.allocatedCostOfGoodsSold===''?suggestedCogs:form.allocatedCostOfGoodsSold;
  const count=Number(form.quantitySold)||1;
  const peekDialog=<BottomSheet open={Boolean(peek)} title={peek?.kind==='purchase'?'What you bought':'Possible existing sale'} onClose={()=>{const returnToPicker=peek?.kind==="purchase";setPeek(null);if(returnToPicker)window.requestAnimationFrame(()=>document.getElementById(inventoryPickerId)?.focus());}}>{peek?<DetailList items={peek.kind==='purchase'?[{label:'Item',value:peek.record.name||peek.record.title},{label:'Purchase date',value:peek.record.purchaseDate||'Not recorded'},{label:'Source',value:peek.record.purchaseSource||peek.record.store||peek.record.source||'Not recorded'},{label:'Condition',value:peek.record.condition||'Not recorded'},{label:'What you paid',value:money(remainingStockCost(peek.record,0))},{label:'Storage',value:peek.record.storageLocation||'Not assigned'}]:[{label:'Sale date',value:peek.record.saleDate},{label:'Where it sold',value:peek.record.salesChannel},{label:'Quantity',value:peek.record.quantitySold},{label:'Total',value:money(peek.record.grossSalePrice)},{label:'Status',value:peek.record.status},{label:'Sale reference',value:peek.record.id}]}/>:null}<p>Just for looking. Your sale stays open and unchanged.</p></BottomSheet>;
  const duplicateNotice=duplicates.length?<section className="sale-duplicate-review is-wide" aria-label="Possible duplicate sale"><strong>This may already be recorded</strong><p>{duplicates.length} saved sale{duplicates.length===1?' has':'s have'} the same item, date, place, quantity and total. Two real sales can look the same, so check before you save.</p>{duplicates.map(row=><QuietButton key={row.id} onClick={()=>setPeek({kind:'sale',record:row})}>See sale · {row.saleDate} · {row.status}</QuietButton>)}<small>Nothing is combined or removed.</small></section>:null;
  const amount = (key, label, extra = {}) => <TextField label={label} type="number" inputMode="decimal" min="0" step="0.01" value={form[key] ?? ''} onChange={set(key)} {...extra} />;
  const nothingToSell=!choices.some(option => !option.disabled) && !inventoryQuery;
  const shown=choices.length>CHOICE_LIMIT?[...choices.filter(option=>option.value===form.inventoryItemId),...choices.filter(option=>option.value!==form.inventoryItemId&&!option.disabled)].slice(0,CHOICE_LIMIT):choices;
  const hiddenChoices=choices.length>CHOICE_LIMIT?choices.filter(option=>!option.disabled).length-shown.filter(option=>!option.disabled).length:0;
  const costMissing=Boolean(selectedInventory)&&!managed&&!(Number(suggestedCogs)>0);
  // A blank cost uses the item's own. With neither, and on a sale saved before without one, there is no profit to show yet.
  const costUnknown=!managed&&saleCostIsMissing(form)&&(costMissing||form.allocatedCostOfGoodsSold!==''||!selectedInventory);
  const savedWithoutCost=!managed&&form.allocatedCostOfGoodsSold===0;
  const costField=amount('allocatedCostOfGoodsSold','What you paid',{disabled:managed,value:managed?suggestedCogs:savedWithoutCost?'':form.allocatedCostOfGoodsSold??'',helper:managed?'The exact cost from your purchase. It can\'t be changed here.':costMissing?`This item has no saved cost. ${count>1?`Enter the total for all ${count}, or leave`:'Leave'} it blank if you don't know.`:savedWithoutCost?`This sale was saved without a cost. The item cost ${money(suggestedCogs)}. Enter 0 if it was free.`:`Leave blank to use ${money(suggestedCogs)}, from the item.`});
  return <>
    {nothingToSell ? <div className="is-wide"><EmptyState title="Nothing to sell yet" action={onAddInventory ? <QuietButton onClick={onAddInventory}>Add inventory</QuietButton> : null}>Add an item to your inventory first. Sold-out items stay in your history.</EmptyState></div> : null}
    {choices.length>=SEARCH_FROM||inventoryQuery?<SearchField label="Find the item" value={inventoryQuery} onChange={onInventoryQuery} placeholder="Name, barcode or storage" />:null}
    <SelectField id={inventoryPickerId} label="What did you sell?" required value={form.inventoryItemId} onChange={set('inventoryItemId')} options={[{ value: '', label: choices.length ? 'Choose an item' : 'No matching items' }, ...shown]} helper={hiddenChoices>0?`${hiddenChoices} more. Search to find them.`:''} />
    <TextField label="How many?" type="number" inputMode="numeric" min="1" value={form.quantitySold} onChange={set('quantitySold')} error={quantityError} helper={selectedInventory ? `You have ${available ?? 'an unknown number'}.` : ''} />
    {amount('grossSalePrice', 'Sold for', { error: priceError, helper: count > 1 && form.grossSalePrice !== '' ? `${money(Number(form.grossSalePrice) / count)} each × ${count}.` : count > 1 ? `The total for all ${count}, before fees.` : 'Before fees.' })}
    {amount('sellingFees', 'Selling fees')}
    {amount('actualOutboundShipping', 'Shipping you paid')}
    <TextField label="Sale date" type="date" value={form.saleDate} onChange={set('saleDate')} />
    <TextField label="Where it sold" value={form.salesChannel} onChange={set('salesChannel')} list={channelId} placeholder="eBay, card show, friend" /><datalist id={channelId}>{channels.map(channel=><option key={channel} value={channel}/>)}</datalist>
    {costMissing?costField:null}
    <div className="sale-review-summary is-wide" role="status" aria-label="What you made"><dl>
      <div><dt>You keep</dt><dd>{money(saleResult.netProceeds)}</dd></div>
      <div><dt>You paid</dt><dd>{costUnknown?'Not recorded':money(cogs||0)}</dd></div>
      <div className="is-total"><dt>Profit</dt><dd>{costUnknown?'Not known':money(saleResult.realizedProfit)}</dd></div>
    </dl>{costUnknown&&selectedInventory?<p>Enter what you paid to see your profit. Enter 0 if it was free.</p>:null}</div>
    {duplicateNotice}
    <details className="sale-additional-costs is-wide" open={editing||undefined}><summary>More details</summary><div>
      <SelectField label="Sale status" value={form.status} onChange={set('status')} options={SALE_STATUSES} helper={stock.consumes?'Saving takes these out of your stock.':'A draft or cancelled sale leaves your stock alone.'} />
      {costMissing?null:costField}
      {amount('paymentFees', 'Payment fees')}{amount('shippingChargedToBuyer', 'Shipping the buyer paid')}{amount('packaging', 'Packaging')}{amount('discounts', 'Discounts')}{amount('refunds', 'Refunds')}{amount('otherCosts', 'Other costs')}
      <TextField className="is-wide" label="Notes" multiline value={form.notes} onChange={set('notes')} />
      {selectedInventory?<QuietButton onClick={()=>setPeek({kind:'purchase',record:selectedInventory})}>See what you bought</QuietButton>:null}
    </div></details>
    <details className="sale-calculation is-wide"><summary>How the profit is worked out</summary><DetailList items={saleCalculationRows(form,cogs).map(row=>({label:row.label,value:(row.amount<0?'−':'+')+money(Math.abs(row.amount))+(row.unrecorded?' (blank, counted as $0)':'')}))}/><p>All amounts are in US dollars.</p></details>
    {peekDialog}
  </>;
}
