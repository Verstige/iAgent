import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CalendarCheck,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  GitBranch,
  Inbox,
  Link2,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import type { TeamMember } from '../types';
import {
  EmptyState,
  GlassCard,
  ListGroup,
  PageHeader,
  SectionHeader,
  SegmentedControl,
  Sheet,
} from './GlassUI';

interface CampaignStep {
  day: number;
  channel: 'call' | 'sms' | string;
  action: string;
}

interface CampaignRow {
  id: string;
  name: string;
  trigger_stage: string;
  active: boolean;
  steps: CampaignStep[];
  created_at?: string;
  updated_at?: string;
}

interface InboxEvent {
  id: string;
  kind: 'call' | 'sms';
  direction?: string;
  title: string;
  body: string;
  sentiment?: string;
  createdAt: string;
}

interface InboxThread {
  key: string;
  name: string;
  phone: string;
  lastAt: string;
  events: InboxEvent[];
}

type FunnelsSubTab = 'links' | 'workflows' | 'inbox';
type CampaignFilter = 'all' | 'active' | 'paused';
type InboxChannelFilter = 'all' | 'call' | 'sms';

const TRIGGER_STAGES = [
  { value: 'ai_call_center', label: 'AI Call Center' },
  { value: 'new_lead', label: 'New Lead' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'quoted', label: 'Quoted' },
  { value: 'follow_up', label: 'Follow-Up' },
  { value: 'app_submitted', label: 'App Submitted' },
];

const SEQUENCE_TEMPLATES: Array<{
  id: string;
  name: string;
  summary: string;
  triggerStage: string;
  steps: CampaignStep[];
}> = [
  {
    id: 'fe_7day',
    name: '7-Day Final Expense Follow-Up',
    summary: 'Balanced call and SMS cadence for fresh inbound leads.',
    triggerStage: 'ai_call_center',
    steps: [
      { day: 1, channel: 'call', action: 'AI Outbound Call (Initial Contact)' },
      { day: 1, channel: 'sms', action: 'Missed-Call Text-Back if unanswered' },
      { day: 2, channel: 'call', action: 'AI Follow-Up Call' },
      { day: 4, channel: 'sms', action: 'Value Check-In SMS' },
      { day: 7, channel: 'sms', action: 'Friendly Breakup Text' },
    ],
  },
  {
    id: 'missed_rescue',
    name: 'Missed-Call Rapid Rescue',
    summary: 'Fast 48-hour recovery loop for unanswered callbacks.',
    triggerStage: 'ai_call_center',
    steps: [
      { day: 0, channel: 'sms', action: 'Instant Missed-Call Text-Back' },
      { day: 1, channel: 'call', action: 'Second Attempt AI Voice Call' },
      { day: 2, channel: 'sms', action: 'Schedule-a-Time Quick Reply SMS' },
    ],
  },
  {
    id: 'quote_warmup',
    name: 'Quote Warm-Up Cadence',
    summary: 'Gentle multi-day check-ins after delivering a quote.',
    triggerStage: 'quoted',
    steps: [
      { day: 1, channel: 'sms', action: 'Quote Summary Recap SMS' },
      { day: 3, channel: 'call', action: 'Questions & Options Check-In Call' },
      { day: 6, channel: 'sms', action: 'Lock-In Coverage Reminder SMS' },
      { day: 10, channel: 'sms', action: 'Open-Door Check-In Text' },
    ],
  },
];

