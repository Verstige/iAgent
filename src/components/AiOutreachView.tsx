import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Clock,
  Lock,
  MessageSquare,
  Pause,
  Phone,
  PhoneCall,
  Play,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Volume2,
  AlertCircle,
} from 'lucide-react';
import type { CrmClient, PipelineStage } from '../types';
import { GlassCard } from './GlassUI';

interface AiOutreachViewProps {
  clients: CrmClient[];
  ownerName: string;
  onAddCalendarCallback?: (payload: {
    clientId?: string | null;
    clientName: string;
    clientPhone: string;
    notes: string;
  }) => void;
  onSyncCallToCrm?: (payload: {
    clientId?: string | null;
    clientName: string;
    clientPhone: string;
    summary: string;
    sentiment: string;
    durationSec: number;
    nextAction?: string;
    transcript?: TranscriptTurn[];
  }) => void;
}

const TONE_CLASSES: Record<string, string> = {
  green: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  amber: 'border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-300',
  red: 'border-rose-500/30 bg-rose-500/15 text-rose-700 dark:text-rose-300',
  blue: 'border-sky-500/30 bg-sky-500/15 text-sky-700 dark:text-sky-300',
  violet: 'border-violet-500/30 bg-violet-500/15 text-violet-700 dark:text-violet-300',
};

