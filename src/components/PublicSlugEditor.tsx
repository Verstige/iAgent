import { useEffect, useState } from 'react';
export function PublicSlugEditor() {
  const [kind,setKind]=useState('book');
  const [slug,setSlug]=useState('');
  const [available,setAvailable]=useState(false);
  const [message,setMessage]=useState('');
  const [saving,setSaving]=useState(false);
  useEffect(()=>{ const controller=new AbortController(); setSlug(''); void fetch('/api/public-links',{signal:controller.signal}).then(r=>r.json()).then(rows=>{setSlug(rows.find((r:{kind:string})=>r.kind===kind)?.slug || '');}).catch(()=>{}); return ()=>controller.abort(); },[kind]);
  useEffect(()=>{setAvailable(false); if(!slug){setMessage('Choose your link');return;} const controller=new AbortController(); setMessage('Checking…'); const timer=setTimeout(()=>{void fetch(`/api/public-links/availability?kind=${kind}&slug=${encodeURIComponent(slug)}`,{signal:controller.signal}).then(r=>r.json()).then(data=>{setAvailable(data.available===true);setMessage(data.available?'Available':data.error || 'Already used');}).catch(()=>{if(!controller.signal.aborted)setMessage('Unable to check link');});},300); return ()=>{clearTimeout(timer);controller.abort();};},[slug,kind]);
  return <section className="rounded-xl border border-[var(--border-color)] p-4 my-4"><h3>Customize your public link</h3><select aria-label="Link type" value={kind} onChange={e=>setKind(e.target.value)}><option value="book">Booking</option><option value="quote">Campaign / quote</option></select><div>https://iagentsystem.com/<input aria-label="Public link slug" value={slug} maxLength={48} onChange={e=>{setAvailable(false);setSlug(e.target.value);}} className="border rounded p-2" /></div><p role="status">{message}</p><button disabled={!available || saving} onClick={async()=>{setSaving(true);try{const r=await fetch('/api/public-links',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({slug,kind})});const data=await r.json();setMessage(r.ok?`Saved: ${data.url}`:data.error);if(!r.ok)setAvailable(false);}catch{setMessage('Unable to save link');}finally{setSaving(false);}}}>Save link</button><p>Previous custom links continue to redirect to your latest link.</p></section>;
}