function formatTrigger(stage: string): string {
  const match = TRIGGER_STAGES.find((t) => t.value === stage);
  if (match) return match.label;
  return stage
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function getInitials(name: string): string {
  const parts = (name || 'L').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'L';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatRelativeTime(iso: string): string {
  if (!iso) return '';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffMs = Date.now() - ts;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'Yesterday';
  if (diffDay < 7) return `${diffDay}d`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatDateHeading(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

function sentimentPillClass(sentiment?: string): string {
  const s = (sentiment || '').toLowerCase();
  if (s === 'positive' || s === 'interested' || s === 'booked') return 'pill-ok';
  if (s === 'negative' || s === 'dnc' || s === 'opted_out') return 'pill-decline';
  if (s === 'neutral' || s === 'mixed' || s === 'callback') return 'pill-depends';
  return 'pill-neutral';
}

function normalizeTel(phone: string): string {
  return phone.replace(/[^\d+]/g, '');
}

export function FunnelsView({
  activeUser,
  onToast,
}: {
  activeUser: TeamMember;
  onToast?: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [sub, setSub] = useState<FunnelsSubTab>('links');
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [threads, setThreads] = useState<InboxThread[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showWebhookSpec, setShowWebhookSpec] = useState(false);

  // Workflows state
  const [campaignSearch, setCampaignSearch] = useState('');
  const [campaignFilter, setCampaignFilter] = useState<CampaignFilter>('all');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Builder Sheet state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('7-Day Final Expense Follow-Up');
  const [draftTrigger, setDraftTrigger] = useState('ai_call_center');
  const [draftActive, setDraftActive] = useState(true);
  const [draftSteps, setDraftSteps] = useState<CampaignStep[]>(SEQUENCE_TEMPLATES[0].steps);
  const [busy, setBusy] = useState(false);

  // Inbox state
  const [inboxSearch, setInboxSearch] = useState('');
  const [inboxFilter, setInboxFilter] = useState<InboxChannelFilter>('all');
  const [threadEventFilter, setThreadEventFilter] = useState<InboxChannelFilter>('all');
  const [selectedThreadKey, setSelectedThreadKey] = useState<string | null>(null);
  const [mobileThreadOpen, setMobileThreadOpen] = useState(false);

  const origin = window.location.origin;
  const bookUrl = `${origin}/book/${encodeURIComponent(activeUser.id)}`;
  const quoteUrl = `${origin}/quote/${encodeURIComponent(activeUser.id)}`;
  const webhookUrl = `${origin}/api/intake/webhook/${encodeURIComponent(activeUser.id)}`;

  const loadAll = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const [cRes, iRes] = await Promise.all([
        fetch('/api/workflows/campaigns', { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)),
        fetch('/api/inbox/threads', { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)),
      ]);
      if (Array.isArray(cRes?.campaigns)) setCampaigns(cRes.campaigns);
      if (Array.isArray(iRes?.threads)) {
        setThreads(iRes.threads);
        setSelectedThreadKey((prev) => {
          if (prev && iRes.threads.some((t: InboxThread) => t.key === prev)) return prev;
          return iRes.threads[0]?.key ?? null;
        });
      }
    } catch {
      // ignore offline
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void loadAll(false), 0);
    return () => window.clearTimeout(id);
  }, [loadAll]);

  const copyText = (key: string, label: string, val: string) => {
    void navigator.clipboard?.writeText(val);
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1600);
    onToast?.(`${label} copied`, val, 'success');
  };

  const openNewBuilder = (template?: (typeof SEQUENCE_TEMPLATES)[number]) => {
    const tpl = template || SEQUENCE_TEMPLATES[0];
    setEditingId(null);
    setDraftName(tpl.name);
    setDraftTrigger(tpl.triggerStage);
    setDraftActive(true);
    setDraftSteps(tpl.steps.map((s) => ({ ...s })));
    setBuilderOpen(true);
  };

  const openEditBuilder = (campaign: CampaignRow) => {
    setEditingId(campaign.id);
    setDraftName(campaign.name);
    setDraftTrigger(campaign.trigger_stage || 'ai_call_center');
    setDraftActive(campaign.active !== false);
    setDraftSteps(
      Array.isArray(campaign.steps) && campaign.steps.length > 0
        ? campaign.steps.map((s) => ({
            day: Number.isFinite(Number(s.day)) ? Number(s.day) : 1,
            channel: s.channel === 'call' ? 'call' : 'sms',
            action: String(s.action || ''),
          }))
        : [{ day: 1, channel: 'sms', action: 'Initial Follow-Up SMS' }]
    );
    setBuilderOpen(true);
  };

  const openDuplicateBuilder = (campaign: CampaignRow) => {
    setEditingId(null);
    setDraftName(`${campaign.name} (Copy)`);
    setDraftTrigger(campaign.trigger_stage || 'ai_call_center');
    setDraftActive(false);
    setDraftSteps(
      Array.isArray(campaign.steps)
        ? campaign.steps.map((s) => ({
            day: Number.isFinite(Number(s.day)) ? Number(s.day) : 1,
            channel: s.channel === 'call' ? 'call' : 'sms',
            action: String(s.action || ''),
          }))
        : []
    );
    setBuilderOpen(true);
  };

  const saveCampaign = async () => {
    const cleanName = draftName.trim();
    if (!cleanName) return;
    setBusy(true);
    try {
      const cleanSteps = draftSteps
        .map((s) => ({
          day: Math.max(0, Math.min(365, Math.round(Number(s.day) || 0))),
          channel: s.channel === 'call' ? 'call' : 'sms',
          action: s.action.trim() || (s.channel === 'call' ? 'AI Follow-Up Call' : 'Follow-Up SMS'),
        }))
        .sort((a, b) => a.day - b.day);

      const payload: Record<string, unknown> = {
        name: cleanName,
        triggerStage: draftTrigger,
        active: draftActive,
        steps: cleanSteps,
      };
      if (editingId) payload.id = editingId;

      const r = await fetch('/api/workflows/campaigns', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (r.ok) {
        onToast?.(
          editingId ? 'Sequence updated' : 'Sequence created',
          `${cleanName} · ${cleanSteps.length} ${cleanSteps.length === 1 ? 'step' : 'steps'}`,
          'success'
        );
        setBuilderOpen(false);
        setSub('workflows');
        await loadAll(false);
      } else {
        onToast?.('Could not save sequence', 'Please try again in a moment.', 'danger');
      }
    } catch {
      onToast?.('Network unavailable', 'Could not save drip campaign.', 'danger');
    } finally {
      setBusy(false);
    }
  };

  const toggleCampaignActive = async (campaign: CampaignRow) => {
    setTogglingId(campaign.id);
    const nextActive = !campaign.active;
    try {
      const r = await fetch('/api/workflows/campaigns', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: campaign.id,
          name: campaign.name,
          triggerStage: campaign.trigger_stage,
          active: nextActive,
          steps: campaign.steps || [],
        }),
      });
      if (r.ok) {
        setCampaigns((prev) =>
          prev.map((c) => (c.id === campaign.id ? { ...c, active: nextActive } : c))
        );
        onToast?.(
          nextActive ? 'Sequence activated' : 'Sequence paused',
          campaign.name,
          nextActive ? 'success' : 'info'
        );
      }
    } finally {
      setTogglingId(null);
    }
  };

  const deleteCampaign = async (id: string) => {
    setDeletingId(id);
    try {
      const r = await fetch(`/api/workflows/campaigns/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (r.ok) {
        onToast?.('Sequence removed', undefined, 'info');
        setConfirmDeleteId(null);
        await loadAll(false);
      }
    } finally {
      setDeletingId(null);
    }
  };

  const addDraftStep = (channel: 'call' | 'sms' = 'sms') => {
    const lastDay = draftSteps.length > 0 ? Number(draftSteps[draftSteps.length - 1].day) || 0 : 0;
    setDraftSteps((prev) => [
      ...prev,
      {
        day: lastDay + (channel === 'call' ? 1 : 2),
        channel,
        action: channel === 'call' ? 'AI Follow-Up Call' : 'Check-In SMS',
      },
    ]);
  };

  const updateDraftStep = (index: number, patch: Partial<CampaignStep>) => {
    setDraftSteps((prev) => prev.map((step, i) => (i === index ? { ...step, ...patch } : step)));
  };

  const moveDraftStep = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    setDraftSteps((prev) => {
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const removeDraftStep = (index: number) => {
    setDraftSteps((prev) => prev.filter((_, i) => i !== index));
  };

  // Derived metrics
  const activeCampaignCount = useMemo(
    () => campaigns.filter((c) => c.active !== false).length,
    [campaigns]
  );

  const inboxTotals = useMemo(() => {
    let calls = 0;
    let sms = 0;
    for (const t of threads) {
      for (const e of t.events) {
        if (e.kind === 'call') calls += 1;
        else sms += 1;
      }
    }
    return { calls, sms };
  }, [threads]);

  // Filtered campaigns
  const filteredCampaigns = useMemo(() => {
    const q = campaignSearch.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (campaignFilter === 'active' && !c.active) return false;
      if (campaignFilter === 'paused' && c.active) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        formatTrigger(c.trigger_stage).toLowerCase().includes(q) ||
        (c.steps || []).some((s) => s.action.toLowerCase().includes(q))
      );
    });
  }, [campaigns, campaignFilter, campaignSearch]);

  // Filtered inbox threads
  const filteredThreads = useMemo(() => {
    const q = inboxSearch.trim().toLowerCase();
    return threads.filter((t) => {
      if (inboxFilter !== 'all' && !t.events.some((e) => e.kind === inboxFilter)) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.phone.toLowerCase().includes(q) ||
        t.events.some((e) => e.body.toLowerCase().includes(q) || e.title.toLowerCase().includes(q))
      );
    });
  }, [threads, inboxFilter, inboxSearch]);

  const activeThread = useMemo(() => {
    const found = filteredThreads.find((t) => t.key === selectedThreadKey);
    return found ?? filteredThreads[0] ?? null;
  }, [filteredThreads, selectedThreadKey]);

  const chronologicalEvents = useMemo(() => {
    if (!activeThread) return [];
    const list = activeThread.events.filter(
      (ev) => threadEventFilter === 'all' || ev.kind === threadEventFilter
    );
    return [...list].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }, [activeThread, threadEventFilter]);

  const funnelItems = [
    {
      key: 'book',
      title: 'Public Booking Link',
      badge: 'Live page',
      badgeTone: 'pill-ok',
      desc: 'Clients choose a date and time slot directly into your calendar and AI Call Center queue.',
      url: bookUrl,
      openable: true,
      Icon: CalendarCheck,
    },
    {
      key: 'quote',
      title: '60-Second Quote Funnel',
      badge: 'Live page',
      badgeTone: 'pill-ok',
      desc: 'Mobile-first quote capture page built for social bios, referrals, and paid campaigns.',
      url: quoteUrl,
      openable: true,
      Icon: Sparkles,
    },
    {
      key: 'webhook',
      title: 'Lead Source Webhook',
      badge: 'POST endpoint',
      badgeTone: 'pill-neutral',
      desc: 'Route leads from Facebook Ads, web forms, or partners straight into your outbound queue.',
      url: webhookUrl,
      openable: false,
      Icon: Webhook,
    },
  ];

  return (
    <div className="flex flex-col gap-6 pb-20 animate-in">
      {/* Top Page Header + Action Toolbar */}
      <PageHeader
        eyebrow="Growth & Automation"
        title="Funnels & Workflows"
        subtitle="Shareable capture links, multi-day drip campaigns, and a unified call and SMS inbox."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadAll(true)}
              disabled={refreshing}
              className="glass-btn inline-flex items-center justify-center gap-1.5 rounded-full h-9 w-9 sm:w-auto sm:px-3.5 text-[13px] font-medium cursor-pointer disabled:opacity-50 shrink-0"
              aria-label="Refresh funnels, workflows, and inbox"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => copyText('hdr_book', 'Booking link', bookUrl)}
              className="glass-btn inline-flex items-center justify-center gap-1.5 rounded-full h-9 px-3.5 text-[13px] font-medium cursor-pointer shrink-0"
            >
              {copiedKey === 'hdr_book' ? (
                <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span className="sm:hidden">{copiedKey === 'hdr_book' ? 'Copied' : 'Booking'}</span>
              <span className="hidden sm:inline">{copiedKey === 'hdr_book' ? 'Copied' : 'Copy booking'}</span>
            </button>
            <button
              type="button"
              onClick={() => openNewBuilder()}
              className="primary-glass-btn inline-flex items-center justify-center gap-1.5 rounded-full h-9 px-4 text-[13px] font-medium cursor-pointer shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>New sequence</span>
            </button>
          </>
        }
      />

      {/* Quiet Overview Strip — compact 3-up row on mobile so tabs stay above the fold */}
      <ListGroup className="grid grid-cols-3 divide-y-0 divide-x divide-[var(--divider)]">
        <button
          type="button"
          onClick={() => setSub('links')}
          className={`flex items-center justify-between gap-2 px-3 py-3 sm:px-5 sm:py-4 text-left transition-colors cursor-pointer border-t-0 ${
            sub === 'links' ? 'bg-[var(--bg-fill)]' : 'hover:bg-[var(--bg-fill)]/70'
          }`}
        >
          <div className="min-w-0">
            <p className="text-[11.5px] sm:text-[12.5px] font-medium text-[var(--text-muted)] truncate">Funnels</p>
            <p className="mt-0.5 text-[20px] sm:text-[22px] font-semibold tracking-tight tabular-nums text-[var(--text-primary)]">
              3
            </p>
            <p className="hidden sm:block text-[12px] text-[var(--text-secondary)] truncate">Booking, quote &amp; webhook</p>
          </div>
          <div className="hidden sm:flex w-9 h-9 rounded-[11px] bg-[var(--bg-fill)] items-center justify-center text-[var(--text-secondary)] shrink-0">
            <Link2 className="h-4 w-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSub('workflows')}
          className={`flex items-center justify-between gap-2 px-3 py-3 sm:px-5 sm:py-4 text-left transition-colors cursor-pointer border-t-0 ${
            sub === 'workflows' ? 'bg-[var(--bg-fill)]' : 'hover:bg-[var(--bg-fill)]/70'
          }`}
        >
          <div className="min-w-0">
            <p className="text-[11.5px] sm:text-[12.5px] font-medium text-[var(--text-muted)] truncate">Drip flows</p>
            <p className="mt-0.5 text-[20px] sm:text-[22px] font-semibold tracking-tight tabular-nums text-[var(--text-primary)]">
              {campaigns.length}
            </p>
            <p className="hidden sm:block text-[12px] text-[var(--text-secondary)] truncate">
              {activeCampaignCount} active · {campaigns.length - activeCampaignCount} paused
            </p>
          </div>
          <div className="hidden sm:flex w-9 h-9 rounded-[11px] bg-[var(--bg-fill)] items-center justify-center text-[var(--text-secondary)] shrink-0">
            <GitBranch className="h-4 w-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSub('inbox')}
          className={`flex items-center justify-between gap-2 px-3 py-3 sm:px-5 sm:py-4 text-left transition-colors cursor-pointer border-t-0 ${
            sub === 'inbox' ? 'bg-[var(--bg-fill)]' : 'hover:bg-[var(--bg-fill)]/70'
          }`}
        >
          <div className="min-w-0">
            <p className="text-[11.5px] sm:text-[12.5px] font-medium text-[var(--text-muted)] truncate">Inbox</p>
            <p className="mt-0.5 text-[20px] sm:text-[22px] font-semibold tracking-tight tabular-nums text-[var(--text-primary)]">
              {threads.length}
            </p>
            <p className="hidden sm:block text-[12px] text-[var(--text-secondary)] tabular-nums truncate">
              {inboxTotals.calls} calls · {inboxTotals.sms} SMS
            </p>
          </div>
          <div className="hidden sm:flex w-9 h-9 rounded-[11px] bg-[var(--bg-fill)] items-center justify-center text-[var(--text-secondary)] shrink-0">
            <Inbox className="h-4 w-4" />
          </div>
        </button>
      </ListGroup>

      {/* Sub-navigation Toolbar — fits cleanly on 390px mobile with zero clipping */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="grid grid-cols-3 sm:inline-flex items-center rounded-[12px] p-1 gap-0.5 bg-[var(--bg-fill)] w-full sm:w-auto"
          role="tablist"
          aria-label="Funnels and workflows sections"
        >
          {(
            [
              { value: 'links', label: 'Funnels & Links', short: 'Links', badge: 3 },
              { value: 'workflows', label: 'Drip Campaigns', short: 'Drips', badge: campaigns.length },
              { value: 'inbox', label: 'Unified Inbox', short: 'Inbox', badge: threads.length },
            ] as const
          ).map((opt) => {
            const active = sub === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSub(opt.value)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-[9px] px-2.5 sm:px-3.5 py-1.5 text-[13px] font-medium transition-all duration-150 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="sm:hidden">{opt.short}</span>
                <span className="hidden sm:inline">{opt.label}</span>
                {opt.badge > 0 ? (
                  <span
                    className={`rounded-full px-1.5 text-[11.5px] font-medium tabular-nums ${
                      active ? 'bg-[var(--bg-fill)] text-[var(--text-secondary)]' : 'opacity-70'
                    }`}
                  >
                    {opt.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <span className="hidden sm:inline text-[12.5px] text-[var(--text-muted)]">
          {loading ? 'Loading workspace…' : refreshing ? 'Refreshing…' : 'All changes sync live'}
        </span>
      </div>

      {/* =================================================================
          1. FUNNELS & LINKS
          ================================================================= */}
      {sub === 'links' && (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {funnelItems.map(({ key, title, badge, badgeTone, desc, url, openable, Icon }) => {
              const isCopied = copiedKey === key;
              return (
                <GlassCard key={key} className="flex flex-col justify-between gap-5 p-5 sm:p-6">
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="w-10 h-10 rounded-[12px] bg-[var(--bg-fill)] border border-[var(--divider)] flex items-center justify-center text-[var(--text-primary)] shrink-0">
                        <Icon className="h-[18px] w-[18px]" />
                      </div>
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-medium ${badgeTone}`}
                      >
                        {badge}
                      </span>
                    </div>

                    <div>
                      <h2 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
                        {title}
                      </h2>
                      <p className="mt-1 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                        {desc}
                      </p>
                    </div>

                    <div className="rounded-[12px] bg-[var(--bg-fill)] border border-[var(--divider)] px-3 py-2.5 font-mono text-[12px] text-[var(--text-secondary)] overflow-x-auto whitespace-nowrap select-all">
                      {url}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => copyText(key, title, url)}
                      className={`${
                        isCopied ? 'glass-btn' : 'primary-glass-btn'
                      } inline-flex flex-1 items-center justify-center gap-1.5 rounded-full h-9 px-4 text-[13px] font-medium cursor-pointer`}
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy URL</span>
                        </>
                      )}
                    </button>
                    {openable && (
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="glass-btn inline-flex items-center justify-center gap-1.5 rounded-full h-9 px-4 text-[13px] font-medium"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Open</span>
                      </a>
                    )}
                  </div>
                </GlassCard>
              );
            })}
          </div>

          <section className="space-y-3">
            <SectionHeader
              title="How leads flow"
              subtitle="Every submission lands automatically in your call center queue and conversation history."
              action={
                <button
                  type="button"
                  onClick={() => setShowWebhookSpec((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-full px-3 h-8 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  aria-expanded={showWebhookSpec}
                >
                  <span>Webhook fields</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform duration-150 ${
                      showWebhookSpec ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              }
            />

            <ListGroup className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--divider)]">
              {[
                {
                  step: '01',
                  title: 'Capture',
                  desc: 'Booking form, quote page, or POST webhook collects name, phone, state, and goal.',
                },
                {
                  step: '02',
                  title: 'Queue & trigger',
                  desc: 'Leads route straight into the AI Call Center queue ready for automated outreach.',
                },
                {
                  step: '03',
                  title: 'Track in one thread',
                  desc: 'Every AI call summary and SMS reply merges chronologically in Unified Inbox.',
                },
              ].map((item) => (
                <div key={item.step} className="px-5 py-4 border-t-0">
                  <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-muted)] tabular-nums">
                    <span>{item.step}</span>
                    <span className="h-px flex-1 bg-[var(--divider)]" />
                  </div>
                  <p className="mt-2 text-[14.5px] font-semibold text-[var(--text-primary)]">{item.title}</p>
                  <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">{item.desc}</p>
                </div>
              ))}
            </ListGroup>

            {showWebhookSpec && (
              <GlassCard variant="subtle" className="p-4 sm:p-5 space-y-2 animate-in">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                    POST payload example
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        'webhook_json',
                        'Webhook JSON',
                        JSON.stringify(
                          {
                            name: 'Jane Doe',
                            phone: '+14435551234',
                            email: 'jane@example.com',
                            state: 'MD',
                            goal: 'final_expense',
                            source: 'facebook_ads',
                            notes: 'Prefers afternoon call',
                          },
                          null,
                          2
                        )
                      )
                    }
                    className="glass-btn inline-flex items-center gap-1 rounded-full h-7 px-3 text-[12px] font-medium cursor-pointer"
                  >
                    {copiedKey === 'webhook_json' ? (
                      <>
                        <Check className="h-3 w-3 text-[var(--status-ok)]" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy JSON
                      </>
                    )}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-[12px] bg-[var(--bg-fill)] border border-[var(--divider)] p-3 font-mono text-[12px] leading-relaxed text-[var(--text-secondary)]">
{`{
  "name": "Jane Doe",
  "phone": "+14435551234",
  "email": "jane@example.com",
  "state": "MD",
  "goal": "final_expense",
  "source": "facebook_ads",
  "notes": "Prefers afternoon call"
}`}
                </pre>
              </GlassCard>
            )}
          </section>
        </div>
      )}

      {/* =================================================================
          2. DRIP CAMPAIGNS / WORKFLOW BUILDER + LIST
          ================================================================= */}
      {sub === 'workflows' && (
        <div className="flex flex-col gap-6">
          {/* Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
              <input
                type="search"
                value={campaignSearch}
                onChange={(e) => setCampaignSearch(e.target.value)}
                placeholder="Search campaigns, triggers, or steps…"
                aria-label="Search drip campaigns"
                className="glass-input !pl-10 !pr-9 !h-10 !rounded-full !text-[13.5px]"
              />
              {campaignSearch && (
                <button
                  type="button"
                  onClick={() => setCampaignSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-muted)] cursor-pointer"
                  aria-label="Clear campaign search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl<CampaignFilter>
                size="sm"
                value={campaignFilter}
                onChange={setCampaignFilter}
                options={[
                  { value: 'all', label: 'All', badge: campaigns.length },
                  { value: 'active', label: 'Active', badge: activeCampaignCount },
                  { value: 'paused', label: 'Paused', badge: campaigns.length - activeCampaignCount },
                ]}
              />
            </div>
          </div>

          {/* Campaign List */}
          {filteredCampaigns.length === 0 ? (
            <GlassCard className="p-5 sm:p-6">
              <EmptyState
                icon={<GitBranch className="h-8 w-8" />}
                title={campaigns.length === 0 ? 'No drip campaigns yet' : 'No matching sequences'}
                description={
                  campaigns.length === 0
                    ? 'Build an automated call and SMS sequence so every new lead receives timely follow-up.'
                    : 'Try clearing your search or switching the status filter.'
                }
                action={
                  campaigns.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => openNewBuilder(SEQUENCE_TEMPLATES[0])}
                      className="primary-glass-btn inline-flex items-center gap-1.5 rounded-full h-9 px-4 text-[13px] font-medium cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Create 7-Day Sequence</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setCampaignSearch('');
                        setCampaignFilter('all');
                      }}
                      className="glass-btn inline-flex items-center gap-1.5 rounded-full h-9 px-4 text-[13px] font-medium cursor-pointer"
                    >
                      Clear filters
                    </button>
                  )
                }
              />
            </GlassCard>
          ) : (
            <div className="flex flex-col gap-3.5">
              {filteredCampaigns.map((c) => {
                const steps = Array.isArray(c.steps) ? c.steps : [];
                const callCount = steps.filter((s) => s.channel === 'call').length;
                const smsCount = steps.length - callCount;
                const isConfirming = confirmDeleteId === c.id;

                return (
                  <GlassCard key={c.id} className="p-5 sm:p-6 space-y-4">
                    {/* Header Row */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
                            {c.name}
                          </h3>
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-medium ${
                              c.active ? 'pill-ok' : 'pill-neutral'
                            }`}
                          >
                            {c.active ? 'Active' : 'Paused'}
                          </span>
                        </div>
                        <p className="text-[13px] text-[var(--text-muted)] tabular-nums">
                          Trigger: <span className="text-[var(--text-secondary)] font-medium">{formatTrigger(c.trigger_stage)}</span>
                          {' · '}
                          {steps.length} {steps.length === 1 ? 'step' : 'steps'}
                          {steps.length > 0 ? ` (${callCount} call${callCount === 1 ? '' : 's'}, ${smsCount} SMS)` : ''}
                        </p>
                      </div>

                      {/* Controls */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={c.active}
                          aria-label={`${c.active ? 'Pause' : 'Activate'} ${c.name}`}
                          disabled={togglingId === c.id}
                          onClick={() => void toggleCampaignActive(c)}
                          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
                            c.active
                              ? 'bg-[var(--accent)] border-transparent'
                              : 'bg-[var(--bg-fill-hover)] border-[var(--divider)]'
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 rounded-full bg-[var(--bg-elevated)] shadow-[0_1px_3px_rgba(0,0,0,0.2)] transition-transform duration-150 ${
                              c.active ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditBuilder(c)}
                          className="glass-btn inline-flex items-center gap-1.5 rounded-full h-8 px-3 text-[12.5px] font-medium cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openDuplicateBuilder(c)}
                          className="glass-btn inline-flex items-center justify-center rounded-full w-8 h-8 cursor-pointer"
                          title="Duplicate sequence"
                          aria-label={`Duplicate ${c.name}`}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>

                        {isConfirming ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === c.id}
                              onClick={() => void deleteCampaign(c.id)}
                              className="inline-flex items-center rounded-full h-8 px-3 text-[12px] font-medium pill-decline cursor-pointer disabled:opacity-50"
                            >
                              {deletingId === c.id ? 'Removing…' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="glass-btn inline-flex items-center justify-center rounded-full w-8 h-8 cursor-pointer"
                              aria-label="Cancel delete"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(c.id)}
                            className="inline-flex items-center justify-center rounded-full w-8 h-8 bg-[var(--bg-fill)] text-[var(--text-secondary)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] transition-colors cursor-pointer"
                            title="Delete sequence"
                            aria-label={`Delete ${c.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Visual Step Flow Preview — 1 crisp row on desktop when <=5 steps, horizontal scroll on mobile */}
                    {steps.length > 0 && (
                      <div className="pt-1 overflow-x-auto lg:overflow-visible">
                        <div className="flex items-stretch gap-2 min-w-max lg:min-w-0 lg:grid lg:grid-cols-3 xl:grid-cols-5 pb-1">
                          {steps.map((s, idx) => {
                            const isCall = s.channel === 'call';
                            return (
                              <div
                                key={`${c.id}-step-${idx}`}
                                className="rounded-[14px] bg-[var(--bg-fill)] border border-[var(--divider)] px-3 py-2.5 flex items-start gap-2.5 min-w-[168px] max-w-[220px] lg:min-w-0 lg:max-w-none"
                              >
                                <div className="w-7 h-7 rounded-[9px] bg-[var(--bg-elevated)] border border-[var(--divider)] flex items-center justify-center text-[var(--text-primary)] shrink-0 mt-0.5">
                                  {isCall ? (
                                    <Phone className="h-3.5 w-3.5" />
                                  ) : (
                                    <MessageSquare className="h-3.5 w-3.5" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <p className="text-[11.5px] font-medium text-[var(--text-muted)] tabular-nums">
                                    Step {idx + 1} · Day {s.day} · {isCall ? 'Call' : 'SMS'}
                                  </p>
                                  <p className="text-[12.5px] font-medium text-[var(--text-primary)] leading-snug line-clamp-2 mt-0.5">
                                    {s.action}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </GlassCard>
                );
              })}
            </div>
          )}

          {/* Starter Blueprints */}
          <section className="space-y-3">
            <SectionHeader
              title="Starter blueprints"
              subtitle="Launch a pre-built cadence and customize every day, channel, and message before saving."
            />
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
              {SEQUENCE_TEMPLATES.map((tpl) => (
                <GlassCard
                  key={tpl.id}
                  className="p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-medium text-[var(--text-muted)]">
                        {formatTrigger(tpl.triggerStage)}
                      </span>
                      <span className="rounded-full bg-[var(--pill-bg)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-secondary)] tabular-nums">
                        {tpl.steps.length} steps
                      </span>
                    </div>
                    <h3 className="mt-2 text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
                      {tpl.name}
                    </h3>
                    <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      {tpl.summary}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openNewBuilder(tpl)}
                    className="glass-btn inline-flex items-center justify-center gap-1.5 rounded-full h-9 px-4 text-[13px] font-medium cursor-pointer w-full sm:w-auto self-start"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Use blueprint</span>
                  </button>
                </GlassCard>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* =================================================================
          3. UNIFIED INBOX (CONVERSATION LIST + THREAD VIEW)
          ================================================================= */}
      {sub === 'inbox' && (
        <GlassCard className="overflow-hidden p-0">
          {threads.length === 0 ? (
            <div className="p-6 sm:p-8">
              <EmptyState
                icon={<Inbox className="h-8 w-8" />}
                title="No conversations yet"
                description="AI calls, summaries, and SMS messages appear together here chronologically for each client."
                action={
                  <button
                    type="button"
                    onClick={() => void loadAll(true)}
                    className="glass-btn inline-flex items-center gap-1.5 rounded-full h-9 px-4 text-[13px] font-medium cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                    <span>Check for updates</span>
                  </button>
                }
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[540px] lg:h-[68vh] lg:max-h-[760px]">
              {/* Left Pane: Conversation List */}
              <aside
                className={`lg:col-span-4 flex flex-col border-b lg:border-b-0 lg:border-r border-[var(--divider)] min-h-0 ${
                  mobileThreadOpen ? 'hidden lg:flex' : 'flex'
                }`}
              >
                <div className="p-4 border-b border-[var(--divider)] space-y-3 shrink-0">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
                      Conversations
                    </h2>
                    <span className="rounded-full bg-[var(--pill-bg)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--text-secondary)] tabular-nums">
                      {filteredThreads.length}
                    </span>
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <input
                      type="search"
                      value={inboxSearch}
                      onChange={(e) => setInboxSearch(e.target.value)}
                      placeholder="Search name, phone, message…"
                      aria-label="Search conversations"
                      className="glass-input !pl-9 !pr-8 !py-2 !rounded-full !text-[13px]"
                    />
                    {inboxSearch && (
                      <button
                        type="button"
                        onClick={() => setInboxSearch('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-muted)] cursor-pointer"
                        aria-label="Clear inbox search"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5" role="group" aria-label="Filter conversations by channel">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'call', label: 'Calls' },
                        { id: 'sms', label: 'SMS' },
                      ] as const
                    ).map((opt) => {
                      const active = inboxFilter === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setInboxFilter(opt.id)}
                          aria-pressed={active}
                          className={`rounded-full px-3 h-7 text-[12px] font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                              : 'bg-[var(--bg-fill)] text-[var(--text-secondary)] hover:bg-[var(--bg-fill-hover)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-[var(--divider)]">
                  {filteredThreads.length === 0 ? (
                    <div className="p-6 text-center text-[13px] text-[var(--text-muted)]">
                      No conversations match this filter.
                    </div>
                  ) : (
                    filteredThreads.map((t) => {
                      const selected = activeThread?.key === t.key;
                      const latest = t.events[0];
                      const callCount = t.events.filter((e) => e.kind === 'call').length;
                      const smsCount = t.events.length - callCount;
                      return (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => {
                            setSelectedThreadKey(t.key);
                            setThreadEventFilter('all');
                            setMobileThreadOpen(true);
                          }}
                          className={`w-full px-4 py-3.5 text-left flex items-start gap-3 transition-colors cursor-pointer relative ${
                            selected
                              ? 'bg-[var(--accent-soft)]'
                              : 'hover:bg-[var(--bg-fill)]/70'
                          }`}
                        >
                          {selected && (
                            <span
                              className="hidden lg:block absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-[var(--accent)]"
                              aria-hidden="true"
                            />
                          )}
                          <div className="w-10 h-10 rounded-full bg-[var(--bg-fill)] border border-[var(--divider)] flex items-center justify-center text-[13px] font-semibold text-[var(--text-primary)] shrink-0">
                            {getInitials(t.name)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                                {t.name}
                              </span>
                              <span className="shrink-0 text-[12px] text-[var(--text-muted)] tabular-nums">
                                {formatRelativeTime(t.lastAt)}
                              </span>
                            </div>

                            {latest && (
                              <div className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-[var(--text-secondary)]">
                                {latest.kind === 'call' ? (
                                  <Phone className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                                ) : (
                                  <MessageSquare className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                                )}
                                <span className="truncate">{latest.body || latest.title}</span>
                              </div>
                            )}

                            <div className="mt-1.5 flex items-center justify-between gap-2">
                              <span className="text-[11.5px] text-[var(--text-muted)] truncate tabular-nums">
                                {t.phone || 'No phone number'}
                              </span>
                              <span className="shrink-0 rounded-full bg-[var(--bg-fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
                                {callCount > 0 && smsCount > 0
                                  ? `${callCount}c · ${smsCount}s`
                                  : callCount > 0
                                  ? `${callCount} call${callCount === 1 ? '' : 's'}`
                                  : `${smsCount} SMS`}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </aside>

              {/* Right Pane: Active Thread View */}
              <div
                className={`lg:col-span-8 flex flex-col min-h-0 ${
                  mobileThreadOpen ? 'flex' : 'hidden lg:flex'
                }`}
              >
                {!activeThread ? (
                  <div className="flex-1 flex items-center justify-center p-8">
                    <EmptyState
                      icon={<MessageSquare className="h-7 w-7" />}
                      title="Select a conversation"
                      description="Choose a contact on the left to review their complete call and SMS timeline."
                    />
                  </div>
                ) : (
                  <>
                    {/* Thread Header */}
                    <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--divider)] flex flex-wrap items-center justify-between gap-3 shrink-0">
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => setMobileThreadOpen(false)}
                          className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] text-[var(--text-primary)] shrink-0 cursor-pointer"
                          aria-label="Back to conversations"
                        >
                          <ArrowLeft className="h-4 w-4" />
                        </button>
                        <div className="w-10 h-10 rounded-full bg-[var(--bg-fill)] border border-[var(--divider)] flex items-center justify-center text-[13px] font-semibold text-[var(--text-primary)] shrink-0">
                          {getInitials(activeThread.name)}
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
                            {activeThread.name}
                          </h3>
                          <p className="text-[12.5px] text-[var(--text-muted)] truncate tabular-nums">
                            {activeThread.phone || 'Unknown number'} · {activeThread.events.length}{' '}
                            {activeThread.events.length === 1 ? 'event' : 'events'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {activeThread.phone && (
                          <>
                            <button
                              type="button"
                              onClick={() => copyText(`phone_${activeThread.key}`, 'Phone number', activeThread.phone)}
                              className="glass-btn inline-flex items-center justify-center gap-1 rounded-full h-8 px-3 text-[12px] font-medium cursor-pointer"
                              aria-label="Copy phone number"
                            >
                              {copiedKey === `phone_${activeThread.key}` ? (
                                <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              <span className="hidden sm:inline">Copy</span>
                            </button>
                            <a
                              href={`tel:${normalizeTel(activeThread.phone)}`}
                              className="glass-btn inline-flex items-center justify-center gap-1 rounded-full h-8 px-3 text-[12px] font-medium"
                              aria-label={`Call ${activeThread.name}`}
                            >
                              <Phone className="h-3.5 w-3.5" />
                              <span className="hidden sm:inline">Call</span>
                            </a>
                            <a
                              href={`sms:${normalizeTel(activeThread.phone)}`}
                              className="primary-glass-btn inline-flex items-center justify-center gap-1 rounded-full h-8 px-3 text-[12px] font-medium"
                              aria-label={`Text ${activeThread.name}`}
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                              <span className="hidden sm:inline">Text</span>
                            </a>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Thread Sub-filter */}
                    <div className="px-4 sm:px-5 py-2 border-b border-[var(--divider)] flex items-center justify-between gap-2 shrink-0 bg-[var(--glass-bg-subtle)]">
                      <span className="text-[12px] text-[var(--text-muted)]">Timeline view</span>
                      <div className="flex items-center gap-1">
                        {(
                          [
                            { id: 'all', label: 'All' },
                            { id: 'call', label: 'Calls' },
                            { id: 'sms', label: 'SMS' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setThreadEventFilter(opt.id)}
                            className={`rounded-full px-2.5 h-6 text-[11.5px] font-medium transition-colors cursor-pointer ${
                              threadEventFilter === opt.id
                                ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Chronological Thread Body */}
                    <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-3">
                      {chronologicalEvents.length === 0 ? (
                        <div className="py-12 text-center text-[13px] text-[var(--text-muted)]">
                          No {threadEventFilter === 'call' ? 'calls' : 'SMS messages'} recorded for this contact.
                        </div>
                      ) : (
                        chronologicalEvents.map((ev, idx) => {
                          const prev = chronologicalEvents[idx - 1];
                          const dateHeading = formatDateHeading(ev.createdAt);
                          const showDate = !prev || formatDateHeading(prev.createdAt) !== dateHeading;

                          return (
                            <div key={ev.id} className="space-y-3">
                              {showDate && dateHeading && (
                                <div className="flex items-center gap-3 py-1">
                                  <span className="h-px flex-1 bg-[var(--divider)]" />
                                  <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                                    {dateHeading}
                                  </span>
                                  <span className="h-px flex-1 bg-[var(--divider)]" />
                                </div>
                              )}

                              {ev.kind === 'call' ? (
                                <div className="rounded-[16px] bg-[var(--bg-fill)] border border-[var(--divider)] p-4 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <div className="w-7 h-7 rounded-[9px] bg-[var(--bg-elevated)] border border-[var(--divider)] flex items-center justify-center text-[var(--text-primary)] shrink-0">
                                        <Phone className="h-3.5 w-3.5" />
                                      </div>
                                      <span className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                                        {ev.title}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      {ev.sentiment && (
                                        <span
                                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11.5px] font-medium capitalize ${sentimentPillClass(
                                            ev.sentiment
                                          )}`}
                                        >
                                          {ev.sentiment}
                                        </span>
                                      )}
                                      <span className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
                                        {formatTime(ev.createdAt)}
                                      </span>
                                    </div>
                                  </div>
                                  <p className="text-[13.5px] leading-relaxed text-[var(--text-secondary)] pl-9">
                                    {ev.body}
                                  </p>
                                </div>
                              ) : (
                                <div
                                  className={`flex flex-col ${
                                    ev.direction === 'outbound' ? 'items-end' : 'items-start'
                                  }`}
                                >
                                  <div
                                    className={`max-w-[85%] sm:max-w-[74%] px-4 py-2.5 text-[13.5px] leading-relaxed ${
                                      ev.direction === 'outbound'
                                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] rounded-[18px] rounded-br-[6px]'
                                        : 'bg-[var(--bg-fill)] text-[var(--text-primary)] border border-[var(--divider)] rounded-[18px] rounded-bl-[6px]'
                                    }`}
                                  >
                                    {ev.body}
                                  </div>
                                  <span className="mt-1 px-1 text-[11.5px] text-[var(--text-muted)] tabular-nums">
                                    {ev.direction === 'outbound' ? 'Outbound SMS' : 'Inbound SMS'} ·{' '}
                                    {formatTime(ev.createdAt)}
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Subtle Footer */}
                    <div className="px-4 sm:px-5 py-3 border-t border-[var(--divider)] bg-[var(--glass-bg-subtle)] flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-muted)] shrink-0">
                      <span>Unified history of AI calls &amp; two-way SMS</span>
                      <span className="tabular-nums">
                        Last activity {formatRelativeTime(activeThread.lastAt)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </GlassCard>
      )}

      {/* =================================================================
          WORKFLOW / DRIP SEQUENCE BUILDER SHEET
          ================================================================= */}
      <Sheet
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        maxWidth="max-w-[620px]"
        title={editingId ? 'Edit drip sequence' : 'New drip sequence'}
        subtitle="Configure trigger stage, status, and multi-day call or SMS steps."
        footer={
          <>
            <button
              type="button"
              onClick={() => setBuilderOpen(false)}
              className="glass-btn inline-flex items-center justify-center rounded-full h-9 px-4 text-[13px] font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || !draftName.trim() || draftSteps.length === 0}
              onClick={() => void saveCampaign()}
              className="primary-glass-btn inline-flex items-center justify-center gap-1.5 rounded-full h-9 px-5 text-[13px] font-medium cursor-pointer disabled:opacity-45"
            >
              {busy ? 'Saving…' : editingId ? 'Save changes' : 'Create sequence'}
            </button>
          </>
        }
      >
        <div className="space-y-5">
          {/* Quick template selector when creating */}
          {!editingId && (
            <div className="space-y-2">
              <p className="text-[12px] font-medium text-[var(--text-muted)]">Start from blueprint</p>
              <div className="flex flex-wrap gap-1.5">
                {SEQUENCE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      setDraftName(tpl.name);
                      setDraftTrigger(tpl.triggerStage);
                      setDraftSteps(tpl.steps.map((s) => ({ ...s })));
                    }}
                    className="rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {tpl.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Basics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                Sequence name
              </label>
              <input
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="e.g. 7-Day Final Expense Follow-Up"
                className="glass-input"
              />
            </div>

            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                Trigger pipeline stage
              </label>
              <select
                value={draftTrigger}
                onChange={(e) => setDraftTrigger(e.target.value)}
                className="glass-input"
              >
                {TRIGGER_STAGES.map((st) => (
                  <option key={st.value} value={st.value}>
                    {st.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col justify-end">
              <div className="flex items-center justify-between rounded-[14px] bg-[var(--bg-fill)] border border-[var(--divider)] px-3.5 h-[42px]">
                <span className="text-[13.5px] font-medium text-[var(--text-primary)]">
                  {draftActive ? 'Active on save' : 'Start paused'}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draftActive}
                  aria-label="Toggle sequence active status"
                  onClick={() => setDraftActive((v) => !v)}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-colors cursor-pointer ${
                    draftActive
                      ? 'bg-[var(--accent)] border-transparent'
                      : 'bg-[var(--bg-fill-hover)] border-[var(--divider)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-[var(--bg-elevated)] shadow-sm transition-transform duration-150 ${
                      draftActive ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>

          {/* Visual Vertical Workflow Steps */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                Sequence steps ({draftSteps.length})
              </p>
              <span className="text-[12px] text-[var(--text-muted)]">Sorted by day on save</span>
            </div>

            {/* Trigger anchor node */}
            <div className="flex flex-col">
              <div className="inline-flex self-start items-center gap-2 rounded-full bg-[var(--bg-fill)] border border-[var(--divider)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
                <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />
                <span>When lead enters</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {formatTrigger(draftTrigger)}
                </span>
              </div>

              {draftSteps.map((step, index) => (
                <div key={index} className="flex flex-col">
                  <div className="ml-5 h-4 w-px bg-[var(--divider)]" aria-hidden="true" />
                  <div className="rounded-[16px] bg-[var(--bg-fill)] border border-[var(--divider)] p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[12px] font-medium text-[var(--text-muted)] tabular-nums">
                          Step {index + 1}
                        </span>
                        <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                          <span>Day</span>
                          <input
                            type="number"
                            min={0}
                            max={365}
                            value={step.day}
                            onChange={(e) =>
                              updateDraftStep(index, { day: Math.max(0, Number(e.target.value) || 0) })
                            }
                            aria-label={`Step ${index + 1} day offset`}
                            className="glass-input !w-16 !py-1 !px-2 !rounded-[9px] !text-[12.5px] tabular-nums text-center"
                          />
                        </label>
                        <div className="inline-flex items-center rounded-[10px] p-0.5 bg-[var(--bg-elevated)] border border-[var(--divider)]">
                          {(
                            [
                              { id: 'call', label: 'Call', Icon: Phone },
                              { id: 'sms', label: 'SMS', Icon: MessageSquare },
                            ] as const
                          ).map(({ id, label, Icon }) => {
                            const active = (step.channel === 'call' ? 'call' : 'sms') === id;
                            return (
                              <button
                                key={id}
                                type="button"
                                onClick={() => updateDraftStep(index, { channel: id })}
                                className={`inline-flex items-center gap-1 rounded-[7px] px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                <Icon className="h-3 w-3" />
                                <span>{label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => moveDraftStep(index, -1)}
                          className="w-7 h-7 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] disabled:opacity-30 cursor-pointer"
                          aria-label={`Move step ${index + 1} up`}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={index === draftSteps.length - 1}
                          onClick={() => moveDraftStep(index, 1)}
                          className="w-7 h-7 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] disabled:opacity-30 cursor-pointer"
                          aria-label={`Move step ${index + 1} down`}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={draftSteps.length <= 1}
                          onClick={() => removeDraftStep(index)}
                          className="w-7 h-7 rounded-full hover:bg-[var(--status-danger-bg)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)] disabled:opacity-30 cursor-pointer"
                          aria-label={`Remove step ${index + 1}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <input
                      value={step.action}
                      onChange={(e) => updateDraftStep(index, { action: e.target.value })}
                      placeholder={
                        step.channel === 'call'
                          ? 'Describe the AI call objective…'
                          : 'Describe the SMS touchpoint…'
                      }
                      aria-label={`Step ${index + 1} action`}
                      className="glass-input !bg-[var(--bg-elevated)] !py-2 !text-[13px]"
                    />
                  </div>
                </div>
              ))}

              <div className="ml-5 h-4 w-px bg-[var(--divider)]" aria-hidden="true" />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => addDraftStep('call')}
                  className="glass-btn inline-flex items-center gap-1.5 rounded-full h-8 px-3.5 text-[12.5px] font-medium cursor-pointer"
                >
                  <Phone className="h-3.5 w-3.5" />
                  <span>Add call step</span>
                </button>
                <button
                  type="button"
                  onClick={() => addDraftStep('sms')}
                  className="glass-btn inline-flex items-center gap-1.5 rounded-full h-8 px-3.5 text-[12.5px] font-medium cursor-pointer"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>Add SMS step</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
