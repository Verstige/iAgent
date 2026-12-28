import { useEffect, useState } from 'react';
const sources = { email: 'Gmail folders and read status', messages: 'Platform message activity', crm: 'Customers, pipeline and client details', calendar: 'Appointments and calendar connection status', campaigns: 'Campaigns, enrollments and automation activity', tasks: 'Tasks, goals, reflections and focus sessions', performance: 'Business performance and analytics', transcripts: 'Call activity and submitted live call transcripts' };
type State = { permissions: Record<string,string>; updated_at: string | null; audit?: { event:string; created_at:string; details:unknown }[] };
export function AiPermissions() {
  const [state,setState]=useState<State>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function load() {
    const r=await fetch('/api/ai-permissions',{credentials:'include'});
    const ct=r.headers.get('content-type')||'';
    if(!r.ok || !ct.includes('application/json')) throw new Error('Sign in to manage AI permissions.');
    setState(await r.json());
  }
  // oxlint-disable-next-line react/set-state-in-effect -- Fetch persisted consent from the server on mount.
  useEffect(()=>{load().catch(e=>setError(e.message));},[]);
  async function save(p:Record<string,string>) {
    setBusy(true);setError('');
    try {
      const r=await fetch('/api/ai-permissions',{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({permissions:p,version:'2026-12-27'})});
      if(!r.ok) throw new Error('Permissions could not be saved.');
      await load();
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <section className="glass-subtle rounded-2xl p-4 space-y-3" aria-label="AI Permissions">
    <h3 className="font-bold">AI Permissions</h3>
    <p className="text-xs text-[var(--text-muted)]">Choose what Coach may read to personalize guidance. All sources start off. These permissions grant read access only. AI Outreach remains configured in AI Outreach.</p>
    {error && <p role="alert" className="text-xs text-rose-500">{error}</p>}
    {Object.entries(sources).map(([key,description])=><label key={key} className="block border-b border-[var(--glass-border)] pb-3">
      <span className="flex justify-between items-center gap-3 text-sm capitalize">{key}<select aria-label={`${key} AI access`} className="glass-input !w-auto" disabled={!state || busy} value={state?.permissions[key] || 'off'} onChange={e=>save({...state!.permissions,[key]:e.target.value})}><option value="off">Off</option><option value="read">Read</option></select></span>
      <span className="block text-xs text-[var(--text-muted)] mt-1">{description}, used for coaching when enabled. Authorized app services and the configured AI provider process supplied context. Source records keep their existing retention; coaching conversations may retain derived information after revocation.</span>
    </label>)}
    <p className="text-xs text-[var(--text-muted)]">Consent version 2026-12-27 · {state?.updated_at ? new Date(state.updated_at).toLocaleString() : 'No consent recorded'}. Revocation blocks subsequent reads; it does not erase previously generated conversations or cancel requests already sent.</p>
    <button type="button" className="glass-btn rounded-full px-4 min-h-[44px] md:min-h-0 md:py-2 text-[13px] md:text-xs font-medium cursor-pointer" disabled={!state || busy} onClick={()=>save(Object.fromEntries(Object.keys(sources).map(s=>[s,'off'])))}>Revoke all access</button>
    <details className="text-xs"><summary>Recent AI access and consent history</summary>{state?.audit?.map((a,i)=><p key={i} className="mt-2">{new Date(a.created_at).toLocaleString()} · {a.event} · {JSON.stringify(a.details)}</p>)}</details>
  </section>;
}
