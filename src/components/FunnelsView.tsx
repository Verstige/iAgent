import { useEffect, useState } from 'react';
import {
  Copy,
  ExternalLink,
  GitBranch,
  Inbox,
  Link2,
  MessageSquare,
  Phone,
  Plus,
  Trash2,
} from 'lucide-react';
import type { TeamMember } from '../types';
import { GlassCard } from './GlassUI';

interface CampaignRow {
  id: string;
  name: string;
  trigger_stage: string;
  active: boolean;
  steps: Array<{ day: number; channel: string; action: string }>;
}

interface InboxThread {
  key: string;
  name: string;
  phone: string;
  lastAt: string;
  events: Array<{
    id: string;
    kind: 'call' | 'sms';
    direction?: string;
    title: string;
    body: string;
    sentiment?: string;
    createdAt: string;
  }>;
}

export function FunnelsView({
  activeUser,
  onToast,
}: {
  activeUser: TeamMember;
  onToast?: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [sub, setSub] = useState<'links' | 'workflows' | 'inbox'>('links');
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [threads, setThreads] = useState<InboxThread[]>([]);
  const [campaignName, setCampaignName] = useState('7-Day Final Expense Follow-Up');
  const [busy, setBusy] = useState(false);

  const origin = window.location.origin;
  const bookUrl = `${origin}/book/${encodeURIComponent(activeUser.id)}`;
  const quoteUrl = `${origin}/quote/${encodeURIComponent(activeUser.id)}`;
  const webhookUrl = `${origin}/api/intake/webhook/${encodeURIComponent(activeUser.id)}`;

  const loadAll = async () => {
    try {
      const [cRes, iRes] = await Promise.all([
        fetch('/api/workflows/campaigns', { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)),
        fetch('/api/inbox/threads', { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)),
      ]);
      if (Array.isArray(cRes?.campaigns)) setCampaigns(cRes.campaigns);
      if (Array.isArray(iRes?.threads)) setThreads(iRes.threads);
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    const id = window.setTimeout(() => void loadAll(), 0);
    return () => window.clearTimeout(id);
  }, []);

  const copy = (label: string, val: string) => {
    void navigator.clipboard?.writeText(val);
    onToast?.(`${label} copied!`, val, 'success');
  };

  const createPresetCampaign = async () => {
    setBusy(true);
    try {
      const r = await fetch('/api/workflows/campaigns', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: campaignName.trim() || '7-Day Final Expense Follow-Up',
          triggerStage: 'ai_call_center',
          active: true,
        }),
      });
      if (r.ok) {
        onToast?.('Workflow created!', 'Ready to run on AI Call Center leads.', 'success');
        await loadAll();
      }
    } finally {
      setBusy(false);
    }
  };

  const deleteCampaign = async (id: string) => {
    await fetch(`/api/workflows/campaigns/${id}`, { method: 'DELETE', credentials: 'include' });
    await loadAll();
  };

  return (
    <div className="flex flex-col gap-5 animate-in">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Funnels &amp; Workflows</h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Your shareable booking link, quote capture funnel, lead webhook, multi-day drip campaigns, and unified conversation inbox.
        </p>
      </div>

      {/* Sub tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'links', label: 'Funnels & Links', Icon: Link2 },
          { id: 'workflows', label: `Drip Campaigns (${campaigns.length})`, Icon: GitBranch },
          { id: 'inbox', label: `Unified Inbox (${threads.length})`, Icon: Inbox },
        ].map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSub(id as 'links' | 'workflows' | 'inbox')}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              sub === id
                ? 'bg-emerald-500 text-slate-950 shadow'
                : 'border border-black/10 bg-white/50 hover:bg-white/80 dark:border-white/15 dark:bg-white/5'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {sub === 'links' && (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
          {[
            {
              title: 'Public Booking Link',
              desc: 'Clients self-book straight onto your Calendar & AI Call Center queue.',
              url: bookUrl,
              openable: true,
            },
            {
              title: '60-Second Quote Funnel',
              desc: 'Mobile-friendly quote form for ads, bios, and referrals.',
              url: quoteUrl,
              openable: true,
            },
            {
              title: 'Lead Source Webhook',
              desc: 'Send POST leads from Facebook Ads, Integrity, or web forms directly into AI Call Center.',
              url: webhookUrl,
              openable: false,
            },
          ].map((item) => (
            <GlassCard key={item.title} className="flex flex-col justify-between gap-3 p-5">
              <div>
                <div className="text-sm font-bold">{item.title}</div>
                <p className="mt-1 text-xs opacity-70">{item.desc}</p>
                <div className="mt-3 break-all rounded-xl border border-black/10 bg-black/5 px-3 py-2 font-mono text-[12px] dark:border-white/10 dark:bg-white/5">
                  {item.url}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => copy(item.title, item.url)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" /> Copy
                </button>
                {item.openable && (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-1 rounded-full border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/20"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Open
                  </a>
                )}
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {sub === 'workflows' && (
        <GlassCard className="space-y-4 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              placeholder="Campaign name"
              className="flex-1 min-w-[200px] rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void createPresetCampaign()}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Add 7-Day Sequence
            </button>
          </div>

          {campaigns.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-black/15 p-6 text-center text-xs opacity-65 dark:border-white/15">
              No drip campaigns yet. Click <strong>Add 7-Day Sequence</strong> to create your automated follow-up playbook.
            </div>
          ) : (
            <div className="space-y-3">
              {campaigns.map((c) => (
                <div key={c.id} className="rounded-2xl border border-emerald-400/20 bg-emerald-500/5 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm">{c.name}</div>
                      <div className="text-[12px] opacity-65">
                        Trigger: {c.trigger_stage.replace(/_/g, ' ')} · {c.steps?.length || 0} steps
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteCampaign(c.id)}
                      className="rounded-lg bg-rose-500/15 p-1.5 text-rose-500 hover:bg-rose-500/25"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(c.steps || []).map((s, i) => (
                      <span
                        key={i}
                        className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[12px]"
                      >
                        Day {s.day} · {s.channel === 'call' ? '📞' : '💬'} {s.action}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      )}

      {sub === 'inbox' && (
        <GlassCard className="space-y-3 p-5">
          {threads.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-black/15 p-8 text-center text-xs opacity-65 dark:border-white/15">
              No unified threads yet — AI calls and SMS messages appear together here chronologically per client.
            </div>
          ) : (
            threads.map((t) => (
              <div key={t.key} className="rounded-2xl border border-black/10 bg-white/40 p-4 space-y-2 dark:border-white/10 dark:bg-white/5">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-sm">{t.name}</div>
                  <span className="text-[12px] opacity-60">{t.phone}</span>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {t.events.map((ev) => (
                    <div key={ev.id} className="flex items-start gap-2 rounded-xl bg-black/5 px-3 py-2 text-xs dark:bg-white/5">
                      {ev.kind === 'call' ? (
                        <Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                      )}
                      <div>
                        <div className="font-semibold">{ev.title}</div>
                        <div className="opacity-75">{ev.body}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </GlassCard>
      )}
    </div>
  );
}
