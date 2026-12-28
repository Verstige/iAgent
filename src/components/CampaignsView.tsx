import { PublicSlugEditor } from './PublicSlugEditor';
import { useScrollResetOnChange } from '../hooks/useScrollReset';
import { APP_URL } from '../utils/appUrl';
import { CampaignDeliveryPanel } from './CampaignDeliveryPanel';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart3,
  CalendarCheck,
  Check,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  FlaskConical,
  GitBranch,
  Globe,
  Inbox,
  Layers,
  Link2,
  Lock,
  Mail,
  MessageSquare,
  Pencil,
  Phone,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Sparkles,
  Trash2,
  Webhook,
  X,
  Zap,
  AlertTriangle,
} from 'lucide-react';
import { PIPELINE_STAGES } from '../data/carriers';
import { campaignsApi } from '../services/campaignsApi';
import type { CrmClient, PipelineColumn, TeamMember } from '../types';
import { getDefaultPipelineColumns } from '../utils/kanbanColumns';
import type {
  AutomationRunLog,
  CampaignAutomation,
  CampaignsOverviewPayload,
  CampaignStep,
  CampaignTemplate,
  CampaignVisibility,
  DripCampaign,
} from '../types/campaigns';
import { AutomationBuilder } from './AutomationBuilder';
import { CampaignDragBuilder } from './CampaignDragBuilder';
import { graphToDripSteps } from '../utils/campaignBuilderState';
import type { BuilderGraph } from '../data/campaignPresets';
import {
  EmptyState,
  GlassCard,
  ListGroup,
  PageHeader,
  SectionHeader,
  SegmentedControl,
  Sheet,
} from './GlassUI';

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

export type CampaignsSubTab =
  | 'overview'
  | 'builder'
  | 'funnels'
  | 'drips'
  | 'automations'
  | 'templates'
  | 'inbox'
  | 'logs'
  | 'settings';

const TRIGGER_STAGES = [
  { value: 'ai_call_center', label: 'AI Call Center' },
  { value: 'new_lead', label: 'New Lead' },
  { value: 'follow_up', label: 'Follow-Up' },
  { value: 'quoted', label: 'Quoted' },
  { value: 'app_submitted', label: 'App Submitted' },
  { value: 'pending_uw', label: 'Pending UW' },
  { value: 'issued', label: 'Issued / In Force' },
];

const DEFAULT_STEPS: CampaignStep[] = [
  { day: 0, channel: 'call', action: 'AI Outbound Call (Initial Contact)' },
  { day: 0, channel: 'sms', action: 'Missed-Call Text-Back if unanswered' },
  { day: 2, channel: 'call', action: 'AI Follow-Up Call' },
  { day: 4, channel: 'email', action: 'Coverage Options & Carrier Summary Email' },
  { day: 7, channel: 'sms', action: 'Friendly Breakup Text' },
];

