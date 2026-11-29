import { useState } from 'react';
import { BottomSheet } from './operations/OperationsUI.jsx';
import ExportDisclosure from './ExportDisclosure.jsx';
import { COLLECTION_EXPORT_FIELDS, DEFAULT_COLLECTION_EXPORT_FIELDS, collectionExportRows } from '../utils/collectionNext.mjs';
import { copyRecognition } from '../utils/collectionBrowse.mjs';
import { inferOwnedItemPurpose } from '../features/ownedItems/ownedItemPurpose.js';
import { getPortfolioItemKey } from '../utils/collectionPortfolio.mjs';
export function CollectionExportReview({open,onClose,items=[],scopeLabel,hidden,onExport,busy}) {
 const [fields,setFields]=useState(DEFAULT_COLLECTION_EXPORT_FIELDS),[privateDetails,setPrivate]=useState(false);
 // Speed (Nov 29 2026): a closed sheet builds nothing; this ran over every record on each Collection render.
 if(!open)return <BottomSheet open={false} title="Review collection export" onClose={onClose}/>;
 const data=collectionExportRows(items,fields,{privateDetails,hiddenValues:hidden});
 const redactions=['unselected columns',...(!privateDetails?['private costs and notes']:[]),...(hidden?['monetary columns']:[])];
 return <BottomSheet open={open} title="Review collection export" onClose={busy?undefined:onClose}><div className="collection-record-tools"><p><strong>{scopeLabel}</strong> · {items.length} original purchase records</p><p>Choose columns before downloading. No records are changed.</p><label><input type="checkbox" checked={privateDetails} onChange={event=>setPrivate(event.target.checked)}/> Allow private costs and notes</label><fieldset><legend>CSV columns</legend><div className="collection-export-fields">{COLLECTION_EXPORT_FIELDS.map(([key,label])=><label key={key}><input type="checkbox" disabled={(!privateDetails&&['cost','notes'].includes(key))||(hidden&&['cost','unitEstimate'].includes(key))} checked={data.fields.includes(key)} onChange={event=>setFields(current=>event.target.checked?[...current,key]:current.filter(value=>value!==key))}/>{label}</label>)}</div></fieldset>{hidden&&<p>Monetary columns are excluded while values are hidden.</p>}<div className="collection-export-preview"><table><caption>Preview · first {Math.min(3,items.length)} records</caption><thead><tr>{data.headers.map(header=><th key={header}>{header}</th>)}</tr></thead><tbody>{data.rows.slice(0,3).map((row,index)=><tr key={index}>{row.map((cell,at)=><td key={at}>{String(cell)}</td>)}</tr>)}</tbody></table></div><ExportDisclosure id="collection-reviewed-export-disclosure" format="csv" fields={data.headers} recordCount={items.length} redactions={redactions}/><button type="button" aria-describedby="collection-reviewed-export-disclosure" disabled={busy||!data.fields.length} onClick={()=>onExport({fields,privateDetails})}>{busy?'Preparing…':'Download CSV'}</button></div></BottomSheet>;
}
export function CollectionCopyCompare({open,onClose,items=[],hidden}) {
 const [first,setFirst]=useState(''),[second,setSecond]=useState('');
 if(!open)return <BottomSheet open={false} title="Compare purchase records" onClose={onClose}/>;
 const key=(item,index)=>getPortfolioItemKey(item)||'record:'+String(item.id??item.recordId??index)+':'+index;
 const choices=items.map((item,index)=>({item,key:key(item,index)}));
 const selected=[choices.find(row=>row.key===first),choices.find(row=>row.key===second)];
 return <BottomSheet open={open} title="Compare purchase records" onClose={onClose}><div className="collection-record-tools"><p>Compare original records without combining their costs or quantities.</p><div className="collection-copy-comparison">{selected.map((row,index)=><section key={index}><label>Purchase {index+1}<select value={index?second:first} onChange={event=>(index?setSecond:setFirst)(event.target.value)}><option value="">Choose a record</option>{choices.map(choice=><option key={choice.key} value={choice.key} disabled={choice.key===(index?first:second)}>{choice.item.name||choice.item.title} · {copyRecognition(choice.item,{hidden}).title} · ID {choice.key}</option>)}</select></label>{row&&<><h3>{row.item.name||row.item.title}</h3><p>{copyRecognition(row.item,{hidden}).detail}</p><dl><dt>Original record</dt><dd>{row.key}</dd><dt>Purchased</dt><dd>{row.item.purchaseDate||row.item.acquiredAt||'Not recorded'}</dd><dt>Condition</dt><dd>{row.item.condition||'Not recorded'}</dd><dt>Purpose</dt><dd>{inferOwnedItemPurpose(row.item).replaceAll('_',' ')}</dd><dt>Quantity</dt><dd>{row.item.quantity??'Not recorded'}</dd><dt>Cost</dt><dd>{hidden?'Hidden by you':copyRecognition(row.item,{hidden}).detail}</dd></dl></>}</section>)}</div></div></BottomSheet>;
}
