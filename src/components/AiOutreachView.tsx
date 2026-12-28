import { AiPermissions } from './AiPermissions';
import { useScrollResetOnChange } from '../hooks/useScrollReset';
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
  billingOnly?: boolean;
  clients: CrmClient[];
  ownerName: string;
  onOpenAffiliates?: () => void;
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
  green: 'pill-ok',
  amber: 'pill-depends',
  red: 'pill-decline',
  blue: 'pill-neutral',
  violet: 'pill-neutral',
};

const GlassBadge: React.FC<{ tone?: string; children: React.ReactNode }> = ({
  tone = 'blue',
  children,
}) => (
  <span
    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-medium ${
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
    className={`inline-flex items-center justify-center gap-1.5 rounded-full px-4 h-9 text-[13px] font-medium transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
      variant === 'primary' ? 'primary-glass-btn' : 'glass-btn'
    } ${className}`}
  />
);

const SectionHeader: React.FC<{ title: string; subtitle: string }> = ({ title, subtitle }) => (
  <div>
    <h1 className="type-large-title">{title}</h1>
    <p className="mt-1.5 max-w-2xl text-[14px] text-[var(--text-secondary)] leading-relaxed">{subtitle}</p>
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
  isFree?: boolean;
  tierOverride?: string | null;
  unlimited: boolean;
  monthlyCredits: number;
  creditsUsed: number;
  monthlyRemaining: number;
  addonCredits: number;
  totalRemaining: number;
  cycleEndsAt: string;
  limitReached: boolean;
  limits?: { crmContacts: number; kanbanContacts: number } | null;
  subscriptionProvider?: 'stripe' | 'whop';
  topUpProvider?: 'stripe';
  affiliateOptedIn?: boolean;
  affiliateStatus?: 'not_opted_in' | 'active' | 'suspended';
  hasActiveStripeSubscription?: boolean;
  hasActiveWhopMembership?: boolean;
  hasSplitSetup?: boolean;
  stripeCancelAtPeriodEnd?: boolean;
  migration?: {
    status: string;
    targetPlanId: string;
    effectiveAt?: string | null;
    blocker?: string;
  };
  whopPayoutsUrl?: string;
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

export const AiOutreachView: React.FC<AiOutreachViewProps> = ({ billingOnly = false, clients, onOpenAffiliates, onSyncCallToCrm, onAddCalendarCallback }) => {
  const [subTab, setSubTab] = useState<SubTab>('queue');
  useScrollResetOnChange(subTab);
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

  const [payments, setPayments] = useState<Array<{ id: string; date: number; amount: number; currency: string; status: string; description: string; url?: string }>>([]);
  const [historyError, setHistoryError] = useState('');
  const refreshAll = async () => {
    setLoading(true);
    try {
      if (billingOnly) {
        const result = await api<{ billing?: BillingState; plans?: BillingPlan[]; packs?: CreditPack[] }>('/api/billing/me');
        try {
          const history = await api<{ payments?: typeof payments }>('/api/billing/history');
          setPayments(Array.isArray(history?.payments) ? history.payments : []);
        } catch (error) {
          setHistoryError(error instanceof Error ? error.message : 'Could not load payment history');
        }
        setBilling(result?.billing ?? null);
        setPlans(Array.isArray(result?.plans) ? result.plans : []);
        setPacks(Array.isArray(result?.packs) ? result.packs : []);
        return;
      }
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
      {billingOnly && (
        <GlassCard className="p-5 space-y-3.5">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">Payments, invoices &amp; receipts</h2>
            <p className="text-[13px] text-[var(--text-secondary)] mt-1 leading-relaxed">
              Stripe subscriptions and credit top-ups appear below. Manage your Whop subscription and view Whop receipts in your Whop account.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
            <button
              type="button"
              className="glass-btn rounded-full px-4 min-h-[44px] sm:min-h-0 sm:py-2 text-[13px] font-medium cursor-pointer"
              onClick={async () => {
                try {
                  const r = await api<{ url: string }>('/api/billing/stripe/portal', { method: 'POST' });
                  window.location.assign(r.url);
                } catch (e) {
                  setHistoryError(e instanceof Error ? e.message : 'Could not open billing');
                }
              }}
            >
              Manage / cancel Stripe subscription
            </button>
            <a
              href="https://whop.com/orders/"
              target="_blank"
              rel="noreferrer"
              className="glass-btn rounded-full px-4 min-h-[44px] sm:min-h-0 sm:py-2 text-[13px] font-medium inline-flex items-center justify-center gap-1"
            >
              Manage Whop &amp; receipts ↗
            </a>
          </div>
          {historyError && (
            <p role="alert" className="text-[13px] text-[var(--status-danger)]">
              {historyError}
            </p>
          )}
          {payments.length === 0 && !historyError && (
            <p className="text-[13px] text-[var(--text-muted)]">No Stripe payments found yet.</p>
          )}
          {payments.map((p) => (
            <div
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--divider)] pt-3 text-[13px]"
            >
              <div className="min-w-0">
                <p className="font-medium text-[var(--text-primary)]">{p.description}</p>
                <p className="text-[12px] text-[var(--text-muted)] tabular-nums">
                  {new Date(p.date * 1000).toLocaleDateString()} · {p.amount.toFixed(2)} {p.currency.toUpperCase()} · {p.status}
                </p>
              </div>
              {p.url && (
                <a
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[var(--accent)] font-medium hover:underline min-h-[44px] inline-flex items-center"
                >
                  Receipt ↗
                </a>
              )}
            </div>
          ))}
        </GlassCard>
      )}

      {!billingOnly && <>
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
          role="status"
          className={`flex items-center gap-2 rounded-[14px] px-4 py-2.5 text-[13px] font-medium ${
            notice.type === 'ok' ? 'pill-ok' : 'pill-decline'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {activeCall && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-4 py-3 text-[13.5px]">
          <div className="flex items-center gap-3">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--status-ok)] opacity-60" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[var(--status-ok)]" />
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

      {/* Provider readiness strip */}
      <div className="list-group grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--divider)]">
        <div className="flex items-center justify-between px-5 py-4 border-t-0">
          <div className="flex items-center gap-3">
            <Sparkles className="h-4 w-4 text-[var(--text-secondary)]" />
            <div>
              <div className="text-[13.5px] font-medium text-[var(--text-primary)]">iAgent Intelligence</div>
              <div className="text-[12px] text-[var(--text-muted)]">Summaries &amp; SMS brain</div>
            </div>
          </div>
          <GlassBadge tone={providers.openai ? 'green' : 'amber'}>
            {providers.openai ? 'Connected' : 'Simulation'}
          </GlassBadge>
        </div>
        <div className="flex items-center justify-between px-5 py-4 border-t-0">
          <div className="flex items-center gap-3">
            <Volume2 className="h-4 w-4 text-[var(--text-secondary)]" />
            <div>
              <div className="text-[13.5px] font-medium text-[var(--text-primary)]">iAgent Voice Engine</div>
              <div className="text-[12px] text-[var(--text-muted)]">Real-time outbound AI</div>
            </div>
          </div>
          <GlassBadge tone={providers.elevenlabs ? 'green' : 'amber'}>
            {providers.elevenlabs ? 'Connected' : 'Simulation'}
          </GlassBadge>
        </div>
        <div className="flex items-center justify-between px-5 py-4 border-t-0">
          <div className="flex items-center gap-3">
            <MessageSquare className="h-4 w-4 text-[var(--text-secondary)]" />
            <div>
              <div className="text-[13.5px] font-medium text-[var(--text-primary)]">Smart Messaging</div>
              <div className="text-[12px] text-[var(--text-muted)]">Two-way texting</div>
            </div>
          </div>
          <GlassBadge tone={providers.twilio ? 'green' : 'amber'}>
            {providers.twilio ? 'Connected' : 'Simulation'}
          </GlassBadge>
        </div>
      </div>

      {/* Live Credits & Minutes Strip */}
      <GlassCard className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-6 gap-y-3 flex-1 min-w-0">
            <div>
              <div className="text-[12px] font-medium text-[var(--text-muted)]">Plan credits</div>
              <div className="text-[15px] font-semibold tabular-nums mt-0.5">
                {billing?.unlimited
                  ? 'Unlimited'
                  : billing
                  ? `${billing.totalRemaining.toLocaleString()} left`
                  : 'Loading…'}
              </div>
            </div>
            <div>
              <div className="text-[12px] font-medium text-[var(--text-muted)]">Minutes used</div>
              <div className="text-[15px] font-semibold tabular-nums mt-0.5">{liveUsage.totalMinutes.toFixed(1)} min</div>
            </div>
            <div>
              <div className="text-[12px] font-medium text-[var(--text-muted)]">Calls logged</div>
              <div className="text-[15px] font-semibold tabular-nums mt-0.5">{liveUsage.totalCalls}</div>
            </div>
            <div>
              <div className="text-[12px] font-medium text-[var(--text-muted)]">SMS sent</div>
              <div className="text-[15px] font-semibold tabular-nums mt-0.5">{liveUsage.outboundSms}</div>
            </div>
            <div>
              <div className="text-[12px] font-medium text-[var(--text-muted)]">Credits burned</div>
              <div className="text-[15px] font-semibold tabular-nums mt-0.5">{liveUsage.estCreditsUsed}</div>
            </div>
            <div>
              <div className="text-[12px] font-medium text-[var(--text-muted)]">Line balance</div>
              <div className="text-[15px] font-semibold tabular-nums mt-0.5">
                {twilioBalance.balance !== null
                  ? `$${twilioBalance.balance.toFixed(2)} ${twilioBalance.currency}`
                  : '—'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {billing && !billing.unlimited && billing.limitReached && (
              <GlassBadge tone="red">Add credits</GlassBadge>
            )}
            <GlassButton variant="secondary" onClick={() => { window.dispatchEvent(new CustomEvent('open-billing')); }}>
              <Sparkles className="h-3.5 w-3.5" />
              Plans &amp; top-up
            </GlassButton>
          </div>
        </div>
        {billing && !billing.unlimited && (
          <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-fill-hover)]">
            <div
              className="h-full rounded-full transition-all"
              style={{
                background: 'var(--accent)',
                width: `${Math.min(100, Math.round((billing.creditsUsed / Math.max(1, billing.monthlyCredits)) * 100))}%`,
              }}
            />
          </div>
        )}
      </GlassCard>

      {/* Sub-navigation */}
      <div className="flex items-center gap-1 rounded-[14px] p-1 bg-[var(--bg-fill)] overflow-x-auto max-w-full">
        {(
          [
            { id: 'queue', label: `Queue (${queue.length})`, icon: PhoneCall },
            { id: 'calls', label: `Calls (${calls.length})`, icon: Phone },
            { id: 'sms', label: `SMS (${messages.length})`, icon: MessageSquare },
            { id: 'briefing', label: 'Briefing', icon: Bot },

            { id: 'settings', label: 'Settings', icon: Settings },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-[10px] px-3.5 h-9 text-[13px] font-medium whitespace-nowrap transition-all cursor-pointer ${
                active
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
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
              <label className="mb-1 block text-[12px] font-semibold uppercase tracking-wide opacity-65">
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
                className="glass-input !py-2 !text-[13px]"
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
              <label className="mb-1 block text-[12px] font-semibold uppercase tracking-wide opacity-65">
                Quick Test Call — Name
              </label>
              <input
                value={testCallName}
                onChange={(e) => setTestCallName(e.target.value)}
                placeholder="Julylan"
                className="glass-input !py-2 !text-[13px]"
              />
            </div>
            <div className="min-w-[180px] flex-1">
              <label className="mb-1 block text-[12px] font-semibold uppercase tracking-wide opacity-65">
                Phone Number to Call
              </label>
              <input
                value={testCallPhone}
                onChange={(e) => setTestCallPhone(e.target.value)}
                placeholder="+14435551234"
                className="glass-input !py-2 !text-[13px]"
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
                className="glass-input !py-2 !text-[13px] !w-auto"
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
            <div className="rounded-[18px] border border-dashed border-[var(--divider)] p-8 text-center text-[13.5px] text-[var(--text-muted)]">
              No leads in the AI Outreach queue yet. Click <strong className="text-[var(--text-primary)]">Sync Column</strong> to pull leads from your
              selected pipeline stage.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--divider)] text-[12px] font-medium text-[var(--text-muted)]">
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
                    <tr key={item.id} className="border-b border-[var(--divider)] last:border-b-0">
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
                            className="rounded-lg bg-[var(--bg-fill)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] disabled:opacity-40 dark:text-[var(--text-primary)]"
                            title="Call now with AI"
                          >
                            <PhoneCall className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() =>
                              void handleQueueStatus(item.id, item.status === 'paused' ? 'pending' : 'paused')
                            }
                            className="rounded-full bg-[var(--status-warn-bg)] p-1.5 text-[var(--status-warn)] hover:opacity-85 transition-opacity cursor-pointer"
                            title={item.status === 'paused' ? 'Resume' : 'Pause'}
                            aria-label={item.status === 'paused' ? 'Resume lead' : 'Pause lead'}
                          >
                            <Pause className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => void handleDeleteQueue(item.id)}
                            className="rounded-full bg-[var(--status-danger-bg)] p-1.5 text-[var(--status-danger)] hover:opacity-85 transition-opacity cursor-pointer"
                            title="Remove"
                            aria-label="Remove lead from queue"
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
                      ? 'border-[var(--glass-border-outer)] bg-[var(--bg-fill)]'
                      : 'border-transparent bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">{c.clientName}</span>
                    <GlassBadge tone={statusTone(c.status)}>{c.status}</GlassBadge>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[12px] opacity-65">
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

                {['elevenlabs', 'iagent_voice_hd'].includes(selectedCall.provider) && selectedCall.status === 'completed' && (
                  <div className="space-y-1">
                    <div className="text-[12px] font-semibold uppercase tracking-wide opacity-60">
                      Call Recording
                    </div>
                    <audio
                      controls
                      preload="none"
                      src={`/api/ai-outreach/calls/${selectedCall.id}/audio`}
                      className="w-full"
                    />
                    <a href={`/api/ai-outreach/calls/${selectedCall.id}/audio?download=1`} download className="text-xs underline">Download recording</a>
                    <p className="text-xs opacity-65">Obtain required recording consent before calling. Recordings remain with the voice provider under its retention policy; download a copy before provider expiry.</p>
                  </div>
                )}

                <div className="rounded-2xl border border-[var(--glass-border-outer)] bg-[var(--bg-fill)] p-4">
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] dark:text-[var(--text-primary)]">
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
                          className={`rounded-[14px] px-3.5 py-2.5 text-[13px] leading-relaxed ${
                            turn.role === 'agent'
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                              : 'bg-[var(--bg-fill)] text-[var(--text-primary)] border border-[var(--divider)]'
                          }`}
                        >
                          <div className="mb-0.5 text-[11.5px] font-medium opacity-70">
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
        <GlassCard className="grid grid-cols-1 lg:grid-cols-12 overflow-hidden p-0 min-h-[540px]">
          {/* Conversation Sidebar */}
          <div className="flex flex-col border-b lg:border-b-0 lg:border-r border-[var(--divider)] lg:col-span-4 min-h-0">
            <div className="p-4 border-b border-[var(--divider)] space-y-3 shrink-0">
              <div className="flex items-center justify-between">
                <div className="text-[14px] font-semibold text-[var(--text-primary)]">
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
                className="glass-input !py-2 !text-[13px]"
              >
                <option value="">+ Start chat with a CRM client…</option>
                {clients.filter((c) => c.phone).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.phone}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 overflow-y-auto max-h-[380px] lg:max-h-[460px] divide-y divide-[var(--divider)]">
              {smsThreads.length === 0 ? (
                <div className="p-6 text-center text-[13px] text-[var(--text-muted)]">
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
                      className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer relative ${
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
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">{t.name}</span>
                        <span className="shrink-0 text-[12px] text-[var(--text-muted)] tabular-nums">
                          {new Date(t.lastAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[12.5px] text-[var(--text-secondary)]">{t.lastBody}</div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Active Chat Window */}
          <div className="flex flex-col overflow-hidden lg:col-span-8 min-h-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--divider)] px-4 sm:px-5 py-3.5 shrink-0">
              <div className="min-w-0">
                <div className="text-[15px] font-semibold text-[var(--text-primary)] truncate">
                  {smsName || activeThread?.name || 'New Text Conversation'}
                </div>
                <div className="text-[12.5px] text-[var(--text-muted)] truncate">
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
            <div className="flex-1 space-y-3 overflow-y-auto px-4 sm:px-5 py-4 max-h-[360px] min-h-[260px]">
              {!activeThread || activeThread.messages.length === 0 ? (
                <div className="flex h-full items-center justify-center py-12 text-[13px] text-[var(--text-muted)] text-center">
                  Start the conversation below — every text is saved to your platform &amp; client history.
                </div>
              ) : (
                activeThread.messages.map((m) => {
                  const out = m.direction === 'outbound';
                  return (
                    <div key={m.id} className={`flex flex-col ${out ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`max-w-[82%] sm:max-w-[74%] px-4 py-2.5 text-[13.5px] leading-relaxed ${
                          out
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)] rounded-[18px] rounded-br-[6px]'
                            : 'bg-[var(--bg-fill)] text-[var(--text-primary)] border border-[var(--divider)] rounded-[18px] rounded-bl-[6px]'
                        }`}
                      >
                        {m.body}
                      </div>
                      <span className="mt-1 px-1 text-[11.5px] text-[var(--text-muted)] tabular-nums">
                        {out ? (m.aiGenerated ? 'AI Sent' : 'You') : 'Client'} ·{' '}
                        {new Date(m.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            {/* Composer */}
            <div className="space-y-2.5 border-t border-[var(--divider)] bg-[var(--glass-bg-subtle)] p-3.5 sm:p-4 shrink-0">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  value={smsName}
                  onChange={(e) => setSmsName(e.target.value)}
                  placeholder="Client name"
                  className="glass-input !py-2 !text-[13px]"
                />
                <input
                  value={smsPhone}
                  onChange={(e) => setSmsPhone(e.target.value)}
                  placeholder="+1 (443) 555-1234"
                  className="glass-input !py-2 !text-[13px]"
                />
              </div>
              <div className="flex flex-wrap sm:flex-nowrap items-end gap-2">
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
                  className="glass-input flex-1 min-w-[200px] resize-none !rounded-[16px] !py-2.5 !text-[13px]"
                />
                <div className="flex items-center gap-2 w-full sm:w-auto justify-end shrink-0">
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
            </div>
          </div>
        </GlassCard>
      )}

      {/* BRIEFING & ANALYTICS TAB */}
      {subTab === 'briefing' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <GlassCard className="p-4">
              <div className="text-[12px] font-semibold uppercase opacity-60">Completed Calls</div>
              <div className="mt-1 text-2xl font-bold">{analytics?.completedCalls ?? 0}</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-[12px] font-semibold uppercase opacity-60">Total Minutes</div>
              <div className="mt-1 text-2xl font-bold">{analytics?.totalMinutes ?? 0}m</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-[12px] font-semibold uppercase opacity-60">Avg Call Length</div>
              <div className="mt-1 text-2xl font-bold">{analytics?.avgDurationSec ?? 0}s</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-[12px] font-medium text-[var(--text-muted)]">Positive Sentiment</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--status-ok)]">{analytics?.positiveRate ?? 0}%</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-[12px] font-semibold uppercase opacity-60">SMS Reply Rate</div>
              <div className="mt-1 text-2xl font-bold text-[var(--text-secondary)]">{analytics?.replyRate ?? 0}%</div>
            </GlassCard>
          </div>

          <GlassCard className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-sm font-bold">
                  <Bot className="h-4 w-4 text-[var(--text-secondary)]" />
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
              <div className="rounded-[16px] border border-dashed border-[var(--divider)] p-6 text-center text-[13px] text-[var(--text-muted)]">
                No morning briefing generated yet. Click <strong className="text-[var(--text-primary)]">Generate Briefing Now</strong> to analyze your business and create today&apos;s action list.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-2xl border border-[var(--glass-border-outer)] bg-[var(--bg-fill)] p-4 text-sm">
                  <div className="mb-1 text-[12px] font-semibold uppercase opacity-70">
                    Briefing · {briefing.briefingDate}
                  </div>
                  {briefing.summary}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {briefing.highlights.map((h) => (
                    <div key={h} className="rounded-xl border border-[var(--divider)] bg-[var(--bg-fill)] px-3.5 py-2.5 text-[13px]">
                      • {h}
                    </div>
                  ))}
                </div>
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wide opacity-60">
                    Recommended Auto-Tasks
                  </div>
                  {briefing.suggestedTasks.map((t, idx) => (
                    <div key={idx} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--divider)] bg-[var(--bg-fill)] px-3.5 py-2.5 text-[13px]">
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

      {/* BILLING & PLANS TAB */}
      </>}
      {billingOnly && (() => {
        const isAffiliateBilling = billing?.affiliateOptedIn === true || billing?.subscriptionProvider === 'whop';
        return (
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
                      : billing.isFree
                        ? `Up to ${billing.limits?.crmContacts ?? 150} CRM & Kanban contacts · Upgrade anytime for Gmail, Calendar booking, Copilot, AI Outreach, and campaigns.`
                        : `${billing.totalRemaining.toLocaleString()} credits remaining · Resets ${new Date(billing.cycleEndsAt).toLocaleDateString()}`}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <GlassBadge tone={isAffiliateBilling ? 'green' : 'blue'}>
                    {isAffiliateBilling ? 'Affiliate · Subscriptions via Whop' : 'Subscriptions via Stripe'}
                  </GlassBadge>
                  <GlassBadge tone={billing.unlimited ? 'violet' : billing.isFree ? 'blue' : billing.limitReached ? 'red' : 'green'}>
                    {billing.unlimited ? 'Owner Unlimited' : billing.isFree ? 'Free' : billing.limitReached ? 'Limit Reached' : 'Active'}
                  </GlassBadge>
                </div>
              </div>
              {!billing.unlimited && (
                <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-fill-hover)]">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      background: 'var(--accent)',
                      width: `${Math.min(100, Math.round((billing.creditsUsed / Math.max(1, billing.monthlyCredits)) * 100))}%`,
                    }}
                  />
                </div>
              )}
              <div className="mt-3.5 flex flex-wrap gap-3 text-[12.5px] text-[var(--text-muted)]">
                <span>AI call: <strong className="text-[var(--text-primary)] font-medium">5 credits/min</strong></span>
                <span>·</span>
                <span>Summary: <strong className="text-[var(--text-primary)] font-medium">1 credit</strong></span>
                <span>·</span>
                <span>SMS draft / send: <strong className="text-[var(--text-primary)] font-medium">1 credit</strong></span>
              </div>
            </GlassCard>
          )}

          {isAffiliateBilling && billing?.hasSplitSetup && (
            <GlassCard className="p-4 border border-[var(--status-warn-border,rgba(245,158,11,0.35))] bg-[var(--status-warn-bg,rgba(245,158,11,0.08))]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                    {billing.stripeCancelAtPeriodEnd
                      ? 'Stripe cancellation scheduled — finish switching to Whop'
                      : 'Complete your move from Stripe to Whop'}
                  </p>
                  <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
                    {billing.stripeCancelAtPeriodEnd && billing.cycleEndsAt
                      ? `Your Stripe plan and credits stay active through ${new Date(billing.cycleEndsAt).toLocaleDateString()}. Pick your Whop plan below — Stripe will not double-charge you.`
                      : 'Affiliate subscriptions run on Whop. Once your Whop plan activates, your Stripe subscription cancels automatically so you are never double-charged.'}
                  </p>
                </div>
                {onOpenAffiliates && (
                  <GlassButton variant="secondary" onClick={onOpenAffiliates}>
                    View migration
                  </GlassButton>
                )}
              </div>
            </GlassCard>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
            {plans.map((p) => {
              const isFreePlan = p.id === 'free';
              const isCurrent = isFreePlan
                ? billing?.isFree || (!billing?.tierOverride && billing?.status !== 'active')
                : billing?.planId === p.id && billing?.status === 'active';
              const isCurrentOnStripe = isCurrent && billing?.hasActiveStripeSubscription && !billing?.hasActiveWhopMembership;
              return (
                <GlassCard key={p.id} className={`flex flex-col justify-between p-6 ${isCurrent ? 'ring-1 ring-[var(--accent)]' : ''}`}>
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[16px] font-semibold text-[var(--text-primary)]">{p.name}</span>
                      <GlassBadge tone={isCurrent ? 'green' : 'blue'}>{p.badge}</GlassBadge>
                    </div>
                    <div className="mt-3 flex items-baseline gap-1">
                      <span className="text-[32px] font-bold tracking-tight tabular-nums">${p.priceMonthly}</span>
                      <span className="text-[13px] text-[var(--text-muted)]">{isFreePlan ? 'forever' : '/mo'}</span>
                    </div>
                    <div className="mt-1 text-[12.5px] font-medium text-[var(--text-secondary)] tabular-nums">
                      {isFreePlan
                        ? 'Up to 150 CRM & Kanban contacts'
                        : `${p.monthlyCredits.toLocaleString()} credits · ~${p.estimatedCallMinutes} call mins`}
                    </div>
                    <ul className="mt-4 space-y-2 text-[13px] text-[var(--text-secondary)]">
                      {p.features.map((f) => (
                        <li key={f} className="flex items-start gap-2">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-ok)]" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="mt-5 flex flex-col gap-2">
                    {isFreePlan ? (
                      <button
                        type="button"
                        disabled
                        className="inline-flex w-full items-center justify-center rounded-full bg-[var(--bg-fill)] px-4 h-9 text-[13px] font-medium text-[var(--text-secondary)] opacity-80 cursor-default"
                      >
                        {isCurrent ? 'Current plan' : 'Included free'}
                      </button>
                    ) : isAffiliateBilling ? (
                      p.checkoutUrl ? (
                        <GlassButton
                          className="w-full"
                          variant={isCurrent && !isCurrentOnStripe ? 'secondary' : 'primary'}
                          onClick={async () => {
                            try {
                              const res = await fetch('/api/billing/whop/checkout', {
                                method: 'POST',
                                credentials: 'include',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ planId: p.id }),
                              });
                              const data = await res.json().catch(() => ({}));
                              if (res.ok && data.url) {
                                window.open(data.url, '_blank', 'noopener,noreferrer');
                                return;
                              }
                              alert(data.error || 'Whop checkout is not configured yet.');
                            } catch {
                              window.open(p.checkoutUrl, '_blank', 'noopener,noreferrer');
                            }
                          }}
                        >
                          {isCurrent && !isCurrentOnStripe ? 'Manage on Whop' : isCurrentOnStripe ? `Switch ${p.name} to Whop` : `Pay ${p.name} on Whop`}
                        </GlassButton>
                      ) : (
                        <button
                          type="button"
                          disabled
                          title="Checkout is temporarily unavailable. Contact your administrator."
                          className="inline-flex w-full items-center justify-center rounded-full bg-[var(--bg-fill)] px-4 h-9 text-[13px] font-medium text-[var(--text-muted)] opacity-60 cursor-not-allowed"
                        >
                          Whop checkout unavailable
                        </button>
                      )
                    ) : (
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
                        {isCurrent ? 'Manage subscription' : `Start ${p.name}`}
                      </GlassButton>
                    )}
                  </div>
                </GlassCard>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[12.5px] text-[var(--text-muted)]">
            <span>
              {isAffiliateBilling
                ? 'Affiliate billing active: subscriptions run through Whop so tracking and payouts stay in one place. Tax forms & payouts are managed inside Whop.'
                : 'Subscriptions are billed securely via Stripe. Cancel or change plans anytime.'}
            </span>
            {!isAffiliateBilling && onOpenAffiliates && (
              <button
                type="button"
                onClick={onOpenAffiliates}
                className="font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                Joining as an affiliate? Switch to Whop →
              </button>
            )}
          </div>

          <GlassCard className="p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="text-[14px] font-semibold text-[var(--text-primary)]">
                One-time credit packs <span className="font-normal text-[var(--text-muted)]">· never expire · billed via Stripe</span>
              </div>
              <GlassBadge tone="blue">Stripe for everyone</GlassBadge>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {packs.map((pk) => (
                <div
                  key={pk.id}
                  className="flex flex-col gap-3.5 rounded-[16px] bg-[var(--bg-fill)] px-4 py-4"
                >
                  <div>
                    <div className="text-[14.5px] font-semibold text-[var(--text-primary)]">{pk.name}</div>
                    <div className="text-[12.5px] text-[var(--text-muted)] tabular-nums">${pk.price} one-time</div>
                  </div>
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
                    className="primary-glass-btn w-full rounded-full px-3 h-9 text-[12.5px] font-medium cursor-pointer"
                  >
                    Buy with Stripe
                  </button>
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
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--divider)] text-[12px] font-medium text-[var(--text-muted)]">
                      <th className="py-2 pr-3">Agent</th>
                      <th className="py-2 pr-3">Plan</th>
                      <th className="py-2 pr-3">Used / Monthly</th>
                      <th className="py-2 pr-3">Remaining</th>
                      <th className="py-2 text-right">Quick Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customers.map((c) => (
                      <tr key={c.userId} className="border-b border-[var(--divider)] last:border-b-0">
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold">{c.name}</div>
                          <div className="text-[12px] text-[var(--text-muted)]">{c.email}</div>
                        </td>
                        <td className="py-2.5 pr-3">{c.planName}</td>
                        <td className="py-2.5 pr-3 tabular-nums">
                          {c.creditsUsed} / {c.monthlyCredits}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold tabular-nums">{c.remaining}</td>
                        <td className="py-2.5 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              onClick={() => void handleAdjustCustomer(c.userId, { addCredits: 250 })}
                              disabled={busy === `cust_${c.userId}`}
                              className="rounded-full pill-ok px-2.5 py-1 text-[12px] font-medium hover:opacity-85 cursor-pointer"
                            >
                              +250
                            </button>
                            <button
                              onClick={() => void handleAdjustCustomer(c.userId, { resetCycle: true })}
                              disabled={busy === `cust_${c.userId}`}
                              className="rounded-lg bg-[var(--bg-fill)] px-2.5 py-1 text-[12px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] dark:text-[var(--text-primary)]"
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
        );
      })()}

      {/* SETTINGS TAB */}
      {!billingOnly && subTab === 'settings' && (
        <GlassCard className="space-y-4 p-5">
          <AiPermissions />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="flex items-center justify-between rounded-xl border border-[var(--divider)] bg-[var(--bg-fill)] px-4 py-3 text-[13px]">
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
            <label className="flex items-center justify-between rounded-xl border border-[var(--divider)] bg-[var(--bg-fill)] px-4 py-3 text-[13px]">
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

            <label className="flex items-center justify-between rounded-xl border border-[var(--divider)] bg-[var(--bg-fill)] px-4 py-3 text-[13px]">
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
                  className="glass-input !py-2 !text-[13px]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">End</label>
                <input
                  type="time"
                  value={settings.callingHoursEnd}
                  onChange={(e) => setSettings((s) => ({ ...s, callingHoursEnd: e.target.value }))}
                  className="glass-input !py-2 !text-[13px]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Timezone</label>
                <select
                  value={settings.timezone}
                  onChange={(e) => setSettings((s) => ({ ...s, timezone: e.target.value }))}
                  className="glass-input !py-2 !text-[13px]"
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
                className="glass-input !py-2 !text-[13px]"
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
                className="glass-input !py-2 !text-[13px]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">Voice Profile ID</label>
              <input
                value={settings.elevenlabsAgentId}
                onChange={(e) => setSettings((s) => ({ ...s, elevenlabsAgentId: e.target.value }))}
                placeholder="agent_..."
                className="glass-input !py-2 !text-[13px]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Assigned Line ID</label>
              <input
                value={settings.elevenlabsPhoneNumberId}
                onChange={(e) => setSettings((s) => ({ ...s, elevenlabsPhoneNumberId: e.target.value }))}
                placeholder="phnum_..."
                className="glass-input !py-2 !text-[13px]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">Assigned Calling Number</label>
              <input
                value={settings.twilioFromNumber}
                onChange={(e) => setSettings((s) => ({ ...s, twilioFromNumber: e.target.value }))}
                placeholder="+1..."
                className="glass-input !py-2 !text-[13px]"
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
                  className="glass-input !py-2 !text-[13px]"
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
                  className="glass-input !py-2 !text-[13px]"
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
              className="glass-input !py-2 !text-[13px]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">First-Touch SMS Template</label>
            <textarea
              rows={2}
              value={settings.smsTemplateFirstTouch}
              onChange={(e) => setSettings((s) => ({ ...s, smsTemplateFirstTouch: e.target.value }))}
              className="glass-input !py-2 !text-[13px]"
            />
          </div>

          {/* Unified Voice Engine & Live Voice Picker Widget */}
          <div className="rounded-[18px] border border-[var(--divider)] bg-[var(--bg-fill)] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Volume2 className="h-4 w-4 text-[var(--text-secondary)] shrink-0" />
                <div>
                  <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">iAgent Voice Engine &amp; Live Voice Picker</div>
                  <div className="text-[12px] text-[var(--text-muted)]">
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
                className={`rounded-[14px] border p-3.5 text-left transition cursor-pointer ${
                  (settings.voiceEngine || 'standard') === 'standard'
                    ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-sm'
                    : 'border-[var(--divider)] bg-[var(--glass-bg-subtle)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                <div className="text-[13px] font-semibold text-[var(--text-primary)]">iAgent Voice Standard</div>
                <div className="mt-0.5 text-[12px] text-[var(--text-muted)]">Natural, reliable, best value · 5 credits/min</div>
              </button>
              <button
                type="button"
                onClick={() => setSettings((s) => ({ ...s, voiceEngine: 'hd' }))}
                className={`rounded-[14px] border p-3.5 text-left transition cursor-pointer ${
                  settings.voiceEngine === 'hd'
                    ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-sm'
                    : 'border-[var(--divider)] bg-[var(--glass-bg-subtle)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                <div className="text-[13px] font-semibold text-[var(--text-primary)]">iAgent Voice HD (Flagship)</div>
                <div className="mt-0.5 text-[12px] text-[var(--text-muted)]">Ultra-human tone &amp; pause handling · 10 credits/min</div>
              </button>
            </div>

            {settings.voiceEngine === 'hd' ? (
              <div className="space-y-3 border-t border-[var(--divider)] pt-3">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div className="flex-1 min-w-[200px]">
                    <label className="mb-1 block text-[12px] font-semibold opacity-70">Flagship HD Voice</label>
                    <select
                      value={settings.hdVoice || 'marin'}
                      onChange={(e) => setSettings((s) => ({ ...s, hdVoice: e.target.value }))}
                      className="glass-input !py-2 !text-[13px]"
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
                <div className="text-[12px] text-[var(--status-ok)]">
                  Once saved, outbound calls automatically route through your Flagship HD voice engine.
                </div>
              </div>
            ) : (
              <div className="space-y-3 border-t border-[var(--divider)] pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[12px] font-semibold opacity-70">Standard Voice &amp; Inflection Tuning</div>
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
                    <label className="mb-1 block text-[12px] font-semibold opacity-70">Voice</label>
                    <select
                      value={settings.elevenlabsVoiceId}
                      onChange={(e) => setSettings((s) => ({ ...s, elevenlabsVoiceId: e.target.value }))}
                      className="glass-input !py-2 !text-[13px]"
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
                    <label className="mb-1 block text-[12px] font-semibold opacity-70">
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
                    <label className="mb-1 block text-[12px] font-semibold opacity-70">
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
          <div className="space-y-3 rounded-[18px] border border-[var(--divider)] bg-[var(--bg-fill)] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">Dedicated Calling Line Finder (Live)</div>
                <div className="text-[12px] text-[var(--text-muted)]">
                  Search available US Voice + SMS numbers by area code and claim directly onto your profile.
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  value={areaCode}
                  onChange={(e) => setAreaCode(e.target.value.replace(/\D/g, '').slice(0, 3))}
                  placeholder="443"
                  className="glass-input !w-20 !py-1.5 !text-[13px] font-medium tabular-nums"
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
                    className="flex items-center justify-between rounded-[14px] border border-[var(--divider)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-[13px]"
                  >
                    <div>
                      <div className="font-bold">{n.friendlyName}</div>
                      <div className="text-[12px] opacity-65">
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
                      className="primary-glass-btn rounded-full px-3 h-7 text-[12px] font-medium disabled:opacity-50 cursor-pointer"
                    >
                      {busy === `prov_${n.phoneNumber}` ? 'Claiming…' : 'Claim Line'}
                    </button>
                  </div>
                ))}
              </div>
            )}

          </div>

          {phoneRequests.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-[var(--glass-border-outer)] bg-[var(--bg-fill)] p-4">
              <div className="text-xs font-bold">Owner Provisioning Queue ({phoneRequests.length})</div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--divider)] text-[12px] font-medium text-[var(--text-muted)]">
                      <th className="py-1.5 pr-3">Agent / Business</th>
                      <th className="py-1.5 pr-3">Area Code</th>
                      <th className="py-1.5 pr-3">Status</th>
                      <th className="py-1.5 text-right">Assign Number</th>
                    </tr>
                  </thead>
                  <tbody>
                    {phoneRequests.map((req) => (
                      <tr key={req.id} className="border-b border-[var(--divider)] last:border-b-0">
                        <td className="py-2 pr-3">
                          <div className="font-semibold">{req.user_name || req.user_email}</div>
                          <div className="text-[12px] opacity-60">{req.business_name || req.user_email}</div>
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
                              className="glass-input !w-36 !py-1 !px-2.5 !rounded-[10px] !text-[12px]"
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
                              className="primary-glass-btn rounded-full px-3 h-7 text-[12px] font-medium cursor-pointer"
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
      {/* Completion is not reliably established by provider configuration alone. */}
      {!billingOnly && (
        <details className="glass-subtle rounded-2xl p-5">
          <summary className="cursor-pointer text-[13.5px] font-semibold">
            Self-serve setup guide
          </summary>
          <p className="mt-2 mb-4 text-[12.5px] text-[var(--text-muted)]">
            Launch your automated calling line in 4 steps.
          </p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                num: 1,
                title: 'Pick Plan & Credits',
                desc: 'Activate your monthly tier or credit pack.',
                done: Boolean(billing && (billing.unlimited || billing.totalRemaining > 0)),
                action: () => window.dispatchEvent(new CustomEvent('open-billing')),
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
                className={`flex flex-col items-start rounded-[16px] p-4 text-left transition-colors cursor-pointer ${
                  s.done
                    ? 'bg-[var(--status-ok-bg)] border border-[var(--status-ok-border)]'
                    : 'bg-[var(--bg-fill)] border border-transparent hover:bg-[var(--bg-fill-hover)]'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span className="text-[12px] font-medium text-[var(--text-muted)]">
                    Step {s.num}
                  </span>
                  {s.done ? (
                    <CheckCircle2 className="h-4 w-4 text-[var(--status-ok)]" />
                  ) : (
                    <span className="h-2 w-2 rounded-full bg-[var(--text-muted)] opacity-40" />
                  )}
                </div>
                <div className="mt-1.5 text-[14px] font-semibold text-[var(--text-primary)]">{s.title}</div>
                <div className="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">{s.desc}</div>
              </button>
            ))}
          </div>
        </details>
      )}
    </div>
  );
};