function formatStage(stage?: string, customStages?: PipelineColumn[]): string {
  if (!stage || stage === 'any') return 'Any Stage';
  const custom = customStages?.find((t) => t.id === stage);
  if (custom) return custom.label;
  const match = PIPELINE_STAGES.find((t) => t.id === stage) || TRIGGER_STAGES.find((t) => t.value === stage);
  if (match) return match.label;
  return stage.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function getInitials(name: string): string {
  const parts = (name || 'L').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'L';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '—';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '—';
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function runStatusPill(status: string): string {
  if (status === 'completed' || status === 'test_run') return 'pill-ok';
  if (status === 'waiting') return 'pill-depends';
  if (status === 'failed' || status === 'loop_blocked') return 'pill-decline';
  return 'pill-neutral';
}

function sentimentPillClass(sentiment?: string): string {
  const s = (sentiment || '').toLowerCase();
  if (s === 'positive' || s === 'interested' || s === 'booked') return 'pill-ok';
  if (s === 'negative' || s === 'dnc' || s === 'opted_out') return 'pill-decline';
  if (s === 'neutral' || s === 'mixed' || s === 'callback') return 'pill-depends';
  return 'pill-neutral';
}

export function CampaignsView({
  activeUser,
  clients = [],
  pipelineStages,
  initialSubTab = 'overview',
  onToast,
}: {
  activeUser: TeamMember;
  clients?: CrmClient[];
  pipelineStages?: PipelineColumn[];
  initialSubTab?: CampaignsSubTab;
  onToast?: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const activeStages = useMemo(
    () => (pipelineStages && pipelineStages.length > 0 ? pipelineStages : getDefaultPipelineColumns()),
    [pipelineStages]
  );
  const [sub, setSub] = useState<CampaignsSubTab>(initialSubTab);
  useScrollResetOnChange(sub);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Unified data state
  const [overview, setOverview] = useState<CampaignsOverviewPayload | null>(null);
  const [drips, setDrips] = useState<DripCampaign[]>([]);
  const [automations, setAutomations] = useState<CampaignAutomation[]>([]);
  const [templates, setTemplates] = useState<CampaignTemplate[]>([]);
  const [runs, setRuns] = useState<AutomationRunLog[]>([]);
  const [threads, setThreads] = useState<InboxThread[]>([]);

  // Permissions (server-authoritative, sensible fallback offline)
  const canShareAgency =
    overview?.permissions?.canShareAgency ??
    Boolean(activeUser.isAdmin || activeUser.isLeader || activeUser.role === 'owner' || activeUser.role === 'leader');

  // Funnels links state
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showWebhookSpec, setShowWebhookSpec] = useState(false);
  const [customSlugs, setCustomSlugs] = useState<Partial<Record<'book' | 'quote', string>>>({});

  // Drip filters & sheet state
  const [dripSearch, setDripSearch] = useState('');
  const [dripFilter, setDripFilter] = useState<'all' | 'active' | 'paused' | 'agency'>('all');
  const [dripBuilderOpen, setDripBuilderOpen] = useState(false);
  const [editingDripId, setEditingDripId] = useState<string | null>(null);
  const [draftDripName, setDraftDripName] = useState('');
  const [draftDripDesc, setDraftDripDesc] = useState('');
  const [draftDripTrigger, setDraftDripTrigger] = useState('ai_call_center');
  const [draftDripActive, setDraftDripActive] = useState(true);
  const [draftDripVisibility, setDraftDripVisibility] = useState<CampaignVisibility>('private');
  const [draftDripSteps, setDraftDripSteps] = useState<CampaignStep[]>(DEFAULT_STEPS);
  const [draftDripIncludeTags, setDraftDripIncludeTags] = useState('');
  const [draftDripExcludeTags, setDraftDripExcludeTags] = useState('');
  const [draftDripSchedEnabled, setDraftDripSchedEnabled] = useState(false);
  const [draftDripStartHour, setDraftDripStartHour] = useState(9);
  const [draftDripEndHour, setDraftDripEndHour] = useState(19);
  const [draftDripAbEnabled, setDraftDripAbEnabled] = useState(false);
  const [draftDripAbSplit, setDraftDripAbSplit] = useState(50);
  const [draftDripAbMsgA, setDraftDripAbMsgA] = useState('');
  const [draftDripAbMsgB, setDraftDripAbMsgB] = useState('');
  const [draftDripClonedFrom, setDraftDripClonedFrom] = useState<string | undefined>(undefined);
  const [savingDrip, setSavingDrip] = useState(false);

  // Automation builder view state
  const [autoSearch, setAutoSearch] = useState('');
  const [autoFilter, setAutoFilter] = useState<'all' | 'active' | 'paused' | 'agency'>('all');
  const [editingAutomation, setEditingAutomation] = useState<Partial<CampaignAutomation> | null | undefined>(undefined);

  // Visual Drag-and-Drop Builder state
  const [builderCampaign, setBuilderCampaign] = useState<{
    id?: string;
    name: string;
    triggerStage: string;
    active?: boolean;
    steps: Array<{ day?: number; channel?: string; action?: string; subject?: string; copy?: string }>;
  } | null>(null);

  // Templates state
  const [tplFilter, setTplFilter] = useState<'all' | 'automation' | 'drip' | 'funnel'>('all');
  const [tplSearch, setTplSearch] = useState('');

  // Run Logs state
  const [logStatusFilter, setLogStatusFilter] = useState<string>('all');
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);

  // Inbox state
  const [inboxSearch, setInboxSearch] = useState('');
  const [inboxFilter, setInboxFilter] = useState<'all' | 'call' | 'sms'>('all');
  const [selectedThreadKey, setSelectedThreadKey] = useState<string | null>(null);
  const [mobileThreadOpen, setMobileThreadOpen] = useState(false);

  const origin = APP_URL;
  const bookUrl = customSlugs.book
    ? `${origin}/${encodeURIComponent(customSlugs.book)}`
    : `${origin}/book/${encodeURIComponent(activeUser.id)}`;
  const quoteUrl = customSlugs.quote
    ? `${origin}/${encodeURIComponent(customSlugs.quote)}`
    : `${origin}/quote/${encodeURIComponent(activeUser.id)}`;
  const webhookUrl = `${origin}/api/intake/webhook/${encodeURIComponent(activeUser.id)}`;

  const loadAll = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const [ov, dr, au, tp, lg, ib, pl] = await Promise.all([
        campaignsApi.getOverview().catch(() => null),
        campaignsApi.getDrips().catch(() => null),
        campaignsApi.getAutomations().catch(() => null),
        campaignsApi.getTemplates().catch(() => null),
        campaignsApi.getRuns({ limit: 80 }).catch(() => null),
        fetch('/api/inbox/threads', { credentials: 'include' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch('/api/public-links', { credentials: 'include' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);
      if (ov) setOverview(ov);
      if (dr?.drips) setDrips(dr.drips);
      if (au?.automations) setAutomations(au.automations);
      if (tp?.templates) setTemplates(tp.templates);
      if (lg?.runs) setRuns(lg.runs);
      if (Array.isArray(pl)) {
        const nextSlugs: Partial<Record<'book' | 'quote', string>> = {};
        for (const row of pl as Array<{ kind?: string; slug?: string }>) {
          if ((row?.kind === 'book' || row?.kind === 'quote') && typeof row?.slug === 'string' && row.slug) {
            nextSlugs[row.kind] = row.slug;
          }
        }
        setCustomSlugs(nextSlugs);
      }
      if (Array.isArray(ib?.threads)) {
        setThreads(ib.threads);
        setSelectedThreadKey((prev) =>
          prev && ib.threads.some((t: InboxThread) => t.key === prev) ? prev : ib.threads[0]?.key ?? null
        );
      }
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
    void navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((p) => (p === key ? null : p)), 1600);
    onToast?.(`${label} copied`, val, 'success');
  };

  // --- Drip handlers ---
  const openNewDrip = (tpl?: CampaignTemplate) => {
    setEditingDripId(null);
    setDraftDripName(tpl?.name || '7-Day Final Expense Follow-Up');
    setDraftDripDesc(tpl?.description || '');
    setDraftDripTrigger(tpl?.triggerStage || 'ai_call_center');
    setDraftDripActive(true);
    setDraftDripVisibility('private');
    setDraftDripSteps(tpl?.steps?.map((s) => ({ ...s })) || DEFAULT_STEPS.map((s) => ({ ...s })));
    setDraftDripIncludeTags((tpl?.tags || []).slice(0, 2).join(', '));
    setDraftDripExcludeTags('dnc');
    setDraftDripSchedEnabled(false);
    setDraftDripAbEnabled(Boolean(tpl?.abTest?.enabled));
    setDraftDripAbSplit(tpl?.abTest?.splitPct ?? 50);
    setDraftDripAbMsgA(tpl?.abTest?.variantA?.message || '');
    setDraftDripAbMsgB(tpl?.abTest?.variantB?.message || '');
    setDraftDripClonedFrom(tpl?.id);
    setDripBuilderOpen(true);
  };

  const openEditDrip = (d: DripCampaign) => {
    setEditingDripId(d.id);
    setDraftDripName(d.name);
    setDraftDripDesc(d.description || '');
    setDraftDripTrigger(d.trigger_stage || 'ai_call_center');
    setDraftDripActive(d.active !== false);
    setDraftDripVisibility(d.visibility === 'agency' ? 'agency' : 'private');
    setDraftDripSteps(Array.isArray(d.steps) && d.steps.length > 0 ? d.steps.map((s) => ({ ...s })) : DEFAULT_STEPS.map((s) => ({ ...s })));
    setDraftDripIncludeTags((d.audience?.includeTags || []).join(', '));
    setDraftDripExcludeTags((d.audience?.excludeTags || []).join(', '));
    setDraftDripSchedEnabled(Boolean(d.schedule?.enabled));
    setDraftDripStartHour(d.schedule?.startHour ?? 9);
    setDraftDripEndHour(d.schedule?.endHour ?? 19);
    setDraftDripAbEnabled(Boolean(d.ab_test?.enabled));
    setDraftDripAbSplit(d.ab_test?.splitPct ?? 50);
    setDraftDripAbMsgA(d.ab_test?.variantA?.message || '');
    setDraftDripAbMsgB(d.ab_test?.variantB?.message || '');
    setDraftDripClonedFrom(undefined);
    setDripBuilderOpen(true);
  };

  const saveDrip = async () => {
    if (!draftDripName.trim()) return;
    setSavingDrip(true);
    try {
      const cleanSteps = draftDripSteps
        .map((s) => ({
          day: Math.max(0, Math.min(365, Math.round(Number(s.day) || 0))),
          channel: s.channel || 'sms',
          action: (s.action || '').trim() || 'Follow-Up Touchpoint',
        }))
        .sort((a, b) => a.day - b.day);

      await campaignsApi.saveDrip({
        id: editingDripId || undefined,
        name: draftDripName.trim(),
        description: draftDripDesc.trim(),
        triggerStage: draftDripTrigger,
        active: draftDripActive,
        visibility: canShareAgency ? draftDripVisibility : 'private',
        steps: cleanSteps,
        audience: {
          includeTags: draftDripIncludeTags.split(',').map((t) => t.trim()).filter(Boolean),
          excludeTags: draftDripExcludeTags.split(',').map((t) => t.trim()).filter(Boolean),
          stages: [],
          states: [],
          goals: [],
        },
        schedule: {
          enabled: draftDripSchedEnabled,
          startHour: draftDripStartHour,
          endHour: draftDripEndHour,
          timezone: 'America/New_York',
          days: [1, 2, 3, 4, 5],
        },
        abTest: {
          enabled: draftDripAbEnabled,
          splitPct: draftDripAbSplit,
          variantA: { label: 'Variant A', message: draftDripAbMsgA },
          variantB: { label: 'Variant B', message: draftDripAbMsgB },
        },
        clonedFromId: draftDripClonedFrom,
      });
      onToast?.(editingDripId ? 'Drip campaign updated' : 'Drip campaign created', draftDripName.trim(), 'success');
      setDripBuilderOpen(false);
      setSub('drips');
      await loadAll(false);
    } catch (err) {
      onToast?.('Could not save campaign', (err as Error)?.message || 'Try again.', 'danger');
    } finally {
      setSavingDrip(false);
    }
  };

  const toggleDrip = async (d: DripCampaign) => {
    try {
      await campaignsApi.saveDrip({
        id: d.id,
        name: d.name,
        description: d.description,
        triggerStage: d.trigger_stage,
        active: !d.active,
        visibility: d.visibility,
        steps: d.steps,
        audience: d.audience,
        schedule: d.schedule,
        abTest: d.ab_test,
      });
      setDrips((prev) => prev.map((x) => (x.id === d.id ? { ...x, active: !x.active } : x)));
      onToast?.(!d.active ? 'Campaign activated' : 'Campaign paused', d.name, 'success');
    } catch (err) {
      onToast?.('Action blocked', (err as Error)?.message || 'Not authorized.', 'danger');
    }
  };

  const cloneDrip = async (d: DripCampaign) => {
    try {
      await campaignsApi.cloneDrip(d.id);
      onToast?.('Cloned to your workspace', `${d.name} (Copy)`, 'success');
      await loadAll(false);
    } catch (err) {
      onToast?.('Clone failed', (err as Error)?.message || 'Try again.', 'danger');
    }
  };

  const deleteDrip = async (id: string) => {
    try {
      await campaignsApi.deleteDrip(id);
      setDrips((prev) => prev.filter((x) => x.id !== id));
      onToast?.('Drip campaign removed', undefined, 'info');
    } catch (err) {
      onToast?.('Delete failed', (err as Error)?.message || 'Not authorized.', 'danger');
    }
  };

  // --- Automation handlers ---
  const saveAutomation = async (payload: Record<string, unknown>) => {
    try {
      await campaignsApi.saveAutomation(payload);
      onToast?.(
        payload.id ? 'Automation updated' : 'Automation published',
        String(payload.name || ''),
        'success'
      );
      setEditingAutomation(undefined);
      setSub('automations');
      await loadAll(false);
    } catch (err) {
      onToast?.('Save failed', (err as Error)?.message || 'Check your inputs.', 'danger');
    }
  };

  const toggleAutomation = async (a: CampaignAutomation) => {
    try {
      await campaignsApi.toggleAutomation(a.id, !a.active);
      setAutomations((prev) => prev.map((x) => (x.id === a.id ? { ...x, active: !x.active } : x)));
      onToast?.(!a.active ? 'Automation enabled' : 'Automation paused', a.name, 'success');
    } catch (err) {
      onToast?.('Permission denied', (err as Error)?.message || 'Not authorized.', 'danger');
    }
  };

  const cloneAutomation = async (a: CampaignAutomation) => {
    try {
      await campaignsApi.cloneAutomation(a.id);
      onToast?.('Automation cloned', `${a.name} (Copy)`, 'success');
      await loadAll(false);
    } catch (err) {
      onToast?.('Clone failed', (err as Error)?.message || 'Try again.', 'danger');
    }
  };

  const deleteAutomation = async (id: string) => {
    try {
      await campaignsApi.deleteAutomation(id);
      setAutomations((prev) => prev.filter((x) => x.id !== id));
      onToast?.('Automation removed', undefined, 'info');
    } catch (err) {
      onToast?.('Delete failed', (err as Error)?.message || 'Not authorized.', 'danger');
    }
  };

  const applyTemplate = (tpl: CampaignTemplate) => {
    if (tpl.kind === 'automation') {
      setEditingAutomation({
        name: tpl.name,
        description: tpl.description,
        active: true,
        visibility: 'private',
        trigger_config: tpl.trigger || { type: 'kanban_transition', fromStage: 'any', toStage: 'quoted' },
        conditions_config: tpl.conditions || { match: 'all', rules: [] },
        actions_config: (tpl.actions || []).map((a) => ({ ...a, config: { ...a.config } })),
      });
    } else if (tpl.kind === 'drip') {
      openNewDrip(tpl);
    } else {
      setSub('funnels');
      onToast?.('Funnel ready to share', `Copy your ${tpl.name} link below.`, 'info');
    }
  };

  // Filtered views
  const filteredDrips = useMemo(() => {
    const q = dripSearch.trim().toLowerCase();
    return drips.filter((d) => {
      if (dripFilter === 'active' && !d.active) return false;
      if (dripFilter === 'paused' && d.active) return false;
      if (dripFilter === 'agency' && d.visibility !== 'agency') return false;
      if (!q) return true;
      return d.name.toLowerCase().includes(q) || (d.description || '').toLowerCase().includes(q) || formatStage(d.trigger_stage).toLowerCase().includes(q);
    });
  }, [drips, dripFilter, dripSearch]);

  const filteredAutomations = useMemo(() => {
    const q = autoSearch.trim().toLowerCase();
    return automations.filter((a) => {
      if (autoFilter === 'active' && !a.active) return false;
      if (autoFilter === 'paused' && a.active) return false;
      if (autoFilter === 'agency' && a.visibility !== 'agency') return false;
      if (!q) return true;
      return a.name.toLowerCase().includes(q) || (a.description || '').toLowerCase().includes(q) || a.trigger_config.type.toLowerCase().includes(q);
    });
  }, [automations, autoFilter, autoSearch]);

  const filteredTemplates = useMemo(() => {
    const q = tplSearch.trim().toLowerCase();
    return templates.filter((t) => {
      if (tplFilter !== 'all' && t.kind !== tplFilter) return false;
      if (!q) return true;
      return t.name.toLowerCase().includes(q) || t.category.toLowerCase().includes(q) || t.description.toLowerCase().includes(q);
    });
  }, [templates, tplFilter, tplSearch]);

  const filteredRuns = useMemo(
    () => runs.filter((r) => logStatusFilter === 'all' || r.status === logStatusFilter),
    [runs, logStatusFilter]
  );

  const filteredThreads = useMemo(() => {
    const q = inboxSearch.trim().toLowerCase();
    return threads.filter((t) => {
      if (inboxFilter !== 'all' && !t.events.some((e) => e.kind === inboxFilter)) return false;
      if (!q) return true;
      return t.name.toLowerCase().includes(q) || t.phone.toLowerCase().includes(q) || t.events.some((e) => e.body.toLowerCase().includes(q));
    });
  }, [threads, inboxFilter, inboxSearch]);

  const activeThread = useMemo(
    () => filteredThreads.find((t) => t.key === selectedThreadKey) ?? filteredThreads[0] ?? null,
    [filteredThreads, selectedThreadKey]
  );

  // When visual Automation Builder is open, render it full-width cleanly
  if (editingAutomation !== undefined) {
    return (
      <div className="pb-20">
        <AutomationBuilder
          initial={editingAutomation}
          drips={drips}
          clients={clients}
          pipelineStages={activeStages}
          canShareAgency={canShareAgency}
          onSave={saveAutomation}
          onCancel={() => setEditingAutomation(undefined)}
          onToast={onToast}
        />
      </div>
    );
  }

  const sum = overview?.summary;
  const activeCount = (sum?.activeCount) ?? (drips.filter((d) => d.active).length + automations.filter((a) => a.active).length);

  const funnelItems = [
    { key: 'book', title: 'Public Booking Link', badge: customSlugs.book ? 'Custom link' : 'Live page', badgeTone: 'pill-ok', desc: 'Clients schedule directly into your calendar, AI Call Center queue, and trigger Appointment Booked automations.', url: bookUrl, openable: true, Icon: CalendarCheck },
    { key: 'quote', title: '60-Second Quote Funnel', badge: customSlugs.quote ? 'Custom link' : 'Live page', badgeTone: 'pill-ok', desc: 'Mobile-first quote capture page built for social bios, referrals, and paid campaigns.', url: quoteUrl, openable: true, Icon: Sparkles },
    { key: 'webhook', title: 'Lead Source Webhook', badge: 'POST endpoint', badgeTone: 'pill-neutral', desc: 'Route Facebook Ads or web forms straight into your queue and fire New Lead automations.', url: webhookUrl, openable: false, Icon: Webhook },
  ];

  const openVisualBuilderForDrip = (c?: DripCampaign) => {
    if (c) {
      setBuilderCampaign({
        id: c.id,
        name: c.name,
        triggerStage: c.trigger_stage,
        active: c.active,
        steps: (Array.isArray(c.steps) ? c.steps : []).map((s) => ({
          day: s.day,
          channel: s.channel,
          action: s.action,
          subject: s.subject,
          copy: s.message || s.action,
        })),
      });
    } else {
      setBuilderCampaign(null);
    }
    setSub('builder');
  };

  const saveVisualBuilderGraph = async (graph: BuilderGraph) => {
    const steps = graphToDripSteps(graph).map((s) => ({
      day: s.day,
      channel: s.channel,
      action: s.action,
      subject: s.subject,
      message: s.copy,
    }));
    const res = await campaignsApi.saveDrip({
      id: graph.id,
      name: graph.campaignName.trim() || 'Untitled Campaign',
      triggerStage: graph.triggerStage,
      active: graph.active,
      steps,
    });
    if (res?.drip) {
      setDrips((prev) => [res.drip, ...prev.filter((d) => d.id !== res.drip.id)]);
      setBuilderCampaign({
        id: res.drip.id,
        name: res.drip.name,
        triggerStage: res.drip.trigger_stage,
        active: res.drip.active,
        steps: res.drip.steps.map((s) => ({
          day: s.day,
          channel: s.channel,
          action: s.action,
          subject: s.subject,
          copy: s.message || s.action,
        })),
      });
    }
  };

  const subTabs: Array<{ value: CampaignsSubTab; label: string; badge?: number }> = [
    { value: 'overview', label: 'Overview' },
    { value: 'builder', label: 'Visual Builder' },
    { value: 'automations', label: 'Automations', badge: automations.length },
    { value: 'drips', label: 'Drip Campaigns', badge: drips.length },
    { value: 'funnels', label: 'Funnels', badge: 3 },
    { value: 'templates', label: 'Templates', badge: templates.length },
    { value: 'inbox', label: 'Inbox', badge: threads.length },
    { value: 'logs', label: 'Run Logs', badge: runs.length },
    { value: 'settings', label: 'Settings' },
  ];

  return (
    <div className="flex flex-col gap-6 pb-20 animate-in">
      <PageHeader
        eyebrow="Growth, Funnels & Custom Automation"
        title="Campaigns"
        subtitle="Unified enterprise hub for capture funnels, multi-day drip sequences, Kanban stage automations, A/B testing, and analytics."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadAll(true)}
              disabled={refreshing}
              className="glass-btn inline-flex items-center justify-center gap-1.5 rounded-full h-11 w-11 sm:h-9 sm:w-auto sm:px-3.5 text-[13px] font-medium cursor-pointer disabled:opacity-50"
              aria-label="Refresh campaigns"
            >
              <RefreshCw className={`h-4 w-4 sm:h-3.5 sm:w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            {sub !== 'builder' && (
              <button
                type="button"
                onClick={() => openVisualBuilderForDrip()}
                className="glass-btn inline-flex items-center justify-center gap-1.5 rounded-full h-11 sm:h-9 px-3.5 text-[13px] font-medium cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Visual builder</span>
                <span className="sm:hidden">Builder</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => openNewDrip()}
              className="glass-btn inline-flex items-center justify-center gap-1.5 rounded-full h-11 sm:h-9 px-3.5 text-[13px] font-medium cursor-pointer"
            >
              <Layers className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New drip</span>
              <span className="sm:hidden">Drip</span>
            </button>
            <button
              type="button"
              onClick={() => setSub(sub === 'settings' ? 'overview' : 'settings')}
              aria-pressed={sub === 'settings'}
              aria-label="Campaign settings"
              className={`inline-flex items-center justify-center gap-1.5 rounded-full h-11 w-11 sm:h-9 sm:w-auto sm:px-3.5 text-[13px] font-medium cursor-pointer transition-colors ${
                sub === 'settings'
                  ? 'bg-[var(--bg-fill-hover)] text-[var(--text-primary)] border border-[var(--text-primary)]/25 shadow-sm'
                  : 'glass-btn'
              }`}
            >
              <Settings className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="hidden sm:inline">Settings</span>
            </button>
            <button
              type="button"
              onClick={() => setEditingAutomation(null)}
              className="primary-glass-btn inline-flex items-center justify-center gap-1.5 rounded-full h-11 sm:h-9 px-4 text-[13px] font-semibold cursor-pointer"
            >
              <Zap className="h-3.5 w-3.5" />
              <span>New automation</span>
            </button>
          </>
        }
      />

      <CampaignDeliveryPanel campaigns={drips} clients={clients} />
      {/* Scrollable Pill Sub-Nav (clean on mobile 390px + desktop) */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Campaigns sections">
        {subTabs.map((t) => {
          const active = sub === t.value;
          return (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSub(t.value)}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 min-h-[44px] sm:min-h-0 sm:px-3.5 py-2 text-[13px] font-medium whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                active
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                  : 'glass-btn text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>{t.label}</span>
              {t.badge !== undefined && t.badge > 0 && (
                <span className={`rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${active ? 'bg-[var(--accent-fg)]/15 text-[var(--accent-fg)]' : 'bg-[var(--bg-fill)] text-[var(--text-muted)]'}`}>
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* =================================================================
          1. OVERVIEW & ANALYTICS
          ================================================================= */}
      {sub === 'overview' && (
        <div className="flex flex-col gap-6">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              { label: 'Active flows', value: activeCount, sub: `${automations.length} auto · ${drips.length} drip`, Icon: Zap, tone: 'text-[var(--accent)]' },
              { label: 'Conversion', value: `${sum?.conversionRatePct ?? 0}%`, sub: 'Issued / volume', Icon: BarChart3, tone: 'text-emerald-500' },
              { label: 'Replies', value: sum?.totalReplies ?? 0, sub: 'SMS & call responses', Icon: MessageSquare, tone: 'text-blue-500' },
              { label: 'Appointments', value: sum?.totalAppointments ?? 0, sub: 'Bookings confirmed', Icon: CalendarCheck, tone: 'text-purple-500' },
              { label: 'Policies issued', value: sum?.totalIssued ?? 0, sub: `${sum?.loopBlocked ?? 0} loops blocked`, Icon: Shield, tone: 'text-amber-500' },
            ].map((k, idx) => (
              <GlassCard
                key={k.label}
                className={`p-4 sm:p-5 flex flex-col justify-between gap-2 ${idx === 4 ? 'col-span-2 lg:col-span-1' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--text-muted)]">{k.label}</span>
                  <k.Icon className={`w-4 h-4 ${k.tone}`} />
                </div>
                <p className="text-[24px] sm:text-[26px] font-semibold tracking-tight tabular-nums text-[var(--text-primary)]">
                  {k.value}
                </p>
                <p className="text-[12px] text-[var(--text-secondary)] truncate">{k.sub}</p>
              </GlassCard>
            ))}
          </div>

          {/* Quick-Start Kanban Automation Callout */}
          <GlassCard className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 border border-[var(--accent)]/25">
            <div className="space-y-1.5 min-w-0">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--accent)]">
                <Zap className="w-3 h-3" /> Kanban Automation Engine
              </div>
              <h2 className="text-[18px] font-semibold tracking-tight text-[var(--text-primary)]">
                Automate every customer stage transition
              </h2>
              <p className="text-[13.5px] text-[var(--text-secondary)] max-w-2xl">
                When a customer moves between Kanban columns (e.g. <strong className="text-[var(--text-primary)]">New Lead → Quoted</strong>), trigger SMS, email, AI voice calls, tags, tasks, delays, or drip enrollments — with built-in loop protection and dry-run testing.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSub('templates')}
                className="glass-btn rounded-full h-10 px-4 text-[13px] font-medium cursor-pointer"
              >
                Browse templates
              </button>
              <button
                type="button"
                onClick={() => setEditingAutomation(null)}
                className="primary-glass-btn rounded-full h-10 px-5 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Build automation
              </button>
            </div>
          </GlassCard>

          {/* Per-Campaign Performance Table */}
          <section className="space-y-3">
            <SectionHeader
              title="Campaign performance"
              subtitle={`Agency scope: ${overview?.permissions?.agencyKey || activeUser.agencyName || 'Independent'} · ${canShareAgency ? 'Leader sharing enabled' : 'Private agent access'}`}
              action={
                <span className="pill-neutral rounded-full px-2.5 py-0.5 text-[11.5px] font-medium inline-flex items-center gap-1">
                  {canShareAgency ? <Globe className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                  {canShareAgency ? 'Agency Leader' : 'Agent'}
                </span>
              }
            />

            {(overview?.perCampaign || []).length === 0 ? (
              <GlassCard className="p-6">
                <EmptyState
                  icon={<BarChart3 className="w-8 h-8" />}
                  title={loading ? 'Loading campaign analytics…' : 'No campaigns yet'}
                  description="Launch a drip sequence or Kanban automation from the Templates Library to begin tracking conversion, replies, appointments, and issued policies."
                  action={
                    <button
                      type="button"
                      onClick={() => setSub('templates')}
                      className="primary-glass-btn rounded-full h-9 px-4 text-[13px] font-semibold cursor-pointer"
                    >
                      Explore Templates
                    </button>
                  }
                />
              </GlassCard>
            ) : (
              <GlassCard className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[640px]">
                    <thead>
                      <tr className="border-b border-[var(--divider)] text-[12px] font-medium text-[var(--text-muted)]">
                        <th className="py-3 px-4">Campaign</th>
                        <th className="py-3 px-3">Type</th>
                        <th className="py-3 px-3 text-right">Volume</th>
                        <th className="py-3 px-3 text-right">Replies</th>
                        <th className="py-3 px-3 text-right">Appts</th>
                        <th className="py-3 px-3 text-right">Issued</th>
                        <th className="py-3 px-4 text-right">Conversion</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--divider)] text-[13px]">
                      {(overview?.perCampaign || []).map((row) => (
                        <tr key={row.id} className="hover:bg-[var(--bg-fill)]/50 transition-colors">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`w-2 h-2 rounded-full shrink-0 ${row.active ? 'bg-emerald-500' : 'bg-[var(--text-muted)]'}`} />
                              <span className="font-semibold text-[var(--text-primary)] truncate">{row.name}</span>
                              {row.abEnabled && (
                                <span className="rounded-full bg-purple-500/15 text-purple-500 px-2 py-0.5 text-[10.5px] font-semibold">
                                  A/B
                                </span>
                              )}
                              {row.visibility === 'agency' && (
                                <span className="rounded-full bg-[var(--accent-soft)] text-[var(--accent)] px-2 py-0.5 text-[10.5px] font-medium">
                                  Agency
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 capitalize text-[var(--text-secondary)]">{row.kind}</td>
                          <td className="py-3 px-3 text-right tabular-nums text-[var(--text-primary)]">{row.volume}</td>
                          <td className="py-3 px-3 text-right tabular-nums text-[var(--text-secondary)]">{row.replies}</td>
                          <td className="py-3 px-3 text-right tabular-nums text-[var(--text-secondary)]">{row.appointments}</td>
                          <td className="py-3 px-3 text-right tabular-nums font-medium text-emerald-500">{row.issued}</td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-end gap-2">
                              <div className="w-16 h-1.5 rounded-full bg-[var(--bg-fill)] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[var(--accent)]"
                                  style={{ width: `${Math.min(100, row.conversionRatePct)}%` }}
                                />
                              </div>
                              <span className="tabular-nums font-medium text-[var(--text-primary)] w-11 text-right">
                                {row.conversionRatePct}%
                              </span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </GlassCard>
            )}
          </section>
        </div>
      )}

      {/* =================================================================
          2. CUSTOM AUTOMATIONS
          ================================================================= */}
      {sub === 'automations' && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
              <input
                type="search"
                value={autoSearch}
                onChange={(e) => setAutoSearch(e.target.value)}
                placeholder="Search automations or triggers…"
                className="glass-input !pl-10 !h-10 !rounded-full !text-[13.5px]"
              />
            </div>
            <SegmentedControl<'all' | 'active' | 'paused' | 'agency'>
              size="sm"
              value={autoFilter}
              onChange={setAutoFilter}
              options={[
                { value: 'all', label: 'All', badge: automations.length },
                { value: 'active', label: 'Active' },
                { value: 'paused', label: 'Paused' },
                { value: 'agency', label: 'Agency' },
              ]}
            />
          </div>

          {filteredAutomations.length === 0 ? (
            <GlassCard className="p-6">
              <EmptyState
                icon={<Zap className="w-8 h-8" />}
                title="No custom automations yet"
                description="Trigger SMS, email, AI voice calls, tags, tasks, waits, or drip enrollments whenever a customer moves between Kanban stages."
                action={
                  <div className="flex flex-wrap gap-2 justify-center">
                    <button
                      type="button"
                      onClick={() => setEditingAutomation(null)}
                      className="primary-glass-btn rounded-full h-9 px-4 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" /> Create automation
                    </button>
                    <button
                      type="button"
                      onClick={() => { setTplFilter('automation'); setSub('templates'); }}
                      className="glass-btn rounded-full h-9 px-4 text-[13px] font-medium cursor-pointer"
                    >
                      Start from template
                    </button>
                  </div>
                }
              />
            </GlassCard>
          ) : (
            <div className="grid grid-cols-1 gap-3.5">
              {filteredAutomations.map((a) => {
                const tr = a.trigger_config || { type: 'kanban_transition' };
                const acts = Array.isArray(a.actions_config) ? a.actions_config : [];
                const canEdit = a.canEdit !== false;
                return (
                  <GlassCard key={a.id} className="p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[16px] font-semibold text-[var(--text-primary)] truncate">{a.name}</h3>
                          <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${a.active ? 'pill-ok' : 'pill-neutral'}`}>
                            {a.active ? 'Active' : 'Paused'}
                          </span>
                          {a.visibility === 'agency' && (
                            <span className="rounded-full bg-[var(--accent-soft)] text-[var(--accent)] px-2.5 py-0.5 text-[11.5px] font-medium inline-flex items-center gap-1">
                              <Globe className="w-3 h-3" /> Agency
                            </span>
                          )}
                          {a.ab_test?.enabled && (
                            <span className="rounded-full bg-purple-500/15 text-purple-500 px-2 py-0.5 text-[11px] font-semibold inline-flex items-center gap-1">
                              <FlaskConical className="w-3 h-3" /> A/B
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-[var(--text-secondary)]">
                          {tr.type === 'kanban_transition' ? (
                            <>
                              <span className="rounded-full bg-[var(--bg-fill)] px-2 py-0.5 font-medium">{formatStage(tr.fromStage)}</span>
                              <ArrowRight className="w-3 h-3 text-[var(--text-muted)]" />
                              <span className="rounded-full bg-[var(--accent-soft)] text-[var(--accent)] px-2 py-0.5 font-semibold">{formatStage(tr.toStage)}</span>
                            </>
                          ) : (
                            <span className="rounded-full bg-[var(--bg-fill)] px-2.5 py-0.5 font-medium capitalize">
                              {tr.type.replace(/_/g, ' ')}
                            </span>
                          )}
                          <span className="text-[var(--text-muted)]">· {acts.length} action{acts.length === 1 ? '' : 's'}</span>
                          <span className="text-[var(--text-muted)]">· {a.metrics?.runs || 0} runs</span>
                          {(a.metrics?.failed || 0) > 0 && (
                            <span className="pill-decline rounded-full px-2 py-0.5 text-[11px] inline-flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" /> {a.metrics.failed} failed
                            </span>
                          )}
                          {(a.metrics?.loopBlocked || 0) > 0 && (
                            <span className="pill-depends rounded-full px-2 py-0.5 text-[11px] inline-flex items-center gap-1">
                              <Shield className="w-3 h-3" /> {a.metrics.loopBlocked} loop blocked
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {canEdit && (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={a.active}
                            onClick={() => void toggleAutomation(a)}
                            className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors cursor-pointer ${
                              a.active ? 'bg-[var(--accent)] border-transparent' : 'bg-[var(--bg-fill-hover)] border-[var(--divider)]'
                            }`}
                          >
                            <span className={`inline-block h-5 w-5 rounded-full bg-[var(--bg-elevated)] shadow transition-transform ${a.active ? 'translate-x-6' : 'translate-x-1'}`} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditingAutomation(a)}
                          className="glass-btn rounded-full h-8 px-3 text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {canEdit ? <Pencil className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          <span>{canEdit ? 'Edit' : 'View'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void cloneAutomation(a)}
                          className="glass-btn rounded-full w-8 h-8 flex items-center justify-center cursor-pointer"
                          title="Clone automation"
                          aria-label={`Clone ${a.name}`}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => void deleteAutomation(a.id)}
                            className="rounded-full w-8 h-8 bg-[var(--bg-fill)] text-[var(--text-secondary)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] flex items-center justify-center cursor-pointer"
                            aria-label={`Delete ${a.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {acts.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[var(--divider)]">
                        {acts.map((st, idx) => (
                          <span
                            key={st.id || idx}
                            className="rounded-full bg-[var(--bg-fill)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] capitalize"
                          >
                            {idx + 1}. {st.type.replace(/_/g, ' ')}
                          </span>
                        ))}
                      </div>
                    )}
                  </GlassCard>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =================================================================
          1b. VISUAL DRAG-AND-DROP BUILDER + ANIMATED FLOW VISUALIZER
          ================================================================= */}
      {sub === 'builder' && (
        <CampaignDragBuilder
          draftKey={builderCampaign?.id || `new_${activeUser.id || 'default'}`}
          initialCampaign={builderCampaign || undefined}
          agencyName={activeUser.agencyName}
          isCloud={Boolean(activeUser.id && !String(activeUser.id).startsWith('demo_'))}
          onSaveGraph={saveVisualBuilderGraph}
          onToast={(msg, tone) =>
            onToast?.(msg, undefined, tone === 'danger' ? 'danger' : tone === 'success' ? 'success' : 'info')
          }
        />
      )}

      {/* =================================================================
          3. DRIP CAMPAIGNS
          ================================================================= */}
      {sub === 'drips' && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
              <input
                type="search"
                value={dripSearch}
                onChange={(e) => setDripSearch(e.target.value)}
                placeholder="Search drip campaigns…"
                className="glass-input !pl-10 !h-10 !rounded-full !text-[13.5px]"
              />
            </div>
            <SegmentedControl<'all' | 'active' | 'paused' | 'agency'>
              size="sm"
              value={dripFilter}
              onChange={setDripFilter}
              options={[
                { value: 'all', label: 'All', badge: drips.length },
                { value: 'active', label: 'Active' },
                { value: 'paused', label: 'Paused' },
                { value: 'agency', label: 'Agency' },
              ]}
            />
          </div>

          {filteredDrips.length === 0 ? (
            <GlassCard className="p-6">
              <EmptyState
                icon={<GitBranch className="w-8 h-8" />}
                title="No drip campaigns yet"
                description="Create multi-day call, SMS, and email sequences with audience tags, quiet-hour scheduling, and A/B split testing."
                action={
                  <button
                    type="button"
                    onClick={() => openNewDrip()}
                    className="primary-glass-btn rounded-full h-9 px-4 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" /> Create drip campaign
                  </button>
                }
              />
            </GlassCard>
          ) : (
            <div className="flex flex-col gap-3.5">
              {filteredDrips.map((c) => {
                const steps = Array.isArray(c.steps) ? c.steps : [];
                const canEdit = c.canEdit !== false;
                return (
                  <GlassCard key={c.id} className="p-5 space-y-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[16px] font-semibold text-[var(--text-primary)] truncate">{c.name}</h3>
                          <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${c.active ? 'pill-ok' : 'pill-neutral'}`}>
                            {c.active ? 'Active' : 'Paused'}
                          </span>
                          {c.visibility === 'agency' && (
                            <span className="rounded-full bg-[var(--accent-soft)] text-[var(--accent)] px-2.5 py-0.5 text-[11.5px] font-medium inline-flex items-center gap-1">
                              <Globe className="w-3 h-3" /> Agency
                            </span>
                          )}
                          {c.ab_test?.enabled && (
                            <span className="rounded-full bg-purple-500/15 text-purple-500 px-2 py-0.5 text-[11px] font-semibold">
                              A/B {c.ab_test.splitPct}/{100 - (c.ab_test.splitPct || 50)}
                            </span>
                          )}
                        </div>
                        <p className="text-[13px] text-[var(--text-muted)]">
                          Trigger: <span className="text-[var(--text-secondary)] font-medium">{formatStage(c.trigger_stage, activeStages)}</span>
                          {' · '}{steps.length} steps · {c.metrics?.enrolled || 0} enrolled
                          {c.schedule?.enabled ? ` · ${c.schedule.startHour}:00–${c.schedule.endHour}:00` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {canEdit && (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={c.active}
                            onClick={() => void toggleDrip(c)}
                            className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors cursor-pointer ${
                              c.active ? 'bg-[var(--accent)] border-transparent' : 'bg-[var(--bg-fill-hover)] border-[var(--divider)]'
                            }`}
                          >
                            <span className={`inline-block h-5 w-5 rounded-full bg-[var(--bg-elevated)] shadow transition-transform ${c.active ? 'translate-x-6' : 'translate-x-1'}`} />
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openVisualBuilderForDrip(c)}
                            className="glass-btn rounded-full h-8 px-3 text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                            title="Open in drag-and-drop visual builder & animated preview"
                          >
                            <Sparkles className="w-3.5 h-3.5" /> Visualize
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEditDrip(c)}
                            className="glass-btn rounded-full h-8 px-3 text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" /> Edit
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void cloneDrip(c)}
                          className="glass-btn rounded-full w-8 h-8 flex items-center justify-center cursor-pointer"
                          aria-label={`Clone ${c.name}`}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => void deleteDrip(c.id)}
                            className="rounded-full w-8 h-8 bg-[var(--bg-fill)] text-[var(--text-secondary)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] flex items-center justify-center cursor-pointer"
                            aria-label={`Delete ${c.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[var(--divider)]">
                      {steps.map((s, idx) => (
                        <span key={idx} className="rounded-full bg-[var(--bg-fill)] px-2.5 py-1 text-[11.5px] text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                          <span className="font-semibold text-[var(--text-primary)]">D{s.day}</span>
                          {s.channel === 'call' ? <Phone className="w-3 h-3" /> : s.channel === 'email' ? <Mail className="w-3 h-3" /> : <MessageSquare className="w-3 h-3" />}
                          <span className="truncate max-w-[180px]">{s.action}</span>
                        </span>
                      ))}
                    </div>
                  </GlassCard>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =================================================================
          4. FUNNELS & CAPTURE LINKS
          ================================================================= */}
      {sub === 'funnels' && (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {funnelItems.map(({ key, title, badge, badgeTone, desc, url, openable, Icon }) => {
              const isCopied = copiedKey === key;
              return (
                <GlassCard key={key} className="flex flex-col justify-between gap-5 p-5 sm:p-6">
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="w-10 h-10 rounded-[12px] bg-[var(--bg-fill)] border border-[var(--divider)] flex items-center justify-center text-[var(--text-primary)]">
                        <Icon className="h-[18px] w-[18px]" />
                      </div>
                      <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-medium ${badgeTone}`}>
                        {badge}
                      </span>
                    </div>
                    <div>
                      <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">{title}</h2>
                      <p className="mt-1 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">{desc}</p>
                    </div>
                    <div className="rounded-[12px] bg-[var(--bg-fill)] border border-[var(--divider)] px-3 py-2.5 font-mono text-[12px] text-[var(--text-secondary)] overflow-x-auto whitespace-nowrap select-all">
                      {url}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyText(key, title, url)}
                      className={`${isCopied ? 'glass-btn' : 'primary-glass-btn'} inline-flex flex-1 items-center justify-center gap-1.5 rounded-full h-9 px-4 text-[13px] font-medium cursor-pointer`}
                    >
                      {isCopied ? <><Check className="h-3.5 w-3.5 text-[var(--status-ok)]" /> Copied</> : <><Copy className="h-3.5 w-3.5" /> Copy URL</>}
                    </button>
                    {openable && (
                      <>
                        <button
                          type="button"
                          onClick={() => setSub('settings')}
                          className="glass-btn inline-flex items-center justify-center gap-1.5 rounded-full h-9 px-3 text-[13px] font-medium cursor-pointer"
                          title="Customize public link slug"
                          aria-label={`Customize ${title}`}
                        >
                          <Settings className="h-3.5 w-3.5" />
                        </button>
                        <a href={url} target="_blank" rel="noreferrer" className="glass-btn inline-flex items-center justify-center gap-1.5 rounded-full h-9 px-4 text-[13px] font-medium">
                          <ExternalLink className="h-3.5 w-3.5" /> Open
                        </a>
                      </>
                    )}
                  </div>
                </GlassCard>
              );
            })}
          </div>

          <section className="space-y-3">
            <SectionHeader
              title="How leads flow"
              subtitle="Every submission lands in your AI Call Center queue and triggers matching Campaign Automations."
              action={
                <button
                  type="button"
                  onClick={() => setShowWebhookSpec((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-full px-3 h-8 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] cursor-pointer"
                >
                  <span>Webhook fields</span>
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showWebhookSpec ? 'rotate-180' : ''}`} />
                </button>
              }
            />
            <ListGroup className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--divider)]">
              {[
                { step: '01', title: 'Capture', desc: 'Booking link, 60-second quote funnel, or POST webhook captures lead details.' },
                { step: '02', title: 'Trigger automations', desc: 'New Lead and Appointment Booked rules run instantly with loop protection.' },
                { step: '03', title: 'Track & convert', desc: 'Calls, SMS replies, drips, and issued policies roll up in Overview analytics.' },
              ].map((item) => (
                <div key={item.step} className="px-5 py-4 border-t-0">
                  <p className="text-[12px] font-medium text-[var(--text-muted)] tabular-nums">{item.step}</p>
                  <p className="mt-1.5 text-[14.5px] font-semibold text-[var(--text-primary)]">{item.title}</p>
                  <p className="mt-1 text-[13px] text-[var(--text-secondary)]">{item.desc}</p>
                </div>
              ))}
            </ListGroup>
            {showWebhookSpec && (
              <GlassCard variant="subtle" className="p-4 sm:p-5 space-y-2 animate-in">
                <pre className="overflow-x-auto rounded-[12px] bg-[var(--bg-fill)] border border-[var(--divider)] p-3 font-mono text-[12px] text-[var(--text-secondary)]">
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
          5. TEMPLATES LIBRARY
          ================================================================= */}
      {sub === 'templates' && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
              <input
                type="search"
                value={tplSearch}
                onChange={(e) => setTplSearch(e.target.value)}
                placeholder="Search templates…"
                className="glass-input !pl-10 !h-10 !rounded-full !text-[13.5px]"
              />
            </div>
            <SegmentedControl<'all' | 'automation' | 'drip' | 'funnel'>
              size="sm"
              value={tplFilter}
              onChange={setTplFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'automation', label: 'Automations' },
                { value: 'drip', label: 'Drips' },
                { value: 'funnel', label: 'Funnels' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredTemplates.map((tpl) => (
              <GlassCard key={tpl.id} className="p-5 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                      tpl.kind === 'automation' ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : tpl.kind === 'drip' ? 'bg-purple-500/15 text-purple-500' : 'pill-ok'
                    }`}>
                      {tpl.kind}
                    </span>
                    <span className="text-[11.5px] font-medium text-[var(--text-muted)]">{tpl.category}</span>
                  </div>
                  <div>
                    <h3 className="text-[15.5px] font-semibold text-[var(--text-primary)]">{tpl.name}</h3>
                    <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">{tpl.description}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {tpl.tags.map((tg) => (
                      <span key={tg} className="rounded-full bg-[var(--bg-fill)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                        #{tg}
                      </span>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="primary-glass-btn rounded-full h-9 px-4 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Use template</span>
                </button>
              </GlassCard>
            ))}
          </div>
        </div>
      )}

      {/* =================================================================
          6. UNIFIED INBOX
          ================================================================= */}
      {sub === 'inbox' && (
        <GlassCard className="overflow-hidden">
          {threads.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Inbox className="w-8 h-8" />}
                title="Inbox is quiet"
                description="AI outbound call summaries and SMS conversations appear here chronologically."
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[460px]">
              <div className={`lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[var(--divider)] flex flex-col ${mobileThreadOpen ? 'hidden lg:flex' : 'flex'}`}>
                <div className="p-3 space-y-2 border-b border-[var(--divider)]">
                  <input
                    value={inboxSearch}
                    onChange={(e) => setInboxSearch(e.target.value)}
                    placeholder="Search conversations…"
                    className="glass-input !h-9 !rounded-full !text-[13px]"
                  />
                  <SegmentedControl<'all' | 'call' | 'sms'>
                    size="sm"
                    value={inboxFilter}
                    onChange={setInboxFilter}
                    options={[
                      { value: 'all', label: 'All' },
                      { value: 'call', label: 'Calls' },
                      { value: 'sms', label: 'SMS' },
                    ]}
                  />
                </div>
                <div className="divide-y divide-[var(--divider)] overflow-y-auto max-h-[500px]">
                  {filteredThreads.map((t) => {
                    const active = activeThread?.key === t.key;
                    const latest = t.events[0];
                    return (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => { setSelectedThreadKey(t.key); setMobileThreadOpen(true); }}
                        className={`w-full px-4 py-3 text-left flex items-start gap-3 transition-colors cursor-pointer ${active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-fill)]'}`}
                      >
                        <div className="w-9 h-9 rounded-full bg-[var(--bg-fill)] flex items-center justify-center text-[12px] font-semibold shrink-0">
                          {getInitials(t.name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">{t.name}</span>
                            <span className="text-[11px] text-[var(--text-muted)] shrink-0">{formatRelativeTime(t.lastAt)}</span>
                          </div>
                          <p className="text-[12px] text-[var(--text-secondary)] truncate mt-0.5">{latest?.body || t.phone}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={`lg:col-span-8 flex flex-col ${mobileThreadOpen ? 'flex' : 'hidden lg:flex'}`}>
                {activeThread ? (
                  <>
                    <div className="px-4 py-3 border-b border-[var(--divider)] flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => setMobileThreadOpen(false)}
                          className="lg:hidden glass-btn w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                          aria-label="Back to threads"
                        >
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                        <div className="min-w-0">
                          <p className="text-[14.5px] font-semibold text-[var(--text-primary)] truncate">{activeThread.name}</p>
                          <p className="text-[12px] text-[var(--text-muted)]">{activeThread.phone}</p>
                        </div>
                      </div>
                      <span className="pill-neutral rounded-full px-2.5 py-0.5 text-[11px] font-medium">{activeThread.events.length} events</span>
                    </div>
                    <div className="p-4 space-y-3 overflow-y-auto max-h-[500px]">
                      {[...activeThread.events].reverse().map((ev) => (
                        <div key={ev.id} className="rounded-[14px] bg-[var(--bg-fill)] p-3.5 space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[11.5px]">
                            <span className="font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                              {ev.kind === 'call' ? <Phone className="w-3 h-3" /> : <MessageSquare className="w-3 h-3" />}
                              {ev.title}
                            </span>
                            <span className="text-[var(--text-muted)]">{formatTime(ev.createdAt)}</span>
                          </div>
                          <p className="text-[13px] text-[var(--text-secondary)]">{ev.body}</p>
                          {ev.sentiment && (
                            <span className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-medium ${sentimentPillClass(ev.sentiment)}`}>
                              {ev.sentiment}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                ) : null}
              </div>
            </div>
          )}
        </GlassCard>
      )}

      {/* =================================================================
          7. RUN HISTORY & AUDIT LOGS
          ================================================================= */}
      {sub === 'logs' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {['all', 'completed', 'waiting', 'skipped', 'failed', 'loop_blocked', 'test_run'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setLogStatusFilter(st)}
                  className={`rounded-full px-3 py-1.5 text-[12px] font-medium cursor-pointer transition-colors capitalize ${
                    logStatusFilter === st
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'glass-btn text-[var(--text-secondary)]'
                  }`}
                >
                  {st.replace(/_/g, ' ')}
                </button>
              ))}
            </div>
          </div>

          {filteredRuns.length === 0 ? (
            <GlassCard className="p-6">
              <EmptyState
                icon={<Activity className="w-8 h-8" />}
                title="No run logs yet"
                description="Live Kanban stage transitions, webhook leads, and dry-run previews will appear here with step-by-step traces."
              />
            </GlassCard>
          ) : (
            <div className="flex flex-col gap-2.5">
              {filteredRuns.map((run) => {
                const open = expandedRunId === run.id;
                return (
                  <GlassCard key={run.id} className="overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setExpandedRunId(open ? null : run.id)}
                      className="w-full px-4 py-3.5 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[var(--bg-fill)]/50 transition-colors cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${runStatusPill(run.status)}`}>
                          {run.status.replace(/_/g, ' ')}
                        </span>
                        <span className="font-semibold text-[13.5px] text-[var(--text-primary)] truncate">
                          {run.automation_name || run.automation_id}
                        </span>
                        <span className="text-[12.5px] text-[var(--text-secondary)] truncate">
                          · {run.client_name || 'Customer'} ({run.trigger_type.replace(/_/g, ' ')})
                        </span>
                        {run.variant && (
                          <span className="rounded-full bg-purple-500/15 text-purple-500 px-2 py-0.5 text-[10.5px] font-semibold">
                            Var {run.variant}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[12px] text-[var(--text-muted)] shrink-0">
                        <Clock className="w-3 h-3" />
                        <span>{formatRelativeTime(run.created_at)}</span>
                        <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
                      </div>
                    </button>

                    {open && (
                      <div className="px-4 pb-4 pt-2 border-t border-[var(--divider)] space-y-2 bg-[var(--bg-fill)]/35">
                        {run.error_message && (
                          <p className="text-[12.5px] text-[var(--status-danger)] font-medium">{run.error_message}</p>
                        )}
                        {(run.step_results || []).length === 0 ? (
                          <p className="text-[12px] text-[var(--text-muted)]">No action steps recorded.</p>
                        ) : (
                          run.step_results.map((sr, i) => (
                            <div key={i} className="rounded-[11px] bg-[var(--bg-elevated)] border border-[var(--divider)] px-3 py-2 text-[12px] flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="font-semibold text-[var(--text-primary)] capitalize mr-1.5">
                                  {i + 1}. {sr.type.replace(/_/g, ' ')}
                                </span>
                                <span className="text-[var(--text-secondary)]">{sr.summary}</span>
                              </div>
                              <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium capitalize ${runStatusPill(sr.status)}`}>
                                {sr.status}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </GlassCard>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =================================================================
          8. CAMPAIGNS SETTINGS (Customer Public Links & Webhook)
          ================================================================= */}
      {sub === 'settings' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <div className="xl:col-span-7">
            <PublicSlugEditor
              agentId={activeUser.id}
              initialSlugs={customSlugs}
              onSaved={({ kind: savedKind, slug: savedSlug }) => {
                setCustomSlugs((prev) => ({ ...prev, [savedKind]: savedSlug }));
              }}
              onToast={onToast}
            />
          </div>

          <div className="xl:col-span-5 flex flex-col gap-4">
            <GlassCard className="p-5 sm:p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-[12px] bg-[var(--bg-fill)] border border-[var(--divider)] flex items-center justify-center text-[var(--text-primary)] shrink-0">
                  <Webhook className="h-[18px] w-[18px]" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
                    Lead source webhook
                  </h2>
                  <p className="text-[13px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                    Send form submissions or ad leads straight into your AI Call Center queue.
                  </p>
                </div>
              </div>

              <div className="rounded-[12px] bg-[var(--bg-fill)] border border-[var(--divider)] px-3 py-2.5 font-mono text-[12px] text-[var(--text-secondary)] overflow-x-auto whitespace-nowrap select-all">
                {webhookUrl}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyText('settings-webhook', 'Webhook URL', webhookUrl)}
                  className="glass-btn inline-flex flex-1 items-center justify-center gap-1.5 rounded-full h-9 px-4 text-[13px] font-medium cursor-pointer"
                >
                  {copiedKey === 'settings-webhook' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" /> Copy webhook URL
                    </>
                  )}
                </button>
              </div>
            </GlassCard>

            <GlassCard variant="subtle" className="p-5 space-y-3">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--text-primary)]">
                <Shield className="h-4 w-4 text-[var(--accent)]" />
                How public links work
              </div>
              <ul className="space-y-2 text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] mt-1.5 shrink-0" />
                  <span>Your booking and quote URLs stay synced across Funnels, Settings, and shared cards.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] mt-1.5 shrink-0" />
                  <span>Default fallback paths (<code className="font-mono text-[11.5px] text-[var(--text-primary)]">/book/:id</code> and <code className="font-mono text-[11.5px] text-[var(--text-primary)]">/quote/:id</code>) remain active.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] mt-1.5 shrink-0" />
                  <span>Renaming a slug automatically preserves old links via permanent 301 redirects with query params intact.</span>
                </li>
              </ul>
            </GlassCard>
          </div>
        </div>
      )}

      {/* =================================================================
          DRIP CAMPAIGN BUILDER SHEET
          ================================================================= */}
      <Sheet
        open={dripBuilderOpen}
        onClose={() => setDripBuilderOpen(false)}
        maxWidth="max-w-[640px]"
        title={editingDripId ? 'Edit drip campaign' : 'New drip campaign'}
        subtitle="Multi-day sequence with audience tags, scheduling, A/B testing, and agency sharing."
        footer={
          <>
            <button type="button" onClick={() => setDripBuilderOpen(false)} className="glass-btn rounded-full h-9 px-4 text-[13px] font-medium cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              disabled={savingDrip || !draftDripName.trim()}
              onClick={() => void saveDrip()}
              className="primary-glass-btn rounded-full h-9 px-5 text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingDrip ? 'Saving…' : editingDripId ? 'Save changes' : 'Create campaign'}
            </button>
          </>
        }
      >
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Campaign name</label>
              <input value={draftDripName} onChange={(e) => setDraftDripName(e.target.value)} className="glass-input" />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Entry stage trigger</label>
              <select value={draftDripTrigger} onChange={(e) => setDraftDripTrigger(e.target.value)} className="glass-input">
                {!activeStages.some((st) => st.id === draftDripTrigger) && draftDripTrigger ? (
                  <option value={draftDripTrigger}>{formatStage(draftDripTrigger, activeStages)} (saved)</option>
                ) : null}
                {activeStages.map((st) => (
                  <option key={st.id} value={st.id}>{st.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Visibility</label>
              <select
                value={draftDripVisibility}
                disabled={!canShareAgency}
                onChange={(e) => setDraftDripVisibility(e.target.value as CampaignVisibility)}
                className="glass-input disabled:opacity-60"
              >
                <option value="private">Private (only me)</option>
                {canShareAgency && <option value="agency">Shared with my agency</option>}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Include tags (comma)</label>
              <input value={draftDripIncludeTags} onChange={(e) => setDraftDripIncludeTags(e.target.value)} placeholder="e.g. final-expense, warm" className="glass-input" />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Exclude tags (comma)</label>
              <input value={draftDripExcludeTags} onChange={(e) => setDraftDripExcludeTags(e.target.value)} placeholder="e.g. dnc, opted-out" className="glass-input" />
            </div>
          </div>

          {/* Scheduling & A/B toggles */}
          <div className="rounded-[14px] bg-[var(--bg-fill)] p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium text-[var(--text-primary)]">Business-hours schedule window</span>
              <input type="checkbox" checked={draftDripSchedEnabled} onChange={(e) => setDraftDripSchedEnabled(e.target.checked)} className="w-4 h-4 accent-[var(--accent)]" />
            </div>
            {draftDripSchedEnabled && (
              <div className="grid grid-cols-2 gap-2.5">
                <input type="number" min={0} max={23} value={draftDripStartHour} onChange={(e) => setDraftDripStartHour(Number(e.target.value))} className="glass-input" aria-label="Start hour" />
                <input type="number" min={1} max={24} value={draftDripEndHour} onChange={(e) => setDraftDripEndHour(Number(e.target.value))} className="glass-input" aria-label="End hour" />
              </div>
            )}
            <div className="flex items-center justify-between pt-2 border-t border-[var(--divider)]">
              <span className="text-[13px] font-medium text-[var(--text-primary)]">A/B split test first message</span>
              <input type="checkbox" checked={draftDripAbEnabled} onChange={(e) => setDraftDripAbEnabled(e.target.checked)} className="w-4 h-4 accent-purple-500" />
            </div>
            {draftDripAbEnabled && (
              <div className="space-y-2">
                <div className="flex justify-between text-[11.5px] text-[var(--text-secondary)]">
                  <span>Variant A: {draftDripAbSplit}%</span>
                  <span>Variant B: {100 - draftDripAbSplit}%</span>
                </div>
                <input type="range" min={10} max={90} step={5} value={draftDripAbSplit} onChange={(e) => setDraftDripAbSplit(Number(e.target.value))} className="w-full accent-purple-500" />
                <input value={draftDripAbMsgA} onChange={(e) => setDraftDripAbMsgA(e.target.value)} placeholder="Variant A message…" className="glass-input" />
                <input value={draftDripAbMsgB} onChange={(e) => setDraftDripAbMsgB(e.target.value)} placeholder="Variant B message…" className="glass-input" />
              </div>
            )}
          </div>

          {/* Steps */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-semibold text-[var(--text-primary)]">Sequence steps ({draftDripSteps.length})</p>
              <button
                type="button"
                onClick={() => setDraftDripSteps((p) => [...p, { day: (p[p.length - 1]?.day || 0) + 2, channel: 'sms', action: 'Follow-Up SMS' }])}
                className="glass-btn rounded-full h-8 px-3 text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add step
              </button>
            </div>
            {draftDripSteps.map((st, idx) => (
              <div key={idx} className="rounded-[14px] bg-[var(--bg-fill)] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={365}
                      value={st.day}
                      onChange={(e) => setDraftDripSteps((p) => p.map((x, i) => (i === idx ? { ...x, day: Number(e.target.value) || 0 } : x)))}
                      className="glass-input !w-16 !py-1 text-center tabular-nums"
                      aria-label={`Step ${idx + 1} day`}
                    />
                    <select
                      value={st.channel}
                      onChange={(e) => setDraftDripSteps((p) => p.map((x, i) => (i === idx ? { ...x, channel: e.target.value } : x)))}
                      className="glass-input !w-28 !py-1"
                    >
                      <option value="call">Call</option>
                      <option value="sms">SMS</option>
                      <option value="email">Email</option>
                      <option value="task">Task</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" disabled={idx === 0} onClick={() => setDraftDripSteps((p) => { const c = [...p]; [c[idx - 1], c[idx]] = [c[idx], c[idx - 1]]; return c; })} className="w-7 h-7 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center disabled:opacity-30 cursor-pointer"><ArrowUp className="w-3.5 h-3.5" /></button>
                    <button type="button" disabled={idx === draftDripSteps.length - 1} onClick={() => setDraftDripSteps((p) => { const c = [...p]; [c[idx + 1], c[idx]] = [c[idx], c[idx + 1]]; return c; })} className="w-7 h-7 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center disabled:opacity-30 cursor-pointer"><ArrowDown className="w-3.5 h-3.5" /></button>
                    <button type="button" disabled={draftDripSteps.length <= 1} onClick={() => setDraftDripSteps((p) => p.filter((_, i) => i !== idx))} className="w-7 h-7 rounded-full hover:bg-[var(--status-danger-bg)] flex items-center justify-center disabled:opacity-30 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
                <input
                  value={st.action}
                  onChange={(e) => setDraftDripSteps((p) => p.map((x, i) => (i === idx ? { ...x, action: e.target.value } : x)))}
                  placeholder="Describe step action or script…"
                  className="glass-input !bg-[var(--bg-elevated)] !py-2 !text-[13px]"
                />
              </div>
            ))}
          </div>
        </div>
      </Sheet>
    </div>
  );
}

// Re-export convenience icon reference check
export { Link2 as CampaignsNavIcon };
