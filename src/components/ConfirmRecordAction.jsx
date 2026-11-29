import { useId } from 'react';
import { useModalFocus } from './operations/useModalFocus.js';
/**
 * Opening the dialog never invokes the mutation; Cancel receives initial focus.
 * #23/#77 (Nov 29 2026): a change to several records can list what changes (`details`, a few
 * "before → after" lines, plus how many more) and how to put it back (`recovery`). A change
 * that is not a removal passes tone="primary" so its button is not shown as dangerous.
 */
export default function ConfirmRecordAction({open,title='Remove record?',message,details=[],more=0,recovery='',tone='danger',confirmLabel='Remove record',onConfirm,onCancel,busy=false}) {
 const id=useId(); const {dialogRef,onKeyDown}=useModalFocus(open,busy?undefined:onCancel);
 if(!open)return null;
 const list=Array.isArray(details)?details.filter(Boolean):[];
 return <div className="ops-overlay"><section ref={dialogRef} className="ops-dialog" role="alertdialog" aria-modal="true" aria-labelledby={id} aria-describedby={id+'-message'} tabIndex={-1} onKeyDown={onKeyDown}><h2 id={id}>{title}</h2><div id={id+'-message'}><p>{message}</p>{list.length?<ul className="ops-dialog__changes" aria-label="What changes">{list.map((line,index)=><li key={index}>{line}</li>)}{more>0?<li>and {more} more</li>:null}</ul>:null}{recovery?<p className="ops-dialog__recovery">{recovery}</p>:null}</div><footer><button type="button" disabled={busy} onClick={onCancel}>Cancel</button><button type="button" className={`ops-button ${tone==='primary'?'ops-button--primary':'ops-button--danger'}`} disabled={busy} aria-busy={busy} onClick={onConfirm}>{busy?'Working…':confirmLabel}</button></footer></section></div>;
}
