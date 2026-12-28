import { useCallback, useEffect, useState } from 'react';

export interface CopilotAction {
  id: string;
  kind: string;
  payload: Record<string, string>;
  before?: Record<string, unknown> | null;
  customer?: { name?: string; phone?: string; email?: string } | null;
  status: string;
  expiresAt: string;
}
async function request(path: string, body?: unknown, method = 'POST') {
  const res = await fetch('/api/ai-chat/' + path, { method, credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Action unavailable.');
  return data;
}
export function CopilotActions({ onApplied }: { onApplied?: () => void }) {
  const [actions, setActions] = useState<CopilotAction[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { const data = await request('actions', undefined, 'GET'); setActions(data.actions); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load actions.'); }
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); const refresh = () => { void load(); }; window.addEventListener('copilot:actions', refresh); return () => { window.clearTimeout(timer); window.removeEventListener('copilot:actions', refresh); }; }, [load]);
  async function act(id: string, operation: string) {
    setBusy(id); setError('');
    try {
      await request('actions/' + encodeURIComponent(id) + '/' + operation, {});
      if (operation === 'confirm') { window.dispatchEvent(new Event('copilot:applied')); onApplied?.(); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Action unavailable.'); }
    finally { await load(); setBusy(null); }
  }
  return <section aria-label="Copilot confirmations" className="space-y-3">
    {error && <p role="alert">{error}</p>}
    {actions.map(action => <article key={action.id} className="rounded-2xl border border-[var(--divider)] p-4">
      <h3 className="font-semibold">{action.kind.replaceAll('_', ' ')}</h3>
      {action.customer?.name && <p>{action.customer.name}</p>}
      {action.kind === 'text_customer' && <p>To: {action.customer?.phone}</p>}
      {action.kind === 'email_customer' && <p>To: {action.customer?.email}</p>}
      <dl>{Object.entries(action.payload).map(([key, value]) => <div key={key} className="my-1"><dt className="text-xs opacity-60">{key}</dt><dd className="whitespace-pre-wrap break-words">{action.before && key in action.before && <span className="opacity-60">{String(action.before[key] || '(empty)')} → </span>}{value}</dd></div>)}</dl>
      <p className="text-xs">Status: {action.status} · Expires {new Date(action.expiresAt).toLocaleString()}</p>
      {action.status === 'pending' && <div className="mt-3 flex gap-3">
        <button disabled={busy !== null} onClick={() => void act(action.id, 'confirm')} className="rounded-lg bg-[var(--text-primary)] px-3 py-2 text-[var(--bg-base)]">Confirm {action.kind.includes('customer') ? 'send' : 'change'}</button>
        <button disabled={busy !== null} onClick={() => void act(action.id, 'cancel')}>Cancel</button>
      </div>}
      {action.status === 'uncertain' && <p role="alert">Check communication history before creating another send.</p>}
    </article>)}
  </section>;
}
export function CopilotWritePermissions() {
  const sources = ['tasks', 'crm', 'calendar', 'messages', 'email'];
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [growth, setGrowth] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { request('write-permissions', undefined, 'GET').then(d => { setPermissions(d.permissions); setGrowth(d.growthAccess); }).catch(e => setError(e.message)); }, []);
  async function toggle(source: string) {
    setBusy(true); setError('');
    try { const data = await request('write-permissions', { permissions: { ...permissions, [source]: !permissions[source] } }, 'PUT'); setPermissions(data.permissions); }
    catch (e) { setError(e instanceof Error ? e.message : 'Permission update failed.'); }
    finally { setBusy(false); }
  }
  return <section className="space-y-2" aria-label="Copilot write permissions">
    <h3 className="font-semibold">Copilot actions</h3>
    <p className="text-sm">Every action requires your confirmation. Access is limited to your own account.</p>
    {!growth && <p>Upgrade to Growth to create tasks, edit clients, reschedule local bookings, and send customer messages.</p>}
    {sources.map(source => <label key={source} className="flex items-center gap-2"><input type="checkbox" checked={permissions[source] === true} disabled={busy || (!growth && !permissions[source])} onChange={() => void toggle(source)} />Allow {source} changes</label>)}
    {error && <p role="alert">{error}</p>}
  </section>;
}
