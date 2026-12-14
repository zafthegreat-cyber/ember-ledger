import { QuietButton, SecondaryButton } from './operations/OperationsUI.jsx';
import { saleCostUnknown } from '../utils/saleCostReview.mjs';
const money=value=>value==null||value===''?'Not recorded':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(Number(value)||0);
export default function SaleSavedReceipt({sale,item,remaining,count=1,onOpen,onDismiss,onAnother}) {
 if(!sale)return null;
 return <section className="sale-saved-receipt" role="status"><strong>{count>1?`${count} sales saved`:'Sale saved'}</strong><p>{count>1?'Last one: ':''}{item?.name||item?.title||sale.itemName||'Inventory sale'} · {sale.quantitySold} sold · {money(sale.grossSalePrice)}{String(sale.status).toLowerCase()==='completed'?saleCostUnknown(sale)?' · profit not known, no cost saved':` · profit ${money(sale.realizedProfit)}`:` · ${sale.status}`}</p><p>Left in stock: {Number.isFinite(remaining)?remaining:'check the quantity'}</p>{onAnother?<SecondaryButton onClick={onAnother}>Record another sale</SecondaryButton>:null}<QuietButton onClick={()=>onOpen(sale)}>View this sale</QuietButton><QuietButton onClick={onDismiss}>Close</QuietButton></section>;
}
