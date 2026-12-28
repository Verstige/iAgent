import { useEffect, useState } from 'react';
import { Mail, ShieldCheck, X } from 'lucide-react';

type Status = { connected: boolean; configured: boolean; accountEmail?: string; missingEnv?: string[] };
export function GmailConnectCard({ onInbox }: { onInbox: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function refresh() {
    const response = await fetch('/api/mail/status', { credentials: 'include' });
    if (!response.ok) throw new Error('Sign in to your cloud account to connect Gmail.');
    setStatus(await response.json());
  }
  useEffect(() => { let alive = true; fetch('/api/mail/status', { credentials: 'include' }).then(async r => { if (r.ok && alive) setStatus(await r.json()); }).catch(() => {}); return () => { alive = false; }; }, []);
  async function act(disconnect = false) {
    setBusy(true); setError('');
    try {
      const r = await fetch(disconnect ? '/api/mail/gmail/connection' : '/api/mail/gmail/connect', { method: disconnect ? 'DELETE' : 'POST', credentials: 'include' });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Connection failed. Please try again.');
      if (disconnect) { await refresh(); if (!data.revokedRemotely) setError('Disconnected from iAgent. To remove remaining access, review your Google Account permissions.'); }
      else {
        if (!data.url) throw new Error('Composio did not return an authorization link. Please retry.');
        const url = new URL(data.url);
        if (url.protocol !== 'https:') throw new Error('Invalid authorization link. Please retry.');
        window.location.assign(url.href);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Please try again.'); }
    finally { setBusy(false); }
  }
  return <>
    <section className="glass-surface rounded-[20px] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3.5 sm:gap-4" aria-label="Gmail connection">
      <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
        <div className="rounded-2xl bg-blue-500/10 p-3 shrink-0"><Mail className="h-5 w-5 sm:h-6 sm:w-6 text-blue-500" /></div>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-[15px] leading-snug text-[var(--text-primary)]">Your inbox, connected</h2>
          <p className="text-[13px] text-[var(--text-secondary)] mt-0.5 leading-snug">{status?.connected ? status.accountEmail || 'Gmail connected' : 'Bring Gmail or Google Workspace email into your daily workflow.'}</p>
        </div>
      </div>
      <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
        {status?.connected && <button type="button" className="glass-btn flex-1 sm:flex-initial min-h-[44px] sm:min-h-0 rounded-full px-4 py-2 text-[13px] font-medium cursor-pointer" onClick={onInbox}>Open inbox</button>}
        <button type="button" className="glass-btn flex-1 sm:flex-initial min-h-[44px] sm:min-h-0 rounded-full px-4 py-2 text-[13px] font-medium cursor-pointer" onClick={() => setOpen(true)}>{status?.connected ? 'Manage Gmail' : 'Connect Gmail'}</button>
      </div>
    </section>
    {open && <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => !busy && setOpen(false)}>
      <section role="dialog" aria-modal="true" aria-labelledby="gmail-title" className="glass-elevated rounded-t-[24px] sm:rounded-[24px] p-5 sm:p-7 w-full max-w-lg max-h-[90dvh] overflow-y-auto safe-pb" onClick={e => e.stopPropagation()}>
        <button type="button" aria-label="Close" className="float-right glass-btn w-11 h-11 sm:w-9 sm:h-9 flex items-center justify-center rounded-full cursor-pointer" disabled={busy} onClick={() => setOpen(false)}><X size={18} /></button>
        <Mail className="text-blue-500 mb-4" size={30} /><h2 id="gmail-title" className="text-2xl font-semibold">Connect your email</h2>
        <p className="text-sm mt-3 text-[var(--text-secondary)]">Sign in with Google through Composio, our secure connection provider. Use a Gmail address or a custom business address hosted by Google Workspace. Other email hosts are not supported by this connection.</p>
        <div className="rounded-2xl bg-blue-500/10 p-4 my-5 text-sm"><ShieldCheck className="mb-2 text-blue-500" /><strong>You choose the Google account</strong><p className="mt-2">Google asks permission to read email, manage labels and messages, create drafts, and send email. Review the consent screen before approving. Access is linked to your iAgent login.</p></div>
        <p className="text-sm">Once connected, open Inbox to read and reply, and return to Live Coach for your daily workflow. You can disconnect here anytime.</p>
        <details className="my-4 text-sm"><summary className="cursor-pointer">Setup help</summary><p className="mt-2">You do not need a separate email connector account. iAgent manages the connection; you sign into Google. If setup is unavailable, ask your workspace administrator to enable Google Mail integration. Never paste passwords or private keys into chat or this page.</p></details>
        {status?.connected && <p className="text-sm mb-3">Connected: {status.accountEmail || 'Google account'}</p>}
        {status && !status.configured && <p role="status" className="text-sm text-amber-500 my-3">Google Mail integration is awaiting administrator setup before Gmail login can open.</p>}
        {error && <p role="alert" className="text-sm text-red-500 my-3">{error}</p>}
        <div className="flex gap-3"><button disabled={busy || (status !== null && !status.configured)} className="glass-btn rounded-xl px-5 py-3 disabled:opacity-45" onClick={() => void act()}>{busy ? 'Please wait…' : status?.connected ? 'Reconnect Gmail' : 'Continue with Google'}</button>{status?.connected && <button disabled={busy} className="glass-btn rounded-xl px-4 py-3" onClick={() => void act(true)}>Disconnect</button>}</div>
      </section>
    </div>}
  </>;
}
