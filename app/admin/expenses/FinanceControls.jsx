"use client";

import { Children, cloneElement, isValidElement, useEffect, useId, useRef, useState } from "react";

const paths = {
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  chevron: <path d="m6 9 6 6 6-6"/>,
  check: <path d="m5 12 4 4L19 6"/>,
  search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  edit: <path d="m13 6 5 5M4 20l4-1 12-12-4-4L4 16z"/>,
  trash: <><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7"/></>,
  alert: <><circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/></>,
  category: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M8 5v14"/></>,
};
export function ControlIcon({ name, size = 18 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

// Desktop uses a keyboard-operable listbox. Touch devices retain the native picker.
// The native select also retains normal HTML form validation and submission.
export function FinanceSelect({ children, value = "", onChange, required, disabled, id, name, label, className = "", ...rest }) {
  const uid = useId();
  const controlId = id || `finance-select-${uid}`;
  const listId = `${controlId}-options`;
  const options = Children.toArray(children).filter(child => child?.type === "option").map(child => ({ value: String(child.props.value ?? child.props.children), label: child.props.children, disabled: Boolean(child.props.disabled) }));
  const current = options.findIndex(option => option.value === String(value));
  const [mobile, setMobile] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [flip, setFlip] = useState(false);
  const [menuHeight, setMenuHeight] = useState(260);
  const root = useRef(null);
  const button = useRef(null);
  const typeahead = useRef({text:"",time:0});
  useEffect(()=>{
    const media = window.matchMedia("(max-width: 760px), (pointer: coarse)");
    const sync = () => { setMobile(media.matches); setOpen(false); };
    sync(); media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  },[]);
  useEffect(()=>{
    if (!open) return;
    const outside = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return ()=>document.removeEventListener("pointerdown", outside);
  },[open]);
  useEffect(()=>{ if(open && active>=0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({block:"nearest"}); },[open,active,listId]);
  const nextEnabled=(from, direction)=>{
    for(let n=1;n<=options.length;n++) { const i=(from+n*direction+options.length*2)%options.length; if(!options[i]?.disabled) return i; }
    return -1;
  };
  const show=()=>{
    if(disabled || !options.length || mobile) return;
    const bounds=button.current?.getBoundingClientRect();
    const scroller=root.current?.closest(".fin-dialog-body");
    const area=scroller?.getBoundingClientRect();
    const below=Math.min(window.innerHeight,area?.bottom??window.innerHeight)-(bounds?.bottom||0)-10;
    const above=(bounds?.top||0)-Math.max(0,area?.top??0)-10;
    const up=below<200&&above>below;
    setFlip(up); setMenuHeight(Math.max(100,Math.min(280,up?above:below)));
    setActive(current>=0&&!options[current]?.disabled?current:nextEnabled(-1,1)); setOpen(true);
  };
  const choose=index=>{
    const option=options[index]; if(!option||option.disabled)return;
    onChange?.({target:{value:option.value}}); setOpen(false); button.current?.focus();
  };
  const keyDown=event=>{
    const key=event.key;
    if(key==="Escape"&&open){event.preventDefault();event.stopPropagation();setOpen(false);return;}
    if(key==="Tab"){setOpen(false);return;}
    if(key==="ArrowDown"||key==="ArrowUp") { event.preventDefault(); if(!open) show(); else setActive(nextEnabled(active,key==="ArrowDown"?1:-1)); return; }
    if(key==="Enter"||key===" ") { event.preventDefault(); if(open) choose(active); else show(); return; }
    if(open&&(key==="Home"||key==="End")){event.preventDefault();setActive(key==="Home"?nextEnabled(-1,1):nextEnabled(0,-1));return;}
    if(key.length===1&&!event.ctrlKey&&!event.metaKey&&!event.altKey){
      event.preventDefault(); const now=Date.now(); const text=(now-typeahead.current.time<700?typeahead.current.text:"")+key.toLowerCase();typeahead.current={text,time:now};
      const match=options.findIndex(option=>!option.disabled&&String(option.label).toLowerCase().startsWith(text)); if(match>=0){if(!open)show();setActive(match);}
    }
  };
  return <div ref={root} className={`fin-select ${open?"is-open":""} ${disabled?"is-disabled":""}`}>
    <select {...rest} id={mobile?controlId:`${controlId}-native`} name={name} value={value} onChange={onChange} required={required} disabled={disabled} aria-label={label} aria-hidden={mobile?undefined:true} tabIndex={mobile?undefined:-1} className={mobile?`fin-select-real ${className}`:"fin-select-hidden"} onInvalid={mobile?undefined:event=>{event.preventDefault();button.current?.focus();show();}}>{children}</select>
    {!mobile&&<><button ref={button} id={controlId} type="button" role="combobox" aria-label={label} aria-expanded={open} aria-haspopup="listbox" aria-controls={listId} aria-activedescendant={open&&active>=0?`${listId}-${active}`:undefined} aria-required={required||undefined} disabled={disabled} className="fin-select-button" onKeyDown={keyDown} onClick={()=>open?setOpen(false):show()}><span className={current<0||value===""?"fin-select-placeholder":""}>{options[current]?.label??"Select an option"}</span><ControlIcon name="chevron" size={16}/></button>{open&&<div role="listbox" id={listId} aria-label={label||"Options"} className={`fin-select-menu ${flip?"fin-select-up":""}`} style={{maxHeight:menuHeight}}>{options.map((option,index)=><div key={`${option.value}-${index}`} id={`${listId}-${index}`} role="option" aria-selected={option.value===String(value)} aria-disabled={option.disabled||undefined} className={`fin-select-option ${index===active?"is-highlighted":""} ${option.value===String(value)?"is-selected":""}`} onMouseEnter={()=>!option.disabled&&setActive(index)} onPointerDown={event=>event.preventDefault()} onClick={()=>choose(index)}><span>{option.label}</span>{option.value===String(value)&&<ControlIcon name="check" size={15}/>}</div>)}</div>}</>}
  </div>;
}

export function FinanceDialog({ title, description, children, onClose, variant = "", confirm = false, busy = false }) {
  const titleId = useId();
  return <div className={`fin-dialog-overlay ${confirm?"fin-confirm-overlay":""}`} onPointerDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}><section role="dialog" aria-modal="true" aria-labelledby={titleId} data-fin-confirm={confirm?"true":undefined} className={`fin-dialog-card ${variant}`}><header className="fin-dialog-header"><div><h2 id={titleId}>{title}</h2>{description&&<p>{description}</p>}</div><button type="button" className="fin-dialog-close" aria-label="Close dialog" onClick={onClose} disabled={busy}><ControlIcon name="close" size={20}/></button></header>{children}</section></div>;
}

function Field({label,children,full=false}) {
  const id=useId();
  const input=isValidElement(children)&&children.type==="input"?cloneElement(children,{"aria-labelledby":id}):children;
  return <div className={`fin-field ${full?"fin-field-full":""}`}><span id={id}>{label}</span>{input}</div>;
}
const FormError=({error})=>error?<div className="fin-form-error" role="alert"><ControlIcon name="alert"/>{error}</div>:null;

export function TransactionDialog({type,editing,data,onChange,categories,subcategories,onCreateCategory,onSubmit,onClose,error,busy}) {
  const kind=type==="income"?"income":"expense";
  const title=editing?`Edit ${kind}`:`Add ${kind}`;
  const set=(field,value)=>onChange({...data,[field]:value});
  return <FinanceDialog title={title} description={editing?"Update the details of this transaction.":`Record a new ${kind} transaction.`} onClose={onClose} busy={busy} variant="fin-transaction-dialog"><form onSubmit={onSubmit} className="fin-dialog-form"><div className="fin-dialog-body"><FormError error={error}/><div className="fin-form-grid"><Field label="Amount (BDT)" full><div className="fin-amount-field"><span>৳</span><input type="number" min="0" step="0.01" required placeholder="0.00" value={data.amount??""} onChange={e=>set("amount",e.target.value)}/></div></Field><Field label="Date"><input type="date" required value={data.date||""} onChange={e=>set("date",e.target.value)}/></Field><Field label="Category"><FinanceSelect label="Category" required value={data.category||""} onChange={e=>{if(e.target.value==="create_custom")onCreateCategory();else onChange({...data,category:e.target.value,subcategory:""});}}><option value="">Select category</option>{categories.map(c=><option key={c.name} value={c.name}>{c.name}</option>)}<option value="create_custom">+ Create new category</option></FinanceSelect></Field>{subcategories.length>0&&<Field label="Subcategory (optional)"><FinanceSelect label="Subcategory" value={data.subcategory||""} onChange={e=>set("subcategory",e.target.value)}><option value="">Select subcategory</option>{subcategories.map(c=><option key={c} value={c}>{c}</option>)}</FinanceSelect></Field>}<Field label="Company (optional)"><input type="text" placeholder="Company name" value={data.company||""} onChange={e=>set("company",e.target.value)}/></Field><Field label="Description" full><input type="text" required placeholder="What was this transaction for?" value={data.description||""} onChange={e=>set("description",e.target.value)}/></Field></div><fieldset className="fin-payment-choice"><legend>Payment status</legend><div>{[true,false].map(paid=><label key={String(paid)} className={data.isPaid===paid?"is-picked":""}><input type="radio" name={`${kind}-payment`} checked={data.isPaid===paid} onChange={()=>set("isPaid",paid)}/><span><strong>{paid?(kind==="income"?"Received":"Paid"):(kind==="income"?"Pending":"Unpaid")}</strong><small>{paid?"Payment completed":"Payment outstanding"}</small></span></label>)}</div></fieldset></div><footer className="fin-dialog-footer"><button type="button" className="fin-button fin-button-outline" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="fin-button fin-button-primary" disabled={busy}>{busy?"Saving…":editing?"Save changes":`Add ${kind}`}</button></footer></form></FinanceDialog>;
}

export function CategoryManager({ categories,onClose,onEdit,onDelete,onAdd }) {
  const [type,setType]=useState("expense");
  const [query,setQuery]=useState("");
  const groups={ expense:categories.filter(c=>c.type==="expense"), income:categories.filter(c=>c.type==="income") };
  const normalized=query.trim().toLowerCase();
  const filtered=groups[type].filter(c=>[c.name,...(c.subcategories||[])].some(v=>String(v).toLowerCase().includes(normalized))).sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  return <FinanceDialog title="Manage categories" description="Organize the categories used in your transactions." onClose={onClose} variant="fin-category-dialog"><div className="fin-category-toolbar"><div className="fin-category-tabs" aria-label="Category types">{["expense","income"].map(t=><button key={t} type="button" onClick={()=>setType(t)} aria-pressed={type===t} className={type===t?"is-active":""}>{t==="expense"?"Expenses":"Income"}<span>{groups[t].length}</span></button>)}</div><label className="fin-category-search"><ControlIcon name="search" size={17}/><input aria-label="Search categories" placeholder="Search categories..." value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button type="button" onClick={()=>setQuery("")} aria-label="Clear category search"><ControlIcon name="close" size={16}/></button>}</label></div><div className="fin-category-list" aria-label={`${type} categories`}><div className="fin-category-list-caption">{filtered.length} {filtered.length===1?"category":"categories"}<span>Actions</span></div>{filtered.length===0?<div className="fin-empty"><ControlIcon name="category" size={28}/><h3>{normalized?"No matching categories":"No categories yet"}</h3><p>{normalized?"Try another search.":"Create a category to organize your transactions."}</p></div>:filtered.map(c=><article key={c._id} className="fin-category-row"><div className="fin-category-info"><strong>{c.name}</strong>{c.subcategories?.length>0?<div className="fin-category-tags">{c.subcategories.map((sub,i)=><span key={`${sub}-${i}`}>{sub}</span>)}</div>:<small>No subcategories</small>}</div><div className="fin-category-actions"><button type="button" className="fin-icon-button" title="Edit category" aria-label={`Edit ${c.name}`} onClick={()=>onEdit(c)}><ControlIcon name="edit" size={16}/></button><button type="button" className="fin-icon-button" title="Delete category" aria-label={`Delete ${c.name}`} onClick={()=>onDelete(c._id)}><ControlIcon name="trash" size={16}/></button></div></article>)}</div><footer className="fin-dialog-footer fin-category-footer"><button type="button" className="fin-button fin-button-outline" onClick={onClose}>Done</button><button type="button" className="fin-button fin-button-primary" onClick={()=>onAdd(type)}><ControlIcon name="plus"/> Add category</button></footer></FinanceDialog>;
}

export function CategoryDialog({editing,data,onChange,origin,newSubcategory,setNewSubcategory,onAddSubcategory,onRemoveSubcategory,onSubmit,onClose,error,busy}) {
  return <FinanceDialog title={editing?"Edit category":"Add category"} description="Set a category name and optional subcategories." onClose={onClose} busy={busy} variant="fin-category-edit"><form className="fin-dialog-form" onSubmit={onSubmit}><div className="fin-dialog-body"><FormError error={error}/><div className="fin-form-grid"><Field label="Category type" full><FinanceSelect label="Category type" disabled={origin!=="list"} required value={data.type||"expense"} onChange={e=>onChange({...data,type:e.target.value})}><option value="expense">Expense</option><option value="income">Income</option></FinanceSelect></Field><Field label="Category name" full><input required type="text" placeholder="e.g. Office supplies" value={data.name||""} onChange={e=>onChange({...data,name:e.target.value})}/></Field><div className="fin-field fin-field-full"><label htmlFor="fin-new-subcategory">Subcategories (optional)</label><div className="fin-subcategory-add"><input id="fin-new-subcategory" type="text" placeholder="Add a subcategory" value={newSubcategory} onChange={e=>setNewSubcategory(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();onAddSubcategory();}}}/><button type="button" className="fin-button fin-button-outline" disabled={!newSubcategory.trim()} onClick={onAddSubcategory}><ControlIcon name="plus" size={16}/> Add</button></div>{data.subcategories?.length>0&&<div className="fin-subcategory-chips">{data.subcategories.map((sub,index)=><span key={`${sub}-${index}`}>{sub}<button type="button" aria-label={`Remove ${sub}`} onClick={()=>onRemoveSubcategory(index)}><ControlIcon name="close" size={14}/></button></span>)}</div>}</div></div></div><footer className="fin-dialog-footer"><button type="button" className="fin-button fin-button-outline" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="fin-button fin-button-primary" disabled={busy}>{busy?"Saving…":editing?"Save changes":"Create category"}</button></footer></form></FinanceDialog>;
}

export function DeleteDialog({type,onClose,onConfirm,busy}) {
  return <FinanceDialog title={`Delete ${type}?`} description="This action cannot be undone." onClose={onClose} busy={busy} confirm variant="fin-delete-dialog"><div className="fin-dialog-body"><div className="fin-delete-note"><ControlIcon name="alert" size={22}/><span>Are you sure you want to permanently delete this {type}?</span></div></div><footer className="fin-dialog-footer"><button type="button" className="fin-button fin-button-outline" onClick={onClose} disabled={busy}>Cancel</button><button type="button" className="fin-button fin-button-primary" onClick={onConfirm} disabled={busy}>{busy?"Deleting…":`Delete ${type}`}</button></footer></FinanceDialog>;
}