const GlassBadge: React.FC<{ tone?: string; children: React.ReactNode }> = ({
  tone = 'blue',
  children,
}) => (
  <span
    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
      TONE_CLASSES[tone] || TONE_CLASSES.blue
    }`}
  >
    {children}
  </span>
);

const GlassButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' }
> = ({ variant = 'secondary', className = '', ...props }) => (
  <button
    type="button"
    {...props}
    className={`inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition disabled:opacity-50 ${
      variant === 'primary'
        ? 'bg-slate-900 text-white shadow hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-white/90'
        : 'border border-black/10 bg-white/60 text-slate-800 hover:bg-white/85 dark:border-white/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/15'
    } ${className}`}
  />
);

const SectionHeader: React.FC<{ title: string; subtitle: string }> = ({ title, subtitle }) => (
  <div>
    <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
    <p className="mt-1 max-w-2xl text-sm opacity-70">{subtitle}</p>
  </div>
);

interface ProviderStatus {
  openai: boolean;
  elevenlabs: boolean;
  twilio: boolean;
  webhookSecret: boolean;
}

interface OutreachSettings {
  enabled: boolean;
  autoDialEnabled: boolean;
  autoSmsEnabled: boolean;
  triggerStage: string;
  fallbackStage: string;
  openaiModel: string;
  elevenlabsAgentId: string;
  elevenlabsPhoneNumberId: string;
  elevenlabsVoiceId: string;
  twilioFromNumber: string;
  agentName: string;
  agentPersona: string;
  smsTemplateFirstTouch: string;
  callingHoursStart: string;
  callingHoursEnd: string;
  timezone: string;
  maxDailyCalls: number;
  maxAttemptsPerLead: number;
  recordCalls: boolean;
  voiceEngine?: 'standard' | 'hd';
  hdVoice?: string;
}

interface QueueItem {
  id: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  pipelineStage: string;
  status: string;
  attempts: number;
  lastAttemptAt?: string | null;
  lastError?: string;
}

interface TranscriptTurn {
  role: 'agent' | 'client';
  text: string;
  ts?: string;
}

interface CallRecord {
  id: string;
  clientId?: string | null;
  clientName: string;
  clientPhone: string;
  provider: string;
  status: string;
  durationSec: number;
  recordingUrl?: string;
  transcript: TranscriptTurn[];
  summary: string;
  sentiment: string;
  nextAction: string;
  createdAt: string;
}

interface SmsMessage {
  id: string;
  clientId?: string | null;
  clientName: string;
  clientPhone: string;
  direction: 'inbound' | 'outbound';
  body: string;
  aiGenerated: boolean;
  status: string;
  createdAt: string;
}

const PIPELINE_STAGES: { value: PipelineStage; label: string }[] = [
  { value: 'new_lead', label: 'New Lead' },
  { value: 'ai_call_center', label: 'AI Call Center' },
  { value: 'follow_up', label: 'Follow Up' },
  { value: 'quoted', label: 'Quoted' },
  { value: 'app_submitted', label: 'App Submitted' },
  { value: 'pending_uw', label: 'Pending UW' },
  { value: 'issued', label: 'Issued' },
];

const DEFAULT_SETTINGS: OutreachSettings = {
  enabled: false,
  autoDialEnabled: false,
  autoSmsEnabled: true,
  triggerStage: 'new_lead',
  fallbackStage: 'follow_up',
  openaiModel: 'gpt-4o-mini',
  elevenlabsAgentId: '',
  elevenlabsPhoneNumberId: '',
  elevenlabsVoiceId: '',
  twilioFromNumber: '',
  agentName: 'Alex',
  agentPersona:
    'You are a warm, professional, licensed insurance concierge calling on behalf of our licensed insurance agency.',
  smsTemplateFirstTouch:
    'Hi {{firstName}}, this is {{agentName}} following up on your insurance request. Do you have 5 minutes today or tomorrow? Reply STOP to opt out.',
  callingHoursStart: '09:00',
  callingHoursEnd: '19:00',
  timezone: 'America/New_York',
  maxDailyCalls: 25,
  maxAttemptsPerLead: 3,
  recordCalls: true,
  voiceEngine: 'standard',
  hdVoice: 'marin',
};

type SubTab = 'queue' | 'calls' | 'sms' | 'briefing' | 'billing' | 'settings';

interface AnalyticsState {
  totalCalls: number;
  completedCalls: number;
  totalMinutes: number;
  avgDurationSec: number;
  positiveRate: number;
  positiveCount: number;
  hesitantCount: number;
  outboundSms: number;
  inboundSms: number;
  replyRate: number;
}

interface DailyBriefing {
  id: string;
  briefingDate: string;
  summary: string;
  highlights: string[];
  suggestedTasks: { title: string; priority: string; notes: string }[];
  createdAt: string;
}

interface BillingPlan {
  id: string;
  name: string;
  priceMonthly: number;
  monthlyCredits: number;
  estimatedCallMinutes: number;
  badge: string;
  features: string[];
  checkoutUrl?: string;
}

interface CreditPack {
  id: string;
  name: string;
  credits: number;
  price: number;
  checkoutUrl?: string;
}

interface BillingState {
  planId: string;
  planName: string;
  priceMonthly: number;
  status: string;
  unlimited: boolean;
  monthlyCredits: number;
  creditsUsed: number;
  monthlyRemaining: number;
  addonCredits: number;
  totalRemaining: number;
  cycleEndsAt: string;
  limitReached: boolean;
}

interface VoiceOption {
  id: string;
  name: string;
  gender: string;
  accent: string;
  description: string;
  previewUrl?: string;
}

interface AdminCustomerRow {
  userId: string;
  name: string;
  email: string;
  role: string;
  agencyName: string;
  planId: string;
  planName: string;
  status: string;
  monthlyCredits: number;
  creditsUsed: number;
  addonCredits: number;
  remaining: number;
}

export const AiOutreachView: React.FC<AiOutreachViewProps> = ({ clients, onSyncCallToCrm, onAddCalendarCallback }) => {
  const [subTab, setSubTab] = useState<SubTab>('queue');
  const [providers, setProviders] = useState<ProviderStatus>({
    openai: false,
    elevenlabs: false,
    twilio: false,
    webhookSecret: false,
  });
  const [settings, setSettings] = useState<OutreachSettings>(DEFAULT_SETTINGS);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [messages, setMessages] = useState<SmsMessage[]>([]);
  const [billing, setBilling] = useState<BillingState | null>(null);
  const [plans, setPlans] = useState<BillingPlan[]>([]);
  const [packs, setPacks] = useState<CreditPack[]>([]);
  const [twilioBalance, setTwilioBalance] = useState<{ balance: number | null; currency: string }>({
    balance: null,
    currency: 'USD',
  });
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [voiceSpeed, setVoiceSpeed] = useState(0.94);
  const [voiceStability, setVoiceStability] = useState(0.42);
  const [previewAudio, setPreviewAudio] = useState<HTMLAudioElement | null>(null);
  const [areaCode, setAreaCode] = useState('443');
  const [availableNumbers, setAvailableNumbers] = useState<
    Array<{ phoneNumber: string; friendlyName: string; locality: string; region: string }>
  >([]);
  const [searchingNumbers, setSearchingNumbers] = useState(false);
  const [showSetupWizard, setShowSetupWizard] = useState(true);
  const [phoneRequests, setPhoneRequests] = useState<
    Array<{ id: string; user_id: string; user_name: string; user_email: string; business_name: string; preferred_area_code: string; status: string; assigned_number: string }>
  >([]);
  const [assignInputs, setAssignInputs] = useState<Record<string, string>>({});
  const [customers, setCustomers] = useState<AdminCustomerRow[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsState | null>(null);
  const [briefing, setBriefing] = useState<DailyBriefing | null>(null);
  const [selectedCallId, setSelectedCallId] = useState<string | null>(null);
  const [tickSec, setTickSec] = useState(0);
  const [smsPhone, setSmsPhone] = useState('');
  const [smsName, setSmsName] = useState('');
  const [smsDraft, setSmsDraft] = useState('');
  const [activeSmsPhone, setActiveSmsPhone] = useState('');
  const [testCallName, setTestCallName] = useState('Julylan');
  const [testCallPhone, setTestCallPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => setNotice(null), 5000);
  };

  async function api<T>(url: string, opts?: RequestInit): Promise<T> {
    const res = await fetch(url, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(opts?.headers || {}) },
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data as T;
  }

  const refreshAll = async () => {
    setLoading(true);
    try {
      const [statusRes, queueRes, callsRes, smsRes, billingRes, balRes, voicesRes, custRes, anaRes, brfRes, phoneReqRes] = await Promise.all([
        api<{ providers: ProviderStatus; settings: OutreachSettings }>('/api/ai-outreach/status'),
        api<{ items: QueueItem[] }>('/api/ai-outreach/queue'),
        api<{ calls: CallRecord[] }>('/api/ai-outreach/calls'),
        api<{ messages: SmsMessage[] }>('/api/ai-outreach/messages'),
        api<{ billing: BillingState; plans: BillingPlan[]; packs: CreditPack[] }>('/api/billing/me'),
        api<{ balance: number | null; currency: string }>('/api/ai-outreach/twilio-balance').catch(() => ({
          balance: null,
          currency: 'USD',
        })),
        api<{ voices: VoiceOption[] }>('/api/ai-outreach/voices').catch(() => ({ voices: [] })),
        api<{ customers: AdminCustomerRow[] }>('/api/billing/admin/customers').catch(() => ({ customers: [] })),
        api<AnalyticsState>('/api/ai-outreach/analytics').catch(() => null),
        api<{ briefing: DailyBriefing | null }>('/api/ai-outreach/briefing/latest').catch(() => ({ briefing: null })),
        api<{ requests: Array<{ id: string; user_id: string; user_name: string; user_email: string; business_name: string; preferred_area_code: string; status: string; assigned_number: string }> }>('/api/ai-outreach/admin/phone-requests').catch(() => ({ requests: [] })),
      ]);
      setProviders(statusRes.providers);
      setSettings(statusRes.settings);
      setQueue(queueRes.items);
      setCalls(callsRes.calls);
      setMessages(smsRes.messages);
      setBilling(billingRes.billing);
      setPlans(billingRes.plans);
      setPacks(billingRes.packs);
      setTwilioBalance(balRes);
      setVoices(voicesRes.voices);
      setCustomers(custRes.customers);
      if (anaRes) setAnalytics(anaRes);
      setBriefing(brfRes.briefing);
      setPhoneRequests(Array.isArray(phoneReqRes.requests) ? phoneReqRes.requests : []);
      if (!selectedCallId && callsRes.calls[0]) setSelectedCallId(callsRes.calls[0].id);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not load AI Outreach.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const id = window.setTimeout(() => {
      void refreshAll();
    }, 0);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeCall = useMemo(
    () => calls.find((c) => c.status === 'ringing' || c.status === 'in_progress' || c.status === 'queued') || null,
    [calls]
  );

  // Auto-refresh every 3s + live ticking timer while any call is active
  useEffect(() => {
    if (!activeCall) return;
    const poll = window.setInterval(() => {
      void refreshAll();
    }, 3000);
    const tick = window.setInterval(() => {
      setTickSec((s) => s + 1);
    }, 1000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCall?.id, activeCall?.status]);

  const leadsInTriggerColumn = useMemo(
    () => clients.filter((c) => c.stage === settings.triggerStage),
    [clients, settings.triggerStage]
  );

  const liveUsage = useMemo(() => {
    const totalSeconds = calls.reduce((sum, c) => sum + (Number(c.durationSec) || 0), 0);
    const totalMinutes = totalSeconds / 60;
    const outboundSms = messages.filter((m) => m.direction === 'outbound').length;
    return {
      totalMinutes,
      totalCalls: calls.length,
      outboundSms,
      estCreditsUsed: Math.ceil(totalMinutes * 5) + calls.length + outboundSms,
    };
  }, [calls, messages]);

  const selectedCall = useMemo(
    () => calls.find((c) => c.id === selectedCallId) || calls[0] || null,
    [calls, selectedCallId]
  );

  const smsThreads = useMemo(() => {
    const map = new Map<
      string,
      { phone: string; name: string; messages: SmsMessage[]; lastAt: string; lastBody: string }
    >();
    for (const m of messages) {
      const key = m.clientPhone || m.clientName || 'unknown';
      if (!map.has(key)) {
        map.set(key, {
          phone: m.clientPhone,
          name: m.clientName || m.clientPhone,
          messages: [],
          lastAt: m.createdAt,
          lastBody: m.body,
        });
      }
      const t = map.get(key)!;
      t.messages.push(m);
      if (new Date(m.createdAt).getTime() >= new Date(t.lastAt).getTime()) {
        t.lastAt = m.createdAt;
        t.lastBody = m.body;
      }
    }
    return Array.from(map.values())
      .map((t) => ({
        ...t,
        messages: t.messages.sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        ),
      }))
      .sort((a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime());
  }, [messages]);

  const activeThread = useMemo(
    () => smsThreads.find((t) => t.phone === activeSmsPhone) || smsThreads[0] || null,
    [smsThreads, activeSmsPhone]
  );

  const handleSyncColumn = async () => {
    setBusy('sync');
    try {
      const payload = {
        triggerStage: settings.triggerStage,
        leads: clients.map((c) => ({
          id: c.id,
          name: c.name,
          phone: c.phone || '',
          email: c.email || '',
          stage: c.stage,
        })),
      };
      const res = await api<{ added: number; triggerStage: string }>('/api/ai-outreach/queue/sync', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showNotice('ok', `Synced ${res.added} new lead(s) from "${res.triggerStage.replace('_', ' ')}".`);
      await refreshAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleRunNext = async () => {
    setBusy('run_next');
    try {
      const res = await api<{ call: CallRecord | null; message?: string }>('/api/ai-outreach/queue/run-next', {
        method: 'POST',
      });
      if (!res.call) {
        showNotice('ok', res.message || 'Queue is clear.');
      } else {
        showNotice('ok', `AI call ${res.call.status} for ${res.call.clientName} (${res.call.provider}).`);
        setSelectedCallId(res.call.id);
        setSubTab('calls');
      }
      await refreshAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Call failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleCallLead = async (item: { clientId?: string; clientName: string; clientPhone: string }) => {
    setBusy(`call_${item.clientId || item.clientPhone}`);
    try {
      const res = await api<{ call: CallRecord }>('/api/ai-outreach/calls/outbound', {
        method: 'POST',
        body: JSON.stringify(item),
      });
      showNotice('ok', `AI call started for ${item.clientName} (${res.call.provider}).`);
      setSelectedCallId(res.call.id);
      setSubTab('calls');
      await refreshAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not place call.');
    } finally {
      setBusy(null);
    }
  };

  const handleResummarize = async (callId: string) => {
    setBusy(`sum_${callId}`);
    try {
      await api(`/api/ai-outreach/calls/${callId}/summarize`, { method: 'POST' });
      showNotice('ok', 'AI call summary updated.');
      await refreshAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Summary failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleQueueStatus = async (id: string, status: string) => {
    try {
      await api(`/api/ai-outreach/queue/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await refreshAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleDeleteQueue = async (id: string) => {
    try {
      await api(`/api/ai-outreach/queue/${id}`, { method: 'DELETE' });
      await refreshAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleDraftSms = async () => {
    setBusy('draft_sms');
    try {
      const res = await api<{ draft: string }>('/api/ai-outreach/messages/draft', {
        method: 'POST',
        body: JSON.stringify({ clientPhone: smsPhone, clientName: smsName || 'there' }),
      });
      setSmsDraft(res.draft);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not draft SMS.');
    } finally {
      setBusy(null);
    }
  };

  const handleSendSms = async () => {
    if (!smsPhone.trim() || !smsDraft.trim()) return;
    setBusy('send_sms');
    try {
      await api('/api/ai-outreach/messages/send', {
        method: 'POST',
        body: JSON.stringify({
          clientPhone: smsPhone.trim(),
          clientName: smsName.trim(),
          body: smsDraft.trim(),
          aiGenerated: true,
        }),
      });
      setSmsDraft('');
      showNotice('ok', 'SMS dispatched.');
      await refreshAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Send failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleApplyVoice = async () => {
    if (!settings.elevenlabsVoiceId) return;
    setBusy('voice');
    try {
      await api('/api/ai-outreach/agent/voice', {
        method: 'POST',
        body: JSON.stringify({
          agentId: settings.elevenlabsAgentId,
          voiceId: settings.elevenlabsVoiceId,
          speed: voiceSpeed,
          stability: voiceStability,
        }),
      });
      showNotice('ok', 'Live iAgent voice updated!');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not update voice.');
    } finally {
      setBusy(null);
    }
  };

  const handleAdjustCustomer = async (userId: string, body: { planId?: string; addCredits?: number; resetCycle?: boolean }) => {
    setBusy(`cust_${userId}`);
    try {
      await api('/api/billing/admin/adjust', {
        method: 'POST',
        body: JSON.stringify({ userId, ...body }),
      });
      showNotice('ok', 'Customer billing updated.');
      await refreshAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not update customer.');
    } finally {
      setBusy(null);
    }
  };

  const handleRunBriefing = async () => {
    setBusy('briefing');
    try {
      const res = await api<{ briefing: DailyBriefing }>('/api/ai-outreach/briefing/run', {
        method: 'POST',
      });
      setBriefing(res.briefing);
      showNotice('ok', '8:00 AM morning briefing generated!');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not generate briefing.');
    } finally {
      setBusy(null);
    }
  };

  const handleSaveSettings = async () => {
    setBusy('save');
    try {
      await api('/api/ai-outreach/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      showNotice('ok', 'AI Outreach settings saved.');
      await refreshAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setBusy(null);
    }
  };

  const statusTone = (status: string) => {
    if (status === 'completed' || status === 'positive') return 'green';
    if (status === 'pending' || status === 'ringing' || status === 'calling') return 'blue';
    if (status === 'failed' || status === 'negative' || status === 'opted_out') return 'red';
    return 'amber';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-1.5 flex items-center gap-2">
            <GlassBadge tone="violet">
              <Lock className="mr-1 inline h-3 w-3" /> Owner Only · Private Beta
            </GlassBadge>
            <GlassBadge tone={settings.enabled ? 'green' : 'amber'}>
              {settings.enabled ? 'Automation Armed' : 'Preview / Safe Mode'}
            </GlassBadge>
          </div>
          <SectionHeader
            title="AI Voice & SMS Outreach"
            subtitle="Automated outbound calling, real-time recording & call intelligence, and natural two-way SMS follow-ups powered by the proprietary iAgent Voice Engine."
          />
        </div>
        <GlassButton variant="secondary" onClick={() => void refreshAll()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </GlassButton>
      </div>

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-sm ${
            notice.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
          <span>{notice.text}</span>
        </div>
      )}

      {activeCall && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-sm backdrop-blur-md">
          <div className="flex items-center gap-3">
            <span className="relative flex h-3 w-3">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-500" />
            </span>
            <div>
              <div className="flex items-center gap-2 font-semibold">
                <span>{activeCall.clientName}</span>
                <GlassBadge tone={activeCall.status === 'in_progress' ? 'green' : 'blue'}>
                  {activeCall.status === 'in_progress' ? 'Live · Answered' : activeCall.status === 'queued' ? 'Dialing…' : 'Ringing…'}
                </GlassBadge>
              </div>
              <div className="text-xs opacity-70">
                {activeCall.clientPhone} · Elapsed {Math.floor(Math.max(activeCall.durationSec, tickSec) / 60)}:
                {String(Math.max(activeCall.durationSec, tickSec) % 60).padStart(2, '0')} · Syncing every 3s
              </div>
            </div>
          </div>
          <GlassButton
            variant="secondary"
            onClick={() => {
              setSelectedCallId(activeCall.id);
              setSubTab('calls');
            }}
          >
            <Phone className="h-3.5 w-3.5" />
            Monitor Live
          </GlassButton>
        </div>
      )}

      {/* 4-Step Self-Serve AI Outreach Setup Walkthrough */}
      {showSetupWizard && (
        <GlassCard className="p-4 border border-emerald-400/20 bg-emerald-500/5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                Self-Serve Setup Guide · 4 Easy Steps
              </div>
              <div className="text-xs opacity-70">
                Launch your automated calling line completely on your own — no manual setup required.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowSetupWizard(false)}
              className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold hover:bg-white/20"
            >
              Hide
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            {[
              {
                num: 1,
                title: 'Pick Plan & Credits',
                desc: 'Activate your monthly tier or credit pack.',
                done: Boolean(billing && (billing.unlimited || billing.totalRemaining > 0)),
                action: () => setSubTab('billing'),
              },
              {
                num: 2,
                title: 'Claim Calling Line',
                desc: 'Search your area code & pick a live number.',
                done: Boolean(settings.twilioFromNumber),
                action: () => setSubTab('settings'),
              },
              {
                num: 3,
                title: 'Preview & Pick Voice',
                desc: 'Listen to voices & apply your favorite live.',
                done: Boolean(settings.elevenlabsVoiceId),
                action: () => setSubTab('settings'),
              },
              {
                num: 4,
                title: 'Set Hours & Go Live',
                desc: 'Arm your AI Call Center column & work hours.',
                done: Boolean(settings.enabled),
                action: () => setSubTab('queue'),
              },
            ].map((s) => (
              <button
                key={s.num}
                type="button"
                onClick={s.action}
                className={`flex flex-col items-start rounded-2xl border p-3 text-left transition cursor-pointer ${
                  s.done
                    ? 'border-emerald-500/40 bg-emerald-500/15'
                    : 'border-black/10 bg-white/50 hover:bg-white/80 dark:border-white/10 dark:bg-white/5'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider opacity-70">
                    Step {s.num}
                  </span>
                  {s.done ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <span className="h-2 w-2 rounded-full bg-amber-400/80" />
                  )}
                </div>
                <div className="mt-1 font-bold">{s.title}</div>
                <div className="mt-0.5 text-[11px] opacity-65">{s.desc}</div>
              </button>
            ))}
          </div>
        </GlassCard>
      )}

      {/* Provider readiness strip */}
      <GlassCard className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-xl border border-black/5 bg-white/40 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/5">
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-4 w-4 text-violet-500" />
              <div>
                <div className="text-xs font-semibold">iAgent Intelligence</div>
                <div className="text-[11px] opacity-65">Summaries & SMS Brain</div>
              </div>
            </div>
            <GlassBadge tone={providers.openai ? 'green' : 'amber'}>
              {providers.openai ? 'Connected' : 'Simulation'}
            </GlassBadge>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-black/5 bg-white/40 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/5">
            <div className="flex items-center gap-2.5">
              <Volume2 className="h-4 w-4 text-sky-500" />
              <div>
                <div className="text-xs font-semibold">iAgent Voice Engine</div>
                <div className="text-[11px] opacity-65">Real-Time Outbound AI</div>
              </div>
            </div>
            <GlassBadge tone={providers.elevenlabs ? 'green' : 'amber'}>
              {providers.elevenlabs ? 'Connected' : 'Simulation'}
            </GlassBadge>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-black/5 bg-white/40 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/5">
            <div className="flex items-center gap-2.5">
              <MessageSquare className="h-4 w-4 text-emerald-500" />
              <div>
                <div className="text-xs font-semibold">iAgent Smart Messaging</div>
                <div className="text-[11px] opacity-65">Two-Way Texting</div>
              </div>
            </div>
            <GlassBadge tone={providers.twilio ? 'green' : 'amber'}>
              {providers.twilio ? 'Connected' : 'Simulation'}
            </GlassBadge>
          </div>
        </div>
      </GlassCard>

      {/* Live Credits & Minutes Strip (always visible) */}
      <GlassCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-5">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide opacity-60">
                Plan Credits
              </div>
              <div className="text-sm font-bold">
                {billing?.unlimited
                  ? 'Unlimited (Owner)'
                  : billing
                  ? `${billing.totalRemaining.toLocaleString()} / ${billing.monthlyCredits.toLocaleString()} left`
                  : 'Loading…'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide opacity-60">
                AI Call Minutes Used
              </div>
              <div className="text-sm font-bold">{liveUsage.totalMinutes.toFixed(1)} min</div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide opacity-60">
                Calls Logged
              </div>
              <div className="text-sm font-bold">{liveUsage.totalCalls}</div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide opacity-60">
                SMS Sent
              </div>
              <div className="text-sm font-bold">{liveUsage.outboundSms}</div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide opacity-60">
                Est. Credits Burned
              </div>
              <div className="text-sm font-bold">{liveUsage.estCreditsUsed}</div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide opacity-60">
                Voice Line Balance
              </div>
              <div className="text-sm font-bold">
                {twilioBalance.balance !== null
                  ? `$${twilioBalance.balance.toFixed(2)} ${twilioBalance.currency}`
                  : '—'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {billing && !billing.unlimited && billing.limitReached && (
              <GlassBadge tone="red">Low / Empty — Add Credits</GlassBadge>
            )}
            <GlassButton variant="secondary" onClick={() => setSubTab('billing')}>
              <Sparkles className="h-3.5 w-3.5" />
              Plans &amp; Top-Up
            </GlassButton>
          </div>
        </div>
        {billing && !billing.unlimited && (
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-sky-500 to-violet-500 transition-all"
              style={{
                width: `${Math.min(100, Math.round((billing.creditsUsed / Math.max(1, billing.monthlyCredits)) * 100))}%`,
              }}
            />
          </div>
        )}
      </GlassCard>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'queue', label: `Pipeline Queue (${queue.length})`, icon: PhoneCall },
            { id: 'calls', label: `Calls & Summaries (${calls.length})`, icon: Phone },
            { id: 'sms', label: `SMS Threads (${messages.length})`, icon: MessageSquare },
            { id: 'briefing', label: 'Briefing & Analytics', icon: Bot },
            { id: 'billing', label: 'Plans & Credits', icon: Sparkles },
            { id: 'settings', label: 'Agent Settings', icon: Settings },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-slate-900 text-white shadow dark:bg-white dark:text-slate-900'
                  : 'border border-black/10 bg-white/55 text-slate-700 hover:bg-white/80 dark:border-white/15 dark:bg-white/5 dark:text-white/80'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* QUEUE TAB */}
      {subTab === 'queue' && (
        <div className="space-y-4">
          <GlassCard className="flex flex-wrap items-end gap-3 p-4">
            <div className="min-w-[160px] flex-1">
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide opacity-65">
                Pick Lead from CRM
              </label>
              <select
                defaultValue=""
                onChange={(e) => {
                  const chosen = clients.find((c) => c.id === e.target.value);
                  if (!chosen) return;
                  setTestCallName(chosen.name);
                  setTestCallPhone(chosen.phone || '');
                }}
                className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
              >
                <option value="">Choose a lead to auto-fill…</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.stage.replace(/_/g, ' ')})
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-[140px] flex-1">
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide opacity-65">
                Quick Test Call — Name
              </label>
              <input
                value={testCallName}
                onChange={(e) => setTestCallName(e.target.value)}
                placeholder="Julylan"
                className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
              />
            </div>
            <div className="min-w-[180px] flex-1">
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide opacity-65">
                Phone Number to Call
              </label>
              <input
                value={testCallPhone}
                onChange={(e) => setTestCallPhone(e.target.value)}
                placeholder="+14435551234"
                className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
              />
            </div>
            <GlassButton
              variant="primary"
              disabled={!testCallPhone.trim() || Boolean(busy)}
              onClick={() =>
                void handleCallLead({
                  clientName: testCallName.trim() || 'Test Lead',
                  clientPhone: testCallPhone.trim(),
                })
              }
            >
              <PhoneCall className="h-3.5 w-3.5" />
              Place Live AI Call
            </GlassButton>
          </GlassCard>

          <GlassCard className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="text-xs font-semibold opacity-75">Trigger Column:</label>
              <select
                value={settings.triggerStage}
                onChange={(e) => setSettings((s) => ({ ...s, triggerStage: e.target.value }))}
                className="rounded-xl border border-black/10 bg-white/70 px-3 py-1.5 text-xs font-medium dark:border-white/15 dark:bg-white/10"
              >
                {PIPELINE_STAGES.map((st) => (
                  <option key={st.value} value={st.value}>
                    {st.label}
                  </option>
                ))}
              </select>
              <span className="text-xs opacity-65">
                {leadsInTriggerColumn.length} lead(s) currently in this column
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <GlassButton variant="secondary" onClick={() => void handleSyncColumn()} disabled={busy === 'sync'}>
                <RefreshCw className={`h-3.5 w-3.5 ${busy === 'sync' ? 'animate-spin' : ''}`} />
                Sync Column
              </GlassButton>
              <GlassButton variant="primary" onClick={() => void handleRunNext()} disabled={busy === 'run_next'}>
                <Play className="h-3.5 w-3.5" />
                {busy === 'run_next' ? 'Calling…' : 'Call Next Lead'}
              </GlassButton>
            </div>
          </div>

          {queue.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-black/15 p-8 text-center text-sm opacity-70 dark:border-white/15">
              No leads in the AI Outreach queue yet. Click <strong>Sync Column</strong> to pull leads from your
              selected pipeline stage.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-black/10 opacity-60 dark:border-white/10">
                    <th className="py-2 pr-3">Lead</th>
                    <th className="py-2 pr-3">Phone</th>
                    <th className="py-2 pr-3">Stage</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Attempts</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {queue.map((item) => (
                    <tr key={item.id} className="border-b border-black/5 dark:border-white/5">
                      <td className="py-2.5 pr-3 font-semibold">{item.clientName}</td>
                      <td className="py-2.5 pr-3 opacity-75">{item.clientPhone || '—'}</td>
                      <td className="py-2.5 pr-3 capitalize opacity-75">{item.pipelineStage.replace('_', ' ')}</td>
                      <td className="py-2.5 pr-3">
                        <GlassBadge tone={statusTone(item.status)}>{item.status}</GlassBadge>
                      </td>
                      <td className="py-2.5 pr-3">{item.attempts}</td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() =>
                              void handleCallLead({
                                clientId: item.clientId,
                                clientName: item.clientName,
                                clientPhone: item.clientPhone,
                              })
                            }
                            disabled={!item.clientPhone}
                            className="rounded-lg bg-sky-500/15 p-1.5 text-sky-600 hover:bg-sky-500/25 disabled:opacity-40 dark:text-sky-300"
                            title="Call now with AI"
                          >
                            <PhoneCall className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() =>
                              void handleQueueStatus(item.id, item.status === 'paused' ? 'pending' : 'paused')
                            }
                            className="rounded-lg bg-amber-500/15 p-1.5 text-amber-600 hover:bg-amber-500/25 dark:text-amber-300"
                            title={item.status === 'paused' ? 'Resume' : 'Pause'}
                          >
                            <Pause className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => void handleDeleteQueue(item.id)}
                            className="rounded-lg bg-rose-500/15 p-1.5 text-rose-600 hover:bg-rose-500/25 dark:text-rose-300"
                            title="Remove"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
        </div>
      )}

      {/* CALLS & SUMMARIES TAB */}
      {subTab === 'calls' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <GlassCard className="space-y-2 p-4 lg:col-span-1">
            <div className="text-xs font-semibold uppercase tracking-wide opacity-60">Recent Calls</div>
            {calls.length === 0 ? (
              <div className="py-6 text-center text-xs opacity-65">No AI calls recorded yet.</div>
            ) : (
              calls.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelectedCallId(c.id)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    selectedCall?.id === c.id
                      ? 'border-sky-500/50 bg-sky-500/10'
                      : 'border-black/5 bg-white/40 hover:bg-white/70 dark:border-white/10 dark:bg-white/5'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">{c.clientName}</span>
                    <GlassBadge tone={statusTone(c.status)}>{c.status}</GlassBadge>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] opacity-65">
                    <span>{c.provider}</span>
                    <span>•</span>
                    <Clock className="h-3 w-3" />
                    <span>{c.durationSec}s</span>
                  </div>
                </button>
              ))
            )}
          </GlassCard>

          <GlassCard className="space-y-4 p-5 lg:col-span-2">
            {!selectedCall ? (
              <div className="py-12 text-center text-sm opacity-65">
                Select a call to view its recording, live transcript, and AI summary.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-base font-semibold">{selectedCall.clientName}</div>
                    <div className="text-xs opacity-65">
                      {selectedCall.clientPhone} · {selectedCall.provider} · {selectedCall.durationSec}s
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <GlassBadge tone={statusTone(selectedCall.sentiment)}>{selectedCall.sentiment}</GlassBadge>
                    {onAddCalendarCallback && (
                      <GlassButton
                        variant="secondary"
                        onClick={() => {
                          onAddCalendarCallback({
                            clientId: selectedCall.clientId,
                            clientName: selectedCall.clientName,
                            clientPhone: selectedCall.clientPhone,
                            notes: selectedCall.nextAction || selectedCall.summary || 'AI-booked callback',
                          });
                          showNotice('ok', `Added callback for ${selectedCall.clientName} to Calendar & Tasks!`);
                        }}
                      >
                        <Clock className="h-3.5 w-3.5" />
                        Add to Calendar
                      </GlassButton>
                    )}
                    {onSyncCallToCrm && (
                      <GlassButton
                        variant="secondary"
                        onClick={() => {
                          onSyncCallToCrm({
                            clientId: selectedCall.clientId,
                            clientName: selectedCall.clientName,
                            clientPhone: selectedCall.clientPhone,
                            summary: selectedCall.summary || 'AI call completed.',
                            sentiment: selectedCall.sentiment,
                            durationSec: selectedCall.durationSec,
                            nextAction: selectedCall.nextAction,
                            transcript: selectedCall.transcript,
                          });
                          showNotice('ok', `Synced call summary to CRM for ${selectedCall.clientName}.`);
                        }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Sync to CRM
                      </GlassButton>
                    )}
                    <GlassButton
                      variant="secondary"
                      onClick={() => void handleResummarize(selectedCall.id)}
                      disabled={busy === `sum_${selectedCall.id}`}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Re-summarize
                    </GlassButton>
                  </div>
                </div>

                {selectedCall.provider === 'elevenlabs' && selectedCall.status === 'completed' && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold uppercase tracking-wide opacity-60">
                      Call Recording
                    </div>
                    <audio
                      controls
                      preload="none"
                      src={selectedCall.recordingUrl || `/api/ai-outreach/calls/${selectedCall.id}/audio`}
                      className="w-full"
                    />
                  </div>
                )}

                <div className="rounded-2xl border border-violet-500/25 bg-violet-500/10 p-4">
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-violet-700 dark:text-violet-300">
                    <Bot className="h-4 w-4" /> AI Call Summary
                  </div>
                  <p className="text-sm">{selectedCall.summary || 'Waiting for transcript…'}</p>
                  {selectedCall.nextAction && (
                    <div className="mt-2 text-xs font-medium opacity-80">
                      Next Action: {selectedCall.nextAction}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wide opacity-60">Transcript</div>
                  {selectedCall.transcript.length === 0 ? (
                    <div className="text-xs opacity-65">No transcript lines yet.</div>
                  ) : (
                    <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                      {selectedCall.transcript.map((turn, idx) => (
                        <div
                          key={idx}
                          className={`rounded-xl px-3.5 py-2 text-xs ${
                            turn.role === 'agent'
                              ? 'bg-sky-500/10 text-slate-900 dark:text-white'
                              : 'bg-black/5 text-slate-800 dark:bg-white/10 dark:text-white/90'
                          }`}
                        >
                          <div className="mb-0.5 text-[10px] font-semibold uppercase opacity-60">
                            {turn.role === 'agent' ? 'AI Agent' : 'Client'}
                          </div>
                          {turn.text}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </GlassCard>
        </div>
      )}

      {/* SMS MESSENGER TAB (iMessage / Messenger-style live two-way texting) */}
      {subTab === 'sms' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 min-h-[520px]">
          {/* Conversation Sidebar */}
          <GlassCard className="flex flex-col gap-3 p-4 lg:col-span-4">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold uppercase tracking-wider opacity-65">
                Messages ({smsThreads.length})
              </div>
              <GlassBadge tone="green">Live</GlassBadge>
            </div>

            <select
              defaultValue=""
              onChange={(e) => {
                const chosen = clients.find((c) => c.id === e.target.value);
                if (!chosen) return;
                setSmsName(chosen.name);
                setSmsPhone(chosen.phone || '');
                setActiveSmsPhone(chosen.phone || '');
              }}
              className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
            >
              <option value="">+ Start chat with a CRM client…</option>
              {clients.filter((c) => c.phone).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.phone}
                </option>
              ))}
            </select>

            <div className="flex-1 space-y-1.5 overflow-y-auto max-h-[380px] pr-1">
              {smsThreads.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-black/15 p-6 text-center text-xs opacity-60 dark:border-white/15">
                  No conversations yet. Pick a CRM client above or enter a phone number on the right to start texting.
                </div>
              ) : (
                smsThreads.map((t) => {
                  const selected = activeThread?.phone === t.phone;
                  return (
                    <button
                      key={t.phone}
                      type="button"
                      onClick={() => {
                        setActiveSmsPhone(t.phone);
                        setSmsPhone(t.phone);
                        setSmsName(t.name);
                      }}
                      className={`w-full rounded-2xl border p-3 text-left transition cursor-pointer ${
                        selected
                          ? 'border-emerald-400/50 bg-emerald-500/15'
                          : 'border-black/5 bg-white/40 hover:bg-white/70 dark:border-white/10 dark:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold">{t.name}</span>
                        <span className="shrink-0 text-[10px] opacity-55">
                          {new Date(t.lastAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] opacity-70">{t.lastBody}</div>
                    </button>
                  );
                })
              )}
            </div>
          </GlassCard>

          {/* Active Chat Window */}
          <GlassCard className="flex flex-col p-0 overflow-hidden lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 px-4 py-3 dark:border-white/10">
              <div>
                <div className="text-sm font-bold">
                  {smsName || activeThread?.name || 'New Text Conversation'}
                </div>
                <div className="text-[11px] opacity-60">
                  {smsPhone || activeThread?.phone || 'Enter a phone number below'} · iAgent Smart Messaging
                </div>
              </div>
              <GlassButton
                variant="secondary"
                onClick={() => void refreshAll()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync
              </GlassButton>
            </div>

            {/* Bubbles area */}
            <div className="flex-1 space-y-2.5 overflow-y-auto p-4 max-h-[340px] min-h-[260px]">
              {!activeThread || activeThread.messages.length === 0 ? (
                <div className="flex h-full items-center justify-center py-12 text-xs opacity-60">
                  Start the conversation below — every text is saved to your platform &amp; client history.
                </div>
              ) : (
                activeThread.messages.map((m) => {
                  const out = m.direction === 'outbound';
                  return (
                    <div key={m.id} className={`flex flex-col ${out ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-sm ${
                          out
                            ? 'bg-emerald-500 text-slate-950 font-medium rounded-br-sm'
                            : 'bg-black/10 text-slate-900 dark:bg-white/10 dark:text-white rounded-bl-sm'
                        }`}
                      >
                        {m.body}
                      </div>
                      <span className="mt-1 px-1 text-[10px] opacity-50">
                        {out ? (m.aiGenerated ? 'AI Sent' : 'You') : 'Client'} ·{' '}
                        {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            {/* Composer */}
            <div className="space-y-2 border-t border-black/10 bg-black/5 p-3 dark:border-white/10 dark:bg-white/5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  value={smsName}
                  onChange={(e) => setSmsName(e.target.value)}
                  placeholder="Client name"
                  className="rounded-xl border border-black/10 bg-white/80 px-3 py-1.5 text-xs dark:border-white/15 dark:bg-slate-900/60"
                />
                <input
                  value={smsPhone}
                  onChange={(e) => setSmsPhone(e.target.value)}
                  placeholder="+1 (443) 555-1234"
                  className="rounded-xl border border-black/10 bg-white/80 px-3 py-1.5 text-xs dark:border-white/15 dark:bg-slate-900/60"
                />
              </div>
              <div className="flex items-end gap-2">
                <textarea
                  value={smsDraft}
                  onChange={(e) => setSmsDraft(e.target.value)}
                  rows={2}
                  placeholder="Type a message or click AI Draft…"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendSms();
                    }
                  }}
                  className="flex-1 resize-none rounded-2xl border border-black/10 bg-white/80 px-3.5 py-2 text-xs dark:border-white/15 dark:bg-slate-900/60"
                />
                <GlassButton variant="secondary" onClick={() => void handleDraftSms()} disabled={busy === 'draft_sms'}>
                  <Sparkles className="h-3.5 w-3.5" />
                  AI Draft
                </GlassButton>
                <GlassButton variant="primary" onClick={() => void handleSendSms()} disabled={busy === 'send_sms' || !smsPhone.trim() || !smsDraft.trim()}>
                  <Send className="h-3.5 w-3.5" />
                  Send
                </GlassButton>
              </div>
            </div>
          </GlassCard>
        </div>
      )}

      {/* BRIEFING & ANALYTICS TAB */}
      {subTab === 'briefing' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <GlassCard className="p-4">
              <div className="text-[10px] font-semibold uppercase opacity-60">Completed Calls</div>
              <div className="mt-1 text-2xl font-bold">{analytics?.completedCalls ?? 0}</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-[10px] font-semibold uppercase opacity-60">Total Minutes</div>
              <div className="mt-1 text-2xl font-bold">{analytics?.totalMinutes ?? 0}m</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-[10px] font-semibold uppercase opacity-60">Avg Call Length</div>
              <div className="mt-1 text-2xl font-bold">{analytics?.avgDurationSec ?? 0}s</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-[10px] font-semibold uppercase opacity-60">Positive Sentiment</div>
              <div className="mt-1 text-2xl font-bold text-emerald-500">{analytics?.positiveRate ?? 0}%</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-[10px] font-semibold uppercase opacity-60">SMS Reply Rate</div>
              <div className="mt-1 text-2xl font-bold text-sky-500">{analytics?.replyRate ?? 0}%</div>
            </GlassCard>
          </div>

          <GlassCard className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-sm font-bold">
                  <Bot className="h-4 w-4 text-violet-500" />
                  Daily 8:00 AM Executive Briefing &amp; Auto-Tasks
                </div>
                <div className="text-xs opacity-65">
                  Reads your live calls, pending queue, and SMS activity to prep your workday automatically.
                </div>
              </div>
              <GlassButton variant="primary" onClick={() => void handleRunBriefing()} disabled={busy === 'briefing'}>
                <Sparkles className="h-3.5 w-3.5" />
                {busy === 'briefing' ? 'Analyzing…' : 'Generate Briefing Now'}
              </GlassButton>
            </div>

            {!briefing ? (
              <div className="rounded-xl border border-dashed border-black/15 p-6 text-center text-xs opacity-70 dark:border-white/15">
                No morning briefing generated yet. Click <strong>Generate Briefing Now</strong> to analyze your business and create today&apos;s action list.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-2xl border border-violet-500/25 bg-violet-500/10 p-4 text-sm">
                  <div className="mb-1 text-[11px] font-semibold uppercase opacity-70">
                    Briefing · {briefing.briefingDate}
                  </div>
                  {briefing.summary}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {briefing.highlights.map((h) => (
                    <div key={h} className="rounded-xl border border-black/10 bg-white/45 px-3 py-2 text-xs dark:border-white/10 dark:bg-white/5">
                      • {h}
                    </div>
                  ))}
                </div>
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wide opacity-60">
                    Recommended Auto-Tasks
                  </div>
                  {briefing.suggestedTasks.map((t, idx) => (
                    <div key={idx} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-black/10 bg-white/45 px-3.5 py-2.5 text-xs dark:border-white/10 dark:bg-white/5">
                      <div>
                        <div className="font-semibold">{t.title}</div>
                        <div className="opacity-65">{t.notes}</div>
                      </div>
                      <GlassBadge tone={t.priority === 'high' ? 'red' : t.priority === 'medium' ? 'amber' : 'blue'}>
                        {t.priority}
                      </GlassBadge>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </GlassCard>
        </div>
      )}

      {/* BILLING & WHOP PLANS TAB */}
      {subTab === 'billing' && (
        <div className="space-y-4">
          {billing && (
            <GlassCard className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide opacity-60">Current Cycle</div>
                  <div className="mt-0.5 text-xl font-bold">
                    {billing.planName} Plan{' '}
                    <span className="text-sm font-normal opacity-65">(${billing.priceMonthly}/mo)</span>
                  </div>
                  <div className="mt-1 text-xs opacity-65">
                    {billing.unlimited
                      ? 'Owner Unlimited — usage is tracked for analytics only.'
                      : `${billing.totalRemaining.toLocaleString()} credits remaining · Resets ${new Date(billing.cycleEndsAt).toLocaleDateString()}`}
                  </div>
                </div>
                <GlassBadge tone={billing.unlimited ? 'violet' : billing.limitReached ? 'red' : 'green'}>
                  {billing.unlimited ? 'Owner Unlimited' : billing.limitReached ? 'Limit Reached' : 'Active'}
                </GlassBadge>
              </div>
              {!billing.unlimited && (
                <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-500 to-violet-500 transition-all"
                    style={{
                      width: `${Math.min(100, Math.round((billing.creditsUsed / Math.max(1, billing.monthlyCredits)) * 100))}%`,
                    }}
                  />
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-3 text-[11px] opacity-70">
                <span>AI Outbound Call: <strong>5 credits/min</strong></span>
                <span>•</span>
                <span>AI Call Summary: <strong>1 credit</strong></span>
                <span>•</span>
                <span>AI SMS Draft / Send: <strong>1 credit</strong></span>
              </div>
            </GlassCard>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {plans.map((p) => {
              const isCurrent = billing?.planId === p.id;
              return (
                <GlassCard key={p.id} className={`flex flex-col justify-between p-5 ${isCurrent ? 'ring-2 ring-sky-500/60' : ''}`}>
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-base font-bold">{p.name}</span>
                      <GlassBadge tone={p.id === 'growth' ? 'violet' : 'blue'}>{p.badge}</GlassBadge>
                    </div>
                    <div className="mt-2 flex items-baseline gap-1">
                      <span className="text-3xl font-extrabold">${p.priceMonthly}</span>
                      <span className="text-xs opacity-60">/mo</span>
                    </div>
                    <div className="mt-1 text-xs font-semibold text-sky-600 dark:text-sky-300">
                      {p.monthlyCredits.toLocaleString()} credits · ~{p.estimatedCallMinutes} call mins
                    </div>
                    <ul className="mt-3 space-y-1.5 text-xs opacity-80">
                      {p.features.map((f) => (
                        <li key={f} className="flex items-start gap-1.5">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="mt-4 flex flex-col gap-2">
                    <GlassButton
                      className="w-full"
                      variant={isCurrent ? 'secondary' : 'primary'}
                      onClick={async () => {
                        try {
                          const endpoint = isCurrent
                            ? '/api/billing/stripe/portal'
                            : '/api/billing/stripe/checkout';
                          const res = await fetch(endpoint, {
                            method: 'POST',
                            credentials: 'include',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(isCurrent ? {} : { planId: p.id }),
                          });
                          const data = await res.json().catch(() => ({}));
                          if (res.ok && data.url) {
                            window.location.href = data.url;
                            return;
                          }
                          alert(data.error || 'Stripe checkout is not configured yet.');
                        } catch {
                          alert('Could not start Stripe checkout. Please try again.');
                        }
                      }}
                    >
                      {isCurrent ? 'Manage on Stripe' : 'Pay with Stripe'}
                    </GlassButton>
                    {p.checkoutUrl ? (
                      <a
                        href={p.checkoutUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex w-full items-center justify-center rounded-full border border-amber-400/40 bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25"
                      >
                        {isCurrent ? 'Manage on Whop' : 'Pay with Whop'}
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled
                        title="Add WHOP_PLAN_*_URL in Railway variables to enable Whop checkout"
                        className="inline-flex w-full items-center justify-center rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-white/40 cursor-not-allowed"
                      >
                        Whop (Add Link)
                      </button>
                    )}
                  </div>
                </GlassCard>
              );
            })}
          </div>

          <GlassCard className="p-5">
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide opacity-60">
              One-Time Credit Top-Up Packs (Never Expire)
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {packs.map((pk) => (
                <div
                  key={pk.id}
                  className="flex flex-col gap-3 rounded-xl border border-black/10 bg-white/45 px-4 py-3 dark:border-white/10 dark:bg-white/5"
                >
                  <div>
                    <div className="text-sm font-bold">{pk.name}</div>
                    <div className="text-xs opacity-65">${pk.price} one-time</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await fetch('/api/billing/stripe/checkout', {
                            method: 'POST',
                            credentials: 'include',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ packId: pk.id }),
                          });
                          const data = await res.json().catch(() => ({}));
                          if (res.ok && data.url) {
                            window.location.href = data.url;
                            return;
                          }
                          alert(data.error || 'Stripe checkout is not configured yet.');
                        } catch {
                          alert('Could not start Stripe checkout. Please try again.');
                        }
                      }}
                      className="flex-1 rounded-full bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                    >
                      Stripe
                    </button>
                    {pk.checkoutUrl ? (
                      <a
                        href={pk.checkoutUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-center text-xs font-bold text-amber-300 hover:bg-amber-500/25"
                      >
                        Whop
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled
                        title="Add WHOP_PACK_*_URL in Railway variables to enable Whop checkout"
                        className="flex-1 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/40 cursor-not-allowed"
                      >
                        Whop
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </GlassCard>

          {customers.length > 0 && (
            <GlassCard className="space-y-3 p-5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold uppercase tracking-wide opacity-60">
                  Owner Panel · Subscribed Agents ({customers.length})
                </div>
                <GlassBadge tone="violet">Admin</GlassBadge>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-black/10 opacity-60 dark:border-white/10">
                      <th className="py-2 pr-3">Agent</th>
                      <th className="py-2 pr-3">Plan</th>
                      <th className="py-2 pr-3">Used / Monthly</th>
                      <th className="py-2 pr-3">Remaining</th>
                      <th className="py-2 text-right">Quick Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customers.map((c) => (
                      <tr key={c.userId} className="border-b border-black/5 dark:border-white/5">
                        <td className="py-2 pr-3">
                          <div className="font-semibold">{c.name}</div>
                          <div className="text-[11px] opacity-60">{c.email}</div>
                        </td>
                        <td className="py-2 pr-3">{c.planName}</td>
                        <td className="py-2 pr-3">
                          {c.creditsUsed} / {c.monthlyCredits}
                        </td>
                        <td className="py-2 pr-3 font-semibold">{c.remaining}</td>
                        <td className="py-2 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              onClick={() => void handleAdjustCustomer(c.userId, { addCredits: 250 })}
                              disabled={busy === `cust_${c.userId}`}
                              className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300"
                            >
                              +250
                            </button>
                            <button
                              onClick={() => void handleAdjustCustomer(c.userId, { resetCycle: true })}
                              disabled={busy === `cust_${c.userId}`}
                              className="rounded-lg bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-500/25 dark:text-sky-300"
                            >
                              Reset
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </GlassCard>
          )}
        </div>
      )}

      {/* SETTINGS TAB */}
      {subTab === 'settings' && (
        <GlassCard className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="flex items-center justify-between rounded-xl border border-black/10 bg-white/40 px-4 py-3 text-xs dark:border-white/10 dark:bg-white/5">
              <div>
                <div className="font-semibold">Enable AI Outreach</div>
                <div className="opacity-65">Arms live webhooks & pipeline automation</div>
              </div>
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) => setSettings((s) => ({ ...s, enabled: e.target.checked }))}
              />
            </label>
            <label className="flex items-center justify-between rounded-xl border border-black/10 bg-white/40 px-4 py-3 text-xs dark:border-white/10 dark:bg-white/5">
              <div>
                <div className="font-semibold">Auto-Reply to Inbound SMS</div>
                <div className="opacity-65">Responds naturally via iAgent Intelligence</div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoSmsEnabled}
                onChange={(e) => setSettings((s) => ({ ...s, autoSmsEnabled: e.target.checked }))}
              />
            </label>

            <label className="flex items-center justify-between rounded-xl border border-black/10 bg-white/40 px-4 py-3 text-xs dark:border-white/10 dark:bg-white/5">
              <div>
                <div className="font-semibold">Auto-Dial Queue During Work Hours</div>
                <div className="opacity-65">Background scheduler dials pending leads automatically</div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoDialEnabled}
                onChange={(e) => setSettings((s) => ({ ...s, autoDialEnabled: e.target.checked }))}
              />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold">Start</label>
                <input
                  type="time"
                  value={settings.callingHoursStart}
                  onChange={(e) => setSettings((s) => ({ ...s, callingHoursStart: e.target.value }))}
                  className="w-full rounded-xl border border-black/10 bg-white/70 px-2 py-2 text-xs dark:border-white/15 dark:bg-white/10"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">End</label>
                <input
                  type="time"
                  value={settings.callingHoursEnd}
                  onChange={(e) => setSettings((s) => ({ ...s, callingHoursEnd: e.target.value }))}
                  className="w-full rounded-xl border border-black/10 bg-white/70 px-2 py-2 text-xs dark:border-white/15 dark:bg-white/10"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Timezone</label>
                <select
                  value={settings.timezone}
                  onChange={(e) => setSettings((s) => ({ ...s, timezone: e.target.value }))}
                  className="w-full rounded-xl border border-black/10 bg-white/70 px-2 py-2 text-xs dark:border-white/15 dark:bg-white/10"
                >
                  <option value="America/New_York">ET</option>
                  <option value="America/Chicago">CT</option>
                  <option value="America/Denver">MT</option>
                  <option value="America/Los_Angeles">PT</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">Intelligence Tier</label>
              <select
                value={settings.openaiModel}
                onChange={(e) => setSettings((s) => ({ ...s, openaiModel: e.target.value }))}
                className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
              >
                <option value="gpt-4o-mini">Standard (Fast &amp; Efficient)</option>
                <option value="gpt-4o">Enhanced (Deep Analysis)</option>
                <option value="gpt-4.1-mini">Balanced (Next-Gen)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">AI Agent Display Name</label>
              <input
                value={settings.agentName}
                onChange={(e) => setSettings((s) => ({ ...s, agentName: e.target.value }))}
                className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">Voice Profile ID</label>
              <input
                value={settings.elevenlabsAgentId}
                onChange={(e) => setSettings((s) => ({ ...s, elevenlabsAgentId: e.target.value }))}
                placeholder="agent_..."
                className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Assigned Line ID</label>
              <input
                value={settings.elevenlabsPhoneNumberId}
                onChange={(e) => setSettings((s) => ({ ...s, elevenlabsPhoneNumberId: e.target.value }))}
                placeholder="phnum_..."
                className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">Assigned Calling Number</label>
              <input
                value={settings.twilioFromNumber}
                onChange={(e) => setSettings((s) => ({ ...s, twilioFromNumber: e.target.value }))}
                placeholder="+1..."
                className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold">Daily Call Cap</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={settings.maxDailyCalls}
                  onChange={(e) => setSettings((s) => ({ ...s, maxDailyCalls: Number(e.target.value) || 25 }))}
                  className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Max Attempts</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={settings.maxAttemptsPerLead}
                  onChange={(e) => setSettings((s) => ({ ...s, maxAttemptsPerLead: Number(e.target.value) || 3 }))}
                  className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">AI Persona & Compliance Guardrails</label>
            <textarea
              rows={3}
              value={settings.agentPersona}
              onChange={(e) => setSettings((s) => ({ ...s, agentPersona: e.target.value }))}
              className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">First-Touch SMS Template</label>
            <textarea
              rows={2}
              value={settings.smsTemplateFirstTouch}
              onChange={(e) => setSettings((s) => ({ ...s, smsTemplateFirstTouch: e.target.value }))}
              className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
            />
          </div>

          {/* Unified Voice Engine & Live Voice Picker Widget */}
          <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/5 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Volume2 className="h-4 w-4 text-emerald-400" />
                <div>
                  <div className="text-xs font-bold">iAgent Voice Engine &amp; Live Voice Picker</div>
                  <div className="text-[11px] opacity-65">
                    Pick Standard or Flagship HD, preview audio live, and save to switch outbound calls automatically.
                  </div>
                </div>
              </div>
              <GlassBadge tone={settings.voiceEngine === 'hd' ? 'violet' : 'green'}>
                {settings.voiceEngine === 'hd' ? 'Flagship HD · 10 cr/min' : 'Standard · 5 cr/min'}
              </GlassBadge>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setSettings((s) => ({ ...s, voiceEngine: 'standard' }))}
                className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
                  (settings.voiceEngine || 'standard') === 'standard'
                    ? 'border-emerald-400 bg-emerald-500/15'
                    : 'border-black/10 bg-white/40 hover:bg-white/70 dark:border-white/10 dark:bg-white/5'
                }`}
              >
                <div className="text-xs font-bold">iAgent Voice Standard</div>
                <div className="mt-0.5 text-[11px] opacity-70">Natural, reliable, best value · 5 credits/min</div>
              </button>
              <button
                type="button"
                onClick={() => setSettings((s) => ({ ...s, voiceEngine: 'hd' }))}
                className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
                  settings.voiceEngine === 'hd'
                    ? 'border-violet-400 bg-violet-500/15'
                    : 'border-black/10 bg-white/40 hover:bg-white/70 dark:border-white/10 dark:bg-white/5'
                }`}
              >
                <div className="text-xs font-bold">iAgent Voice HD (Flagship)</div>
                <div className="mt-0.5 text-[11px] opacity-70">Ultra-human tone &amp; pause handling · 10 credits/min</div>
              </button>
            </div>

            {settings.voiceEngine === 'hd' ? (
              <div className="space-y-3 border-t border-white/10 pt-3">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div className="flex-1 min-w-[200px]">
                    <label className="mb-1 block text-[11px] font-semibold opacity-70">Flagship HD Voice</label>
                    <select
                      value={settings.hdVoice || 'marin'}
                      onChange={(e) => setSettings((s) => ({ ...s, hdVoice: e.target.value }))}
                      className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
                    >
                      <option value="marin">Marin — Warm, Natural (Female)</option>
                      <option value="coral">Coral — Bright, Friendly (Female)</option>
                      <option value="shimmer">Shimmer — Soft, Calm (Female)</option>
                      <option value="sage">Sage — Poised, Clear (Neutral)</option>
                      <option value="cedar">Cedar — Smooth, Confident (Male)</option>
                      <option value="ash">Ash — Relaxed, Authentic (Male)</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <GlassButton
                      variant="secondary"
                      onClick={() => {
                        if (previewAudio) previewAudio.pause();
                        const audio = new Audio(`/api/ai-outreach/hd-voice/preview?voice=${encodeURIComponent(settings.hdVoice || 'marin')}&t=${Date.now()}`);
                        setPreviewAudio(audio);
                        void audio.play().catch(() => showNotice('err', 'Could not play HD voice preview.'));
                      }}
                    >
                      <Play className="h-3.5 w-3.5" />
                      Preview HD Voice
                    </GlassButton>
                    <GlassButton
                      variant="primary"
                      onClick={() => void handleSaveSettings()}
                      disabled={busy === 'save'}
                    >
                      {busy === 'save' ? 'Saving…' : 'Activate HD Live'}
                    </GlassButton>
                  </div>
                </div>
                <div className="text-[11px] text-emerald-300/85">
                  Once saved, outbound calls automatically route through your Flagship HD voice engine.
                </div>
              </div>
            ) : (
              <div className="space-y-3 border-t border-white/10 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold opacity-70">Standard Voice &amp; Inflection Tuning</div>
                  <div className="flex items-center gap-2">
                    <GlassButton
                      variant="secondary"
                      disabled={!settings.elevenlabsVoiceId || !voices.find((v) => v.id === settings.elevenlabsVoiceId)?.previewUrl}
                      onClick={() => {
                        const url = voices.find((v) => v.id === settings.elevenlabsVoiceId)?.previewUrl;
                        if (!url) return;
                        if (previewAudio) previewAudio.pause();
                        const audio = new Audio(url);
                        setPreviewAudio(audio);
                        void audio.play();
                      }}
                    >
                      <Play className="h-3.5 w-3.5" />
                      Preview Voice
                    </GlassButton>
                    <GlassButton
                      variant="secondary"
                      onClick={() => void handleApplyVoice()}
                      disabled={busy === 'voice' || !settings.elevenlabsVoiceId}
                    >
                      {busy === 'voice' ? 'Applying…' : 'Apply Voice Live'}
                    </GlassButton>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold opacity-70">Voice</label>
                    <select
                      value={settings.elevenlabsVoiceId}
                      onChange={(e) => setSettings((s) => ({ ...s, elevenlabsVoiceId: e.target.value }))}
                      className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
                    >
                      <option value="">Select a voice…</option>
                      {voices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} {v.gender ? `(${v.gender})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold opacity-70">
                      Speed: {voiceSpeed.toFixed(2)}x
                    </label>
                    <input
                      type="range"
                      min={0.8}
                      max={1.1}
                      step={0.01}
                      value={voiceSpeed}
                      onChange={(e) => setVoiceSpeed(Number(e.target.value))}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold opacity-70">
                      Stability: {voiceStability.toFixed(2)} (lower = more expressive)
                    </label>
                    <input
                      type="range"
                      min={0.3}
                      max={0.8}
                      step={0.02}
                      value={voiceStability}
                      onChange={(e) => setVoiceStability(Number(e.target.value))}
                      className="w-full"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Live Dedicated Calling Line Search & Request Form */}
          <div className="space-y-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold">Dedicated Calling Line Finder (Live)</div>
                <div className="text-[11px] opacity-65">
                  Search available US Voice + SMS numbers by area code and claim directly onto your profile.
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  value={areaCode}
                  onChange={(e) => setAreaCode(e.target.value.replace(/\D/g, '').slice(0, 3))}
                  placeholder="443"
                  className="w-20 rounded-xl border border-black/10 bg-white/70 px-3 py-1.5 text-xs font-semibold dark:border-white/15 dark:bg-white/10"
                />
                <GlassButton
                  variant="secondary"
                  disabled={searchingNumbers || areaCode.length !== 3}
                  onClick={async () => {
                    setSearchingNumbers(true);
                    try {
                      const r = await api<{
                        numbers: Array<{ phoneNumber: string; friendlyName: string; locality: string; region: string }>;
                      }>(`/api/ai-outreach/phone-numbers/search?areaCode=${areaCode}`);
                      setAvailableNumbers(r.numbers || []);
                      showNotice('ok', `Found ${r.numbers?.length || 0} available line(s) for (${areaCode}).`);
                    } catch (err) {
                      showNotice('err', err instanceof Error ? err.message : 'Search failed.');
                    } finally {
                      setSearchingNumbers(false);
                    }
                  }}
                >
                  {searchingNumbers ? 'Searching…' : 'Search Numbers'}
                </GlassButton>
              </div>
            </div>

            {availableNumbers.length > 0 && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {availableNumbers.map((n) => (
                  <div
                    key={n.phoneNumber}
                    className="flex items-center justify-between rounded-xl border border-black/10 bg-white/60 px-3 py-2 text-xs dark:border-white/10 dark:bg-white/5"
                  >
                    <div>
                      <div className="font-bold">{n.friendlyName}</div>
                      <div className="text-[10.5px] opacity-65">
                        {n.locality ? `${n.locality}, ` : ''}{n.region}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy === `prov_${n.phoneNumber}`}
                      onClick={async () => {
                        if (!window.confirm(`Provision ${n.friendlyName} onto your account? (~$1.15/mo)`)) return;
                        setBusy(`prov_${n.phoneNumber}`);
                        try {
                          await api('/api/ai-outreach/phone-numbers/provision', {
                            method: 'POST',
                            body: JSON.stringify({ phoneNumber: n.phoneNumber }),
                          });
                          showNotice('ok', `Line ${n.friendlyName} provisioned & linked!`);
                          await refreshAll();
                        } catch (err) {
                          showNotice('err', err instanceof Error ? err.message : 'Provisioning failed.');
                        } finally {
                          setBusy(null);
                        }
                      }}
                      className="rounded-full bg-emerald-500 px-3 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                      {busy === `prov_${n.phoneNumber}` ? 'Claiming…' : 'Claim Line'}
                    </button>
                  </div>
                ))}
              </div>
            )}

          </div>

          {phoneRequests.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-violet-500/25 bg-violet-500/5 p-4">
              <div className="text-xs font-bold">Owner Provisioning Queue ({phoneRequests.length})</div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-black/10 opacity-60 dark:border-white/10">
                      <th className="py-1.5 pr-3">Agent / Business</th>
                      <th className="py-1.5 pr-3">Area Code</th>
                      <th className="py-1.5 pr-3">Status</th>
                      <th className="py-1.5 text-right">Assign Number</th>
                    </tr>
                  </thead>
                  <tbody>
                    {phoneRequests.map((req) => (
                      <tr key={req.id} className="border-b border-black/5 dark:border-white/5">
                        <td className="py-2 pr-3">
                          <div className="font-semibold">{req.user_name || req.user_email}</div>
                          <div className="text-[11px] opacity-60">{req.business_name || req.user_email}</div>
                        </td>
                        <td className="py-2 pr-3 font-semibold">({req.preferred_area_code})</td>
                        <td className="py-2 pr-3">
                          <GlassBadge tone={req.status === 'provisioned' ? 'green' : 'amber'}>
                            {req.status}
                          </GlassBadge>
                        </td>
                        <td className="py-2 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              value={assignInputs[req.id] ?? req.assigned_number ?? ''}
                              onChange={(e) => setAssignInputs((m) => ({ ...m, [req.id]: e.target.value }))}
                              placeholder="+14435551234"
                              className="w-32 rounded-lg border border-black/10 bg-white/70 px-2 py-1 text-[11px] dark:border-white/15 dark:bg-white/10"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                const num = (assignInputs[req.id] ?? req.assigned_number ?? '').trim();
                                if (!num) return;
                                try {
                                  await api('/api/ai-outreach/admin/assign-phone', {
                                    method: 'POST',
                                    body: JSON.stringify({ requestId: req.id, userId: req.user_id, phoneNumber: num }),
                                  });
                                  showNotice('ok', `Assigned ${num} to ${req.user_name || req.user_email}!`);
                                  await refreshAll();
                                } catch (err) {
                                  showNotice('err', err instanceof Error ? err.message : 'Assign failed.');
                                }
                              }}
                              className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400"
                            >
                              Assign
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <GlassButton variant="primary" onClick={() => void handleSaveSettings()} disabled={busy === 'save'}>
              {busy === 'save' ? 'Saving…' : 'Save AI Settings'}
            </GlassButton>
          </div>
        </GlassCard>
      )}
    </div>
  );
};
