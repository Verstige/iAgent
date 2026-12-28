import { useCallback, useEffect, useState } from 'react';

export function AdminTierOverride({ userId }: { userId: string }) {
  const [tier, setTier] = useState('');
  const [reason, setReason] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [audit, setAudit] = useState<Array<{ id: string; actor_id: string; created_at: string; after_value: unknown }>>([]);
  const load = useCallback(async () => {
    const res = await fetch(`/api/billing/admin/tier-override/${encodeURIComponent(userId)}`, { credentials: 'include' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    setTier(data.billing.tierOverride || '');
    setReason(data.billing.tierOverrideReason || '');
    setExpiresAt(data.billing.tierOverrideExpiresAt ? new Date(data.billing.tierOverrideExpiresAt).toISOString().slice(0, 16) : '');
    setAudit(data.audit);
    setMessage(`Paid plan: ${data.billing.paidPlanId}. ${data.billing.tierOverride ? 'Override active' : 'No active override'}. Billing unchanged.`);
  }, [userId]);
  useEffect(() => { load().catch(e => setMessage(String(e))); }, [load]);
  return <section className="glass-card p-4 space-y-3">
    <h3 className="font-bold">Admin tier override</h3>
    <p role="status">{message}</p>
    <select className="glass-input" value={tier} onChange={e => setTier(e.target.value)}>
      <option value="">None / clear — use paid tier</option>
      <option value="starter">Starter — $49.99</option>
      <option value="growth">Growth — $99</option>
      <option value="pro">Pro — $179</option>
      <option value="agency">Agency — $299.99</option>
    </select>
    <input className="glass-input" aria-label="Override reason" placeholder="Reason (optional)" value={reason} onChange={e => setReason(e.target.value)} />
    <label>Expiry (UTC, optional)<input className="glass-input" type="datetime-local" value={expiresAt} onChange={e => setExpiresAt(e.target.value)} /></label>
    <button className="glass-btn" disabled={busy} onClick={async () => {
      setBusy(true);
      try {
        const res = await fetch(`/api/billing/admin/tier-override/${encodeURIComponent(userId)}`, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tier: tier || null, reason, expiresAt: expiresAt ? new Date(expiresAt + 'Z').toISOString() : null }) });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        await load();
      } catch (e) { setMessage(String(e)); } finally { setBusy(false); }
    }}>Save tier override</button>
    <details><summary>Override audit history</summary>{audit.map(a => <p key={a.id}>{a.created_at} · {a.actor_id} · {JSON.stringify(a.after_value)}</p>)}</details>
  </section>;
}
