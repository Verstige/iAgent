import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bell,
  Clock,
  Filter,
  FlaskConical,
  GitBranch,
  Globe,
  Lock,
  Mail,
  MessageSquare,
  Phone,
  Play,
  Plus,
  Shield,
  Sparkles,
  Tag,
  Trash2,
  X,
  Zap,
  CheckCircle2,
  AlertTriangle,
  ListTodo,
  Layers,
} from 'lucide-react';
import { US_STATES } from '../data/carriers';
import { campaignsApi } from '../services/campaignsApi';
import type { CrmClient, PipelineColumn } from '../types';
import { getDefaultPipelineColumns } from '../utils/kanbanColumns';
import type {
  AutomationAction,
  AutomationActionType,
  AutomationConditionRule,
  AutomationTestResult,
  AutomationTriggerType,
  CampaignAutomation,
  CampaignVisibility,
  DripCampaign,
} from '../types/campaigns';
import { GlassCard, SegmentedControl } from './GlassUI';

const TRIGGER_META: Array<{
  type: AutomationTriggerType;
  label: string;
  desc: string;
  Icon: typeof Zap;
}> = [
  { type: 'kanban_transition', label: 'Kanban Stage Changed', desc: 'Customer moves between pipeline columns', Icon: GitBranch },
  { type: 'new_lead', label: 'New Lead Created', desc: 'CRM add or inbound webhook capture', Icon: Sparkles },
  { type: 'appointment_booked', label: 'Appointment Booked', desc: 'Public booking link confirmed', Icon: Clock },
  { type: 'policy_issued', label: 'Policy Issued', desc: 'Policy marked Issued / In Force', Icon: CheckCircle2 },
  { type: 'tag_added', label: 'Tag Added', desc: 'Specific segment tag applied to lead', Icon: Tag },
  { type: 'no_reply_timeout', label: 'No-Reply Timeout', desc: 'Lead stays quiet past threshold', Icon: AlertTriangle },
];

const ACTION_META: Array<{
  type: AutomationActionType;
  label: string;
  short: string;
  accent: string;
  Icon: typeof MessageSquare;
  defaultConfig: Record<string, string | number>;
}> = [
  { type: 'send_sms', label: 'Send SMS', short: 'SMS', accent: '#10b981', Icon: MessageSquare, defaultConfig: { message: 'Hi {{firstName}}, checking in on your coverage options!' } },
  { type: 'send_email', label: 'Send Email', short: 'Email', accent: '#3b82f6', Icon: Mail, defaultConfig: { subject: 'Update on your coverage', body: 'Hi {{firstName}}, here is a quick update from {{agentName}}.' } },
  { type: 'ai_voice_call', label: 'AI Voice Call', short: 'AI Call', accent: '#8b5cf6', Icon: Phone, defaultConfig: { objective: 'Qualify coverage needs and offer consultation times.' } },
  { type: 'add_tag', label: 'Add Tag', short: 'Tag +', accent: '#f59e0b', Icon: Tag, defaultConfig: { tag: 'engaged' } },
  { type: 'remove_tag', label: 'Remove Tag', short: 'Tag -', accent: '#64748b', Icon: Tag, defaultConfig: { tag: 'cold' } },
  { type: 'move_stage', label: 'Move Kanban Stage', short: 'Move', accent: '#06b6d4', Icon: GitBranch, defaultConfig: { toStage: 'follow_up' } },
  { type: 'create_task', label: 'Create Task', short: 'Task', accent: '#ec4899', Icon: ListTodo, defaultConfig: { title: 'Follow up with {{name}}', dueOffsetDays: 1, priority: 'high', category: 'call' } },
  { type: 'notify_user', label: 'Notify Advisor', short: 'Notify', accent: '#f97316', Icon: Bell, defaultConfig: { title: 'Workflow update: {{name}}', body: 'Moved to {{stage}}.' } },
  { type: 'wait_delay', label: 'Wait / Delay', short: 'Wait', accent: '#6366f1', Icon: Clock, defaultConfig: { duration: 2, unit: 'days' } },
  { type: 'enroll_drip', label: 'Enroll in Drip', short: 'Drip', accent: '#14b8a6', Icon: Layers, defaultConfig: { campaignId: '' } },
];

const CONDITION_FIELDS = [
  { value: 'tag', label: 'Tag' },
  { value: 'state', label: 'State' },
  { value: 'stage', label: 'Current Stage' },
  { value: 'goal', label: 'Coverage Goal' },
  { value: 'source', label: 'Lead Source' },
  { value: 'coverage_amount', label: 'Coverage Amount ($)' },
  { value: 'monthly_budget', label: 'Monthly Budget ($)' },
  { value: 'age', label: 'Age' },
  { value: 'tobacco', label: 'Tobacco Status' },
  { value: 'has_phone', label: 'Has Phone' },
  { value: 'has_email', label: 'Has Email' },
];

const CONDITION_OPS = [
  { value: 'equals', label: 'equals' },
  { value: 'not_equals', label: 'does not equal' },
  { value: 'contains', label: 'contains' },
  { value: 'not_contains', label: 'does not contain' },
  { value: 'in', label: 'is one of (comma)' },
  { value: 'gte', label: '>=' },
  { value: 'lte', label: '<=' },
  { value: 'gt', label: '>' },
  { value: 'lt', label: '<' },
  { value: 'is_true', label: 'is true' },
  { value: 'is_false', label: 'is false' },
];

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MERGE_VARS = ['{{firstName}}', '{{name}}', '{{stage}}', '{{state}}', '{{agentName}}'];

function getActionMeta(type: AutomationActionType) {
  return ACTION_META.find((m) => m.type === type) || ACTION_META[0];
}

function makeActionId() {
  return `act_${Math.random().toString(36).slice(2, 8)}`;
}

type InspectorTab = 'config' | 'audience' | 'safety' | 'test';

export function AutomationBuilder({
  initial,
  drips,
  clients,
  pipelineStages,
  canShareAgency,
  onSave,
  onCancel,
  onToast,
}: {
  initial?: Partial<CampaignAutomation> | null;
  drips: DripCampaign[];
  clients: CrmClient[];
  pipelineStages?: PipelineColumn[];
  canShareAgency: boolean;
  onSave: (payload: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
  onToast?: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const activeStages = useMemo(
    () => (pipelineStages && pipelineStages.length > 0 ? pipelineStages : getDefaultPipelineColumns()),
    [pipelineStages]
  );
  const stageLabel = (id?: string): string => {
    if (!id || id === 'any') return 'Any Stage';
    return (
      activeStages.find((s) => s.id === id)?.label ||
      id.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
    );
  };
  const [name, setName] = useState(initial?.name || 'Kanban → Quoted Follow-Up');
  const [description, setDescription] = useState(initial?.description || '');
  const [visibility, setVisibility] = useState<CampaignVisibility>(
    initial?.visibility === 'agency' && canShareAgency ? 'agency' : 'private'
  );
  const [active, setActive] = useState(initial?.active !== false);
  const [trigger, setTrigger] = useState(
    initial?.trigger_config || { type: 'kanban_transition' as AutomationTriggerType, fromStage: 'any', toStage: 'quoted' }
  );
  const [matchMode, setMatchMode] = useState<'all' | 'any'>(initial?.conditions_config?.match || 'all');
  const [rules, setRules] = useState<AutomationConditionRule[]>(
    Array.isArray(initial?.conditions_config?.rules) ? initial.conditions_config.rules : []
  );
  const [actions, setActions] = useState<AutomationAction[]>(
    Array.isArray(initial?.actions_config) && initial.actions_config.length > 0
      ? initial.actions_config
      : [
          { id: makeActionId(), type: 'send_sms', config: { message: 'Hi {{firstName}}, your quote is ready — any questions?' }, onError: 'continue' },
          { id: makeActionId(), type: 'create_task', config: { title: 'Quote follow-up: {{name}}', dueOffsetDays: 1, priority: 'high', category: 'call' }, onError: 'continue' },
        ]
  );

  // Audience, Schedule, A/B, Safety
  const [includeTagsRaw, setIncludeTagsRaw] = useState((initial?.audience?.includeTags || []).join(', '));
  const [excludeTagsRaw, setExcludeTagsRaw] = useState((initial?.audience?.excludeTags || []).join(', '));
  const [audStatesRaw, setAudStatesRaw] = useState((initial?.audience?.states || []).join(', '));
  const [scheduleEnabled, setScheduleEnabled] = useState(Boolean(initial?.schedule?.enabled));
  const [startHour, setStartHour] = useState(initial?.schedule?.startHour ?? 9);
  const [endHour, setEndHour] = useState(initial?.schedule?.endHour ?? 19);
  const [timezone, setTimezone] = useState(initial?.schedule?.timezone || 'America/New_York');
  const [schedDays, setSchedDays] = useState<number[]>(initial?.schedule?.days || [1, 2, 3, 4, 5]);
  const [abEnabled, setAbEnabled] = useState(Boolean(initial?.ab_test?.enabled));
  const [abSplitPct, setAbSplitPct] = useState(initial?.ab_test?.splitPct ?? 50);
  const [varAMsg, setVarAMsg] = useState(initial?.ab_test?.variantA?.message || 'Hi {{firstName}}, quick update on your quote!');
  const [varBMsg, setVarBMsg] = useState(initial?.ab_test?.variantB?.message || 'Hi {{firstName}}, want to lock in today’s rate option?');
  const [cooldownMinutes, setCooldownMinutes] = useState(initial?.safety?.cooldownMinutes ?? 5);
  const [maxRunsPerDay, setMaxRunsPerDay] = useState(initial?.safety?.maxRunsPerDay ?? 250);
  const [maxDepth, setMaxDepth] = useState(initial?.safety?.maxDepth ?? 3);

  // UI selection & inspector
  const [selectedNode, setSelectedNode] = useState<'trigger' | 'conditions' | string>('trigger');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('config');
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [saving, setSaving] = useState(false);

  // Test/Preview state
  const [simClientId, setSimClientId] = useState<string>('sample');
  const [simFromStage, setSimFromStage] = useState<string>(trigger.fromStage && trigger.fromStage !== 'any' ? trigger.fromStage : 'new_lead');
  const [simToStage, setSimToStage] = useState<string>(trigger.toStage && trigger.toStage !== 'any' ? trigger.toStage : 'quoted');
  const [simTag, setSimTag] = useState<string>(trigger.tag || 'veteran');
  const [simHours, setSimHours] = useState<number>(trigger.timeoutHours || 48);
  const [simLoading, setSimLoading] = useState(false);
  const [simResult, setSimResult] = useState<AutomationTestResult | null>(null);

  const selectedAction = useMemo(
    () => actions.find((a) => a.id === selectedNode) || null,
    [actions, selectedNode]
  );

  const buildPayload = () => ({
    id: initial?.id,
    name: name.trim() || 'Untitled Automation',
    description: description.trim(),
    visibility: canShareAgency ? visibility : 'private',
    active,
    trigger,
    conditions: { match: matchMode, rules },
    actions,
    schedule: { enabled: scheduleEnabled, startHour, endHour, timezone, days: schedDays },
    audience: {
      includeTags: includeTagsRaw.split(',').map((s) => s.trim()).filter(Boolean),
      excludeTags: excludeTagsRaw.split(',').map((s) => s.trim()).filter(Boolean),
      stages: [],
      states: audStatesRaw.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
      goals: [],
    },
    abTest: {
      enabled: abEnabled,
      splitPct: abSplitPct,
      variantA: { label: 'Variant A', message: varAMsg },
      variantB: { label: 'Variant B', message: varBMsg },
    },
    safety: { cooldownMinutes, maxRunsPerDay, maxDepth },
  });

  const handleSave = async () => {
    if (actions.length === 0) {
      onToast?.('Add an action', 'Every automation needs at least one action step.', 'warning');
      return;
    }
    setSaving(true);
    try {
      await onSave(buildPayload());
    } finally {
      setSaving(false);
    }
  };

  const addAction = (type: AutomationActionType) => {
    const meta = getActionMeta(type);
    const id = makeActionId();
    const defaultCfg = { ...meta.defaultConfig };
    if (type === 'enroll_drip' && drips[0]?.id) defaultCfg.campaignId = drips[0].id;
    const next: AutomationAction = { id, type, config: defaultCfg, onError: 'continue' };
    setActions((prev) => [...prev, next]);
    setSelectedNode(id);
    setInspectorTab('config');
    setShowAddMenu(false);
  };

  const updateAction = (id: string, patch: Partial<AutomationAction>) => {
    setActions((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };

  const updateActionConfig = (id: string, key: string, value: string | number | boolean) => {
    setActions((prev) =>
      prev.map((a) => (a.id === id ? { ...a, config: { ...a.config, [key]: value } } : a))
    );
  };

  const moveAction = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    setActions((prev) => {
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removeAction = (id: string) => {
    setActions((prev) => prev.filter((a) => a.id !== id));
    if (selectedNode === id) setSelectedNode('trigger');
  };

  const runSimulation = async () => {
    setSimLoading(true);
    const chosenClient =
      simClientId !== 'sample'
        ? clients.find((c) => c.id === simClientId)
        : undefined;
    const simClient = chosenClient
      ? {
          id: chosenClient.id,
          name: chosenClient.name,
          phone: chosenClient.phone,
          email: chosenClient.email,
          state: chosenClient.state,
          stage: chosenClient.stage,
          goal: chosenClient.goal,
          source: chosenClient.source,
          tags: chosenClient.tags || [],
          coverageAmount: chosenClient.coverageAmount,
          monthlyBudget: chosenClient.monthlyBudget,
          age: chosenClient.age,
          tobacco: chosenClient.tobacco,
        }
      : {
          id: 'sim_sample',
          name: 'Jordan Mercer',
          phone: '+14435550199',
          email: 'jordan@example.com',
          state: 'MD',
          stage: simFromStage,
          goal: 'final_expense',
          source: 'quote_funnel',
          tags: ['inbound', 'warm'],
          coverageAmount: 25000,
          monthlyBudget: 85,
          age: 58,
          tobacco: 'non_smoker',
        };
    const event = {
      type: trigger.type,
      fromStage: simFromStage,
      toStage: simToStage,
      tag: simTag,
      addedTags: [simTag],
      hoursSilent: simHours,
    };

    try {
      const result = await campaignsApi.testAutomation({
        draft: buildPayload(),
        client: simClient,
        event,
        persistLog: Boolean(initial?.id),
      });
      setSimResult(result);
    } catch {
      // Clean local preview fallback if offline / demo mode
      const firstName = String(simClient.name || 'there').split(/\s+/)[0];
      const interp = (s: string) =>
        s
          .replace(/\{\{\s*firstName\s*\}\}/g, firstName)
          .replace(/\{\{\s*name\s*\}\}/g, simClient.name)
          .replace(/\{\{\s*stage\s*\}\}/g, stageLabel(simToStage))
          .replace(/\{\{\s*state\s*\}\}/g, simClient.state || '');
      const localSteps = actions.map((a, idx) => ({
        index: idx,
        actionId: a.id,
        type: a.type,
        status: 'simulated' as const,
        summary:
          a.type === 'send_sms'
            ? `Would SMS ${simClient.phone || '(no phone)'}: "${interp(String(a.config.message || ''))}"`
            : a.type === 'send_email'
            ? `Would email ${simClient.email || '(no email)'} · "${interp(String(a.config.subject || ''))}"`
            : a.type === 'move_stage'
            ? `Would move stage → ${stageLabel(String(a.config.toStage || ''))}`
            : a.type === 'wait_delay'
            ? `Would wait ${a.config.duration || 1} ${a.config.unit || 'hours'}`
            : `Would run ${getActionMeta(a.type).label}`,
      }));
      setSimResult({
        ok: true,
        triggerMatched: true,
        conditionsPassed: true,
        conditionDetails: [],
        withinSchedule: true,
        variant: abEnabled ? 'A' : null,
        wouldRun: true,
        stepResults: localSteps,
        resultingClient: simClient,
      });
    } finally {
      setSimLoading(false);
    }
  };

  const toggleDay = (d: number) => {
    setSchedDays((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()
    );
  };

  const triggerMeta = TRIGGER_META.find((t) => t.type === trigger.type) || TRIGGER_META[0];
  const TriggerIcon = triggerMeta.Icon;

  return (
    <div className="flex flex-col gap-5 animate-in">
      {/* Top Bar */}
      <GlassCard className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onCancel}
            className="glass-btn w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Back to automations"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0 flex-1 space-y-1.5">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Automation name"
              aria-label="Automation name"
              className="w-full bg-transparent text-[19px] sm:text-[21px] font-semibold tracking-tight text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
            />
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description of what this workflow accomplishes…"
              aria-label="Automation description"
              className="w-full bg-transparent text-[13px] text-[var(--text-secondary)] outline-none placeholder:text-[var(--text-muted)]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canShareAgency && (
            <button
              type="button"
              onClick={() => setVisibility((v) => (v === 'agency' ? 'private' : 'agency'))}
              className={`glass-btn rounded-full h-9 px-3.5 text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                visibility === 'agency' ? '!bg-[var(--accent-soft)] !text-[var(--accent)]' : ''
              }`}
            >
              {visibility === 'agency' ? <Globe className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              <span>{visibility === 'agency' ? 'Agency shared' : 'Private'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setInspectorTab('test');
              void runSimulation();
            }}
            className="glass-btn rounded-full h-9 px-3.5 text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Test run</span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={active}
            onClick={() => setActive((v) => !v)}
            className={`glass-btn rounded-full h-9 px-3.5 text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              active ? 'pill-ok' : ''
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${active ? 'bg-emerald-500' : 'bg-[var(--text-muted)]'}`} />
            <span>{active ? 'Active' : 'Paused'}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="primary-glass-btn rounded-full h-9 px-5 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <span>{saving ? 'Saving…' : initial?.id ? 'Save automation' : 'Publish automation'}</span>
          </button>
        </div>
      </GlassCard>

      {/* Main Split Canvas + Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT: Visual Flow Canvas */}
        <div className="xl:col-span-7 flex flex-col">
          <GlassCard className="p-5 sm:p-6 relative overflow-hidden">
            {/* Subtle radial grid backdrop */}
            <div
              className="pointer-events-none absolute inset-0 opacity-40 dark:opacity-25"
              style={{
                backgroundImage:
                  'radial-gradient(circle, var(--divider) 1px, transparent 1px)',
                backgroundSize: '20px 20px',
              }}
              aria-hidden="true"
            />

            <div className="relative z-10 flex flex-col items-center">
              {/* 1. Trigger Node */}
              <button
                type="button"
                onClick={() => {
                  setSelectedNode('trigger');
                  setInspectorTab('config');
                }}
                className={`w-full max-w-[460px] text-left rounded-[20px] p-4 transition-all cursor-pointer border ${
                  selectedNode === 'trigger'
                    ? 'glass-elevated border-[var(--accent)] shadow-[0_0_0_3px_var(--accent-soft)]'
                    : 'glass-surface border-[var(--divider)] hover:border-[var(--text-muted)]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-[13px] bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                      <TriggerIcon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                        Trigger
                      </p>
                      <p className="text-[15px] font-semibold leading-snug text-[var(--text-primary)]">
                        {triggerMeta.label}
                      </p>
                    </div>
                  </div>
                  <span className="pill-ok rounded-full px-2.5 py-0.5 text-[11px] font-semibold shrink-0">
                    When
                  </span>
                </div>

                <div className="mt-3 pt-3 border-t border-[var(--divider)] text-[12.5px] text-[var(--text-secondary)] flex flex-wrap items-center gap-1.5">
                  {trigger.type === 'kanban_transition' ? (
                    <>
                      <span className="rounded-full bg-[var(--bg-fill)] px-2.5 py-0.5 font-medium text-[var(--text-primary)]">
                        {stageLabel(trigger.fromStage)}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-semibold text-[var(--accent)]">
                        {stageLabel(trigger.toStage)}
                      </span>
                    </>
                  ) : trigger.type === 'tag_added' ? (
                    <span>
                      Tag <strong className="text-[var(--text-primary)]">{trigger.tag || 'any tag'}</strong> is added
                    </span>
                  ) : trigger.type === 'no_reply_timeout' ? (
                    <span>
                      No reply for <strong className="text-[var(--text-primary)]">{trigger.timeoutHours || 48}h</strong> in{' '}
                      {stageLabel(trigger.stage)}
                    </span>
                  ) : (
                    <span>{triggerMeta.desc}</span>
                  )}
                </div>
              </button>

              {/* Connector Stem */}
              <div className="h-7 w-px bg-gradient-to-b from-[var(--accent)] to-[var(--divider)]" aria-hidden="true" />

              {/* 2. Conditions Gate Node */}
              <button
                type="button"
                onClick={() => {
                  setSelectedNode('conditions');
                  setInspectorTab('config');
                }}
                className={`w-full max-w-[460px] text-left rounded-[20px] p-4 transition-all cursor-pointer border ${
                  selectedNode === 'conditions'
                    ? 'glass-elevated border-amber-500/70 shadow-[0_0_0_3px_rgba(245,158,11,0.16)]'
                    : 'glass-surface border-[var(--divider)] hover:border-[var(--text-muted)]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-[13px] bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                      <Filter className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-500">
                        Conditions &amp; Filter
                      </p>
                      <p className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                        {rules.length === 0
                          ? 'Run for every matching lead'
                          : `Match ${matchMode === 'all' ? 'ALL' : 'ANY'} of ${rules.length} condition${rules.length === 1 ? '' : 's'}`}
                      </p>
                    </div>
                  </div>
                  <span className="pill-depends rounded-full px-2.5 py-0.5 text-[11px] font-semibold shrink-0">
                    If
                  </span>
                </div>
                {rules.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {rules.slice(0, 3).map((r, i) => (
                      <span
                        key={i}
                        className="rounded-full bg-[var(--bg-fill)] px-2.5 py-0.5 text-[11.5px] text-[var(--text-secondary)]"
                      >
                        {r.field} {r.operator.replace(/_/g, ' ')} {r.value}
                      </span>
                    ))}
                    {rules.length > 3 && (
                      <span className="rounded-full bg-[var(--bg-fill)] px-2.5 py-0.5 text-[11.5px] text-[var(--text-muted)]">
                        +{rules.length - 3} more
                      </span>
                    )}
                  </div>
                )}
              </button>

              {/* 3. Action Nodes */}
              {actions.map((action, idx) => {
                const meta = getActionMeta(action.type);
                const ActionIcon = meta.Icon;
                const isSelected = selectedNode === action.id;
                const preview =
                  action.type === 'send_sms'
                    ? String(action.config.message || '')
                    : action.type === 'send_email'
                    ? `${action.config.subject || 'Email'}`
                    : action.type === 'ai_voice_call'
                    ? String(action.config.objective || 'AI call')
                    : action.type === 'add_tag' || action.type === 'remove_tag'
                    ? `Tag: ${action.config.tag || '—'}`
                    : action.type === 'move_stage'
                    ? `Move to ${stageLabel(String(action.config.toStage || ''))}`
                    : action.type === 'create_task'
                    ? `${action.config.title || 'Task'} (+${action.config.dueOffsetDays ?? 0}d)`
                    : action.type === 'notify_user'
                    ? `${action.config.title || 'Notification'}`
                    : action.type === 'wait_delay'
                    ? `Wait ${action.config.duration || 1} ${action.config.unit || 'hours'}`
                    : action.type === 'enroll_drip'
                    ? drips.find((d) => d.id === action.config.campaignId)?.name || 'Choose drip sequence'
                    : '';

                return (
                  <div key={action.id} className="w-full flex flex-col items-center">
                    <div className="h-7 w-px bg-[var(--divider)]" aria-hidden="true" />
                    <div
                      onClick={() => {
                        setSelectedNode(action.id);
                        setInspectorTab('config');
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          setSelectedNode(action.id);
                          setInspectorTab('config');
                        }
                      }}
                      className={`w-full max-w-[460px] rounded-[20px] p-4 transition-all cursor-pointer border ${
                        isSelected
                          ? 'glass-elevated border-[var(--accent)] shadow-[0_0_0_3px_var(--accent-soft)]'
                          : 'glass-surface border-[var(--divider)] hover:border-[var(--text-muted)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-10 h-10 rounded-[13px] flex items-center justify-center shrink-0"
                            style={{ background: `${meta.accent}20`, color: meta.accent }}
                          >
                            <ActionIcon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] tabular-nums">
                              Step {idx + 1} · {action.onError === 'stop' ? 'Stop on error' : 'Continue on error'}
                            </p>
                            <p className="text-[14.5px] font-semibold text-[var(--text-primary)] truncate">
                              {meta.label}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveAction(idx, -1)}
                            className="w-7 h-7 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] disabled:opacity-25 cursor-pointer"
                            aria-label={`Move step ${idx + 1} up`}
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === actions.length - 1}
                            onClick={() => moveAction(idx, 1)}
                            className="w-7 h-7 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] disabled:opacity-25 cursor-pointer"
                            aria-label={`Move step ${idx + 1} down`}
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={actions.length <= 1}
                            onClick={() => removeAction(action.id)}
                            className="w-7 h-7 rounded-full hover:bg-[var(--status-danger-bg)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)] disabled:opacity-25 cursor-pointer"
                            aria-label={`Remove step ${idx + 1}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {preview && (
                        <p className="mt-2.5 text-[12.5px] text-[var(--text-secondary)] line-clamp-2 pl-[52px]">
                          {preview}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Add Step Button & Picker */}
              <div className="h-7 w-px bg-[var(--divider)]" aria-hidden="true" />
              <div className="relative flex flex-col items-center w-full max-w-[460px]">
                <button
                  type="button"
                  onClick={() => setShowAddMenu((v) => !v)}
                  className="glass-btn rounded-full h-10 px-5 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-[var(--accent)]" />
                  <span>Add action step</span>
                </button>

                {showAddMenu && (
                  <div className="mt-3 w-full glass-elevated rounded-[20px] p-3 border border-[var(--divider)] grid grid-cols-2 sm:grid-cols-3 gap-2 animate-in">
                    {ACTION_META.map((m) => {
                      const MIcon = m.Icon;
                      return (
                        <button
                          key={m.type}
                          type="button"
                          onClick={() => addAction(m.type)}
                          className="flex items-center gap-2 rounded-[13px] bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] px-3 py-2.5 text-left transition-colors cursor-pointer"
                        >
                          <MIcon className="w-4 h-4 shrink-0" style={{ color: m.accent }} />
                          <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                            {m.short}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </GlassCard>
        </div>

        {/* RIGHT: Inspector & Test Simulator */}
        <div className="xl:col-span-5 flex flex-col gap-4">
          <GlassCard className="p-4 sm:p-5 space-y-4">
            <SegmentedControl<InspectorTab>
              size="sm"
              value={inspectorTab}
              onChange={setInspectorTab}
              options={[
                { value: 'config', label: 'Node' },
                { value: 'audience', label: 'Audience' },
                { value: 'safety', label: 'Safety & A/B' },
                { value: 'test', label: 'Preview' },
              ]}
            />

            {/* NODE CONFIG */}
            {inspectorTab === 'config' && selectedNode === 'trigger' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                    Trigger Event
                  </label>
                  <div className="grid grid-cols-1 gap-2">
                    {TRIGGER_META.map((t) => {
                      const Icon = t.Icon;
                      const isCur = trigger.type === t.type;
                      return (
                        <button
                          key={t.type}
                          type="button"
                          onClick={() => setTrigger((prev) => ({ ...prev, type: t.type }))}
                          className={`flex items-center gap-3 rounded-[14px] p-3 text-left border transition-colors cursor-pointer ${
                            isCur
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)]'
                              : 'bg-[var(--bg-fill)] border-transparent hover:bg-[var(--bg-fill-hover)]'
                          }`}
                        >
                          <Icon className={`w-4 h-4 shrink-0 ${isCur ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'}`} />
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold leading-tight">{t.label}</p>
                            <p className="text-[12px] text-[var(--text-muted)] truncate">{t.desc}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {trigger.type === 'kanban_transition' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                        From stage
                      </label>
                      <select
                        value={trigger.fromStage || 'any'}
                        onChange={(e) => setTrigger((p) => ({ ...p, fromStage: e.target.value }))}
                        className="glass-input"
                      >
                        <option value="any">Any Stage</option>
                        {trigger.fromStage && trigger.fromStage !== 'any' && !activeStages.some((s) => s.id === trigger.fromStage) ? (
                          <option value={trigger.fromStage}>{stageLabel(trigger.fromStage)} (saved)</option>
                        ) : null}
                        {activeStages.map((s) => (
                          <option key={s.id} value={s.id}>{s.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                        To stage
                      </label>
                      <select
                        value={trigger.toStage || 'quoted'}
                        onChange={(e) => setTrigger((p) => ({ ...p, toStage: e.target.value }))}
                        className="glass-input"
                      >
                        <option value="any">Any Stage</option>
                        {trigger.toStage && trigger.toStage !== 'any' && !activeStages.some((s) => s.id === trigger.toStage) ? (
                          <option value={trigger.toStage}>{stageLabel(trigger.toStage)} (saved)</option>
                        ) : null}
                        {activeStages.map((s) => (
                          <option key={s.id} value={s.id}>{s.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {trigger.type === 'tag_added' && (
                  <div>
                    <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                      Specific tag (blank = any tag)
                    </label>
                    <input
                      value={trigger.tag || ''}
                      onChange={(e) => setTrigger((p) => ({ ...p, tag: e.target.value }))}
                      placeholder="e.g. veteran, vip, hot-lead"
                      className="glass-input"
                    />
                  </div>
                )}

                {trigger.type === 'no_reply_timeout' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                        Hours silent
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={720}
                        value={trigger.timeoutHours || 48}
                        onChange={(e) => setTrigger((p) => ({ ...p, timeoutHours: Math.max(1, Number(e.target.value) || 48) }))}
                        className="glass-input"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                        In stage
                      </label>
                      <select
                        value={trigger.stage || 'any'}
                        onChange={(e) => setTrigger((p) => ({ ...p, stage: e.target.value }))}
                        className="glass-input"
                      >
                        <option value="any">Any Stage</option>
                        {trigger.stage && trigger.stage !== 'any' && !activeStages.some((s) => s.id === trigger.stage) ? (
                          <option value={trigger.stage}>{stageLabel(trigger.stage)} (saved)</option>
                        ) : null}
                        {activeStages.map((s) => (
                          <option key={s.id} value={s.id}>{s.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>
            )}

            {inspectorTab === 'config' && selectedNode === 'conditions' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-semibold text-[var(--text-primary)]">Rule matching</p>
                  <SegmentedControl<'all' | 'any'>
                    size="sm"
                    value={matchMode}
                    onChange={setMatchMode}
                    options={[
                      { value: 'all', label: 'ALL (AND)' },
                      { value: 'any', label: 'ANY (OR)' },
                    ]}
                  />
                </div>

                {rules.length === 0 ? (
                  <p className="text-[13px] text-[var(--text-muted)] rounded-[14px] bg-[var(--bg-fill)] p-3.5">
                    No conditions added yet. This automation runs for every customer matching the trigger.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {rules.map((r, i) => (
                      <div key={i} className="rounded-[14px] bg-[var(--bg-fill)] p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <select
                            value={r.field}
                            onChange={(e) =>
                              setRules((prev) => prev.map((x, idx) => (idx === i ? { ...x, field: e.target.value } : x)))
                            }
                            className="glass-input !py-1.5 !text-[12.5px] flex-1"
                          >
                            {CONDITION_FIELDS.map((f) => (
                              <option key={f.value} value={f.value}>{f.label}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => setRules((prev) => prev.filter((_, idx) => idx !== i))}
                            className="w-7 h-7 rounded-full hover:bg-[var(--status-danger-bg)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                            aria-label="Remove condition"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={r.operator}
                            onChange={(e) =>
                              setRules((prev) => prev.map((x, idx) => (idx === i ? { ...x, operator: e.target.value } : x)))
                            }
                            className="glass-input !py-1.5 !text-[12.5px]"
                          >
                            {CONDITION_OPS.map((o) => (
                              <option key={o.value} value={o.value}>{o.label}</option>
                            ))}
                          </select>
                          {r.operator !== 'is_true' && r.operator !== 'is_false' && (
                            <input
                              value={r.value}
                              onChange={(e) =>
                                setRules((prev) => prev.map((x, idx) => (idx === i ? { ...x, value: e.target.value } : x)))
                              }
                              placeholder="Value…"
                              className="glass-input !py-1.5 !text-[12.5px]"
                            />
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setRules((prev) => [...prev, { field: 'tag', operator: 'not_contains', value: 'dnc' }])}
                  className="glass-btn rounded-full h-9 px-4 text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add condition
                </button>
              </div>
            )}

            {inspectorTab === 'config' && selectedAction && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[14px] font-semibold text-[var(--text-primary)]">
                    Configure {getActionMeta(selectedAction.type).label}
                  </p>
                  <select
                    value={selectedAction.type}
                    onChange={(e) => {
                      const nextType = e.target.value as AutomationActionType;
                      updateAction(selectedAction.id, {
                        type: nextType,
                        config: { ...getActionMeta(nextType).defaultConfig },
                      });
                    }}
                    className="glass-input !w-auto !py-1.5 !text-[12px]"
                  >
                    {ACTION_META.map((m) => (
                      <option key={m.type} value={m.type}>{m.label}</option>
                    ))}
                  </select>
                </div>

                {selectedAction.type === 'send_sms' && (
                  <div className="space-y-2">
                    <label className="block text-[12px] font-medium text-[var(--text-secondary)]">SMS message</label>
                    <textarea
                      rows={4}
                      value={String(selectedAction.config.message || '')}
                      onChange={(e) => updateActionConfig(selectedAction.id, 'message', e.target.value)}
                      className="glass-input !rounded-[14px] text-[13px]"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {MERGE_VARS.map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => updateActionConfig(selectedAction.id, 'message', `${selectedAction.config.message || ''} ${v}`.trim())}
                          className="rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] px-2.5 py-0.5 text-[11px] font-mono text-[var(--text-secondary)] cursor-pointer"
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {selectedAction.type === 'send_email' && (
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Subject</label>
                      <input
                        value={String(selectedAction.config.subject || '')}
                        onChange={(e) => updateActionConfig(selectedAction.id, 'subject', e.target.value)}
                        className="glass-input"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Email body</label>
                      <textarea
                        rows={4}
                        value={String(selectedAction.config.body || '')}
                        onChange={(e) => updateActionConfig(selectedAction.id, 'body', e.target.value)}
                        className="glass-input !rounded-[14px] text-[13px]"
                      />
                    </div>
                  </div>
                )}

                {selectedAction.type === 'ai_voice_call' && (
                  <div>
                    <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">AI call objective</label>
                    <textarea
                      rows={3}
                      value={String(selectedAction.config.objective || '')}
                      onChange={(e) => updateActionConfig(selectedAction.id, 'objective', e.target.value)}
                      className="glass-input !rounded-[14px] text-[13px]"
                    />
                  </div>
                )}

                {(selectedAction.type === 'add_tag' || selectedAction.type === 'remove_tag') && (
                  <div>
                    <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Tag(s) comma-separated</label>
                    <input
                      value={String(selectedAction.config.tag || '')}
                      onChange={(e) => updateActionConfig(selectedAction.id, 'tag', e.target.value)}
                      placeholder="e.g. vip-client, quoted"
                      className="glass-input"
                    />
                  </div>
                )}

                {selectedAction.type === 'move_stage' && (
                  <div>
                    <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Target Kanban stage</label>
                    <select
                      value={String(selectedAction.config.toStage || 'follow_up')}
                      onChange={(e) => updateActionConfig(selectedAction.id, 'toStage', e.target.value)}
                      className="glass-input"
                    >
                      {selectedAction.config.toStage && !activeStages.some((s) => s.id === selectedAction.config.toStage) ? (
                        <option value={String(selectedAction.config.toStage)}>{stageLabel(String(selectedAction.config.toStage))} (saved)</option>
                      ) : null}
                      {activeStages.map((s) => (
                        <option key={s.id} value={s.id}>{s.label}</option>
                      ))}
                    </select>
                  </div>
                )}

                {selectedAction.type === 'create_task' && (
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Task title</label>
                      <input
                        value={String(selectedAction.config.title || '')}
                        onChange={(e) => updateActionConfig(selectedAction.id, 'title', e.target.value)}
                        className="glass-input"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Due offset (days)</label>
                        <input
                          type="number"
                          min={0}
                          max={365}
                          value={Number(selectedAction.config.dueOffsetDays ?? 0)}
                          onChange={(e) => updateActionConfig(selectedAction.id, 'dueOffsetDays', Math.max(0, Number(e.target.value) || 0))}
                          className="glass-input"
                        />
                      </div>
                      <div>
                        <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Priority</label>
                        <select
                          value={String(selectedAction.config.priority || 'high')}
                          onChange={(e) => updateActionConfig(selectedAction.id, 'priority', e.target.value)}
                          className="glass-input"
                        >
                          <option value="high">High</option>
                          <option value="medium">Medium</option>
                          <option value="low">Low</option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}

                {selectedAction.type === 'notify_user' && (
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Notification title</label>
                      <input
                        value={String(selectedAction.config.title || '')}
                        onChange={(e) => updateActionConfig(selectedAction.id, 'title', e.target.value)}
                        className="glass-input"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Message body</label>
                      <input
                        value={String(selectedAction.config.body || '')}
                        onChange={(e) => updateActionConfig(selectedAction.id, 'body', e.target.value)}
                        className="glass-input"
                      />
                    </div>
                  </div>
                )}

                {selectedAction.type === 'wait_delay' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Duration</label>
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={Number(selectedAction.config.duration ?? 2)}
                        onChange={(e) => updateActionConfig(selectedAction.id, 'duration', Math.max(1, Number(e.target.value) || 1))}
                        className="glass-input"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Unit</label>
                      <select
                        value={String(selectedAction.config.unit || 'days')}
                        onChange={(e) => updateActionConfig(selectedAction.id, 'unit', e.target.value)}
                        className="glass-input"
                      >
                        <option value="minutes">Minutes</option>
                        <option value="hours">Hours</option>
                        <option value="days">Days</option>
                      </select>
                    </div>
                  </div>
                )}

                {selectedAction.type === 'enroll_drip' && (
                  <div>
                    <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Drip campaign</label>
                    <select
                      value={String(selectedAction.config.campaignId || '')}
                      onChange={(e) => updateActionConfig(selectedAction.id, 'campaignId', e.target.value)}
                      className="glass-input"
                    >
                      <option value="">Select a drip campaign…</option>
                      {drips.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Per-action Error Handling */}
                <div className="pt-2 border-t border-[var(--divider)] flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">If this step fails</span>
                  <SegmentedControl<'continue' | 'stop'>
                    size="sm"
                    value={selectedAction.onError}
                    onChange={(v) => updateAction(selectedAction.id, { onError: v })}
                    options={[
                      { value: 'continue', label: 'Continue' },
                      { value: 'stop', label: 'Stop' },
                    ]}
                  />
                </div>
              </div>
            )}

            {/* AUDIENCE & SCHEDULING */}
            {inspectorTab === 'audience' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Include tags (comma-separated)</label>
                  <input
                    value={includeTagsRaw}
                    onChange={(e) => setIncludeTagsRaw(e.target.value)}
                    placeholder="e.g. inbound, warm"
                    className="glass-input"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Exclude tags (safety suppression)</label>
                  <input
                    value={excludeTagsRaw}
                    onChange={(e) => setExcludeTagsRaw(e.target.value)}
                    placeholder="e.g. dnc, opted-out"
                    className="glass-input"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Limit to states (blank = all {US_STATES.length} states)</label>
                  <input
                    value={audStatesRaw}
                    onChange={(e) => setAudStatesRaw(e.target.value)}
                    placeholder="e.g. MD, VA, TX"
                    className="glass-input"
                  />
                </div>

                <div className="pt-3 border-t border-[var(--divider)] space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[13px] font-semibold text-[var(--text-primary)]">Send schedule window</p>
                      <p className="text-[12px] text-[var(--text-muted)]">Restrict execution to quiet-hour safe times.</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={scheduleEnabled}
                      onClick={() => setScheduleEnabled((v) => !v)}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                        scheduleEnabled ? 'bg-[var(--accent)]' : 'bg-[var(--bg-fill-hover)]'
                      }`}
                    >
                      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${scheduleEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </div>

                  {scheduleEnabled && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[12px] text-[var(--text-muted)] mb-1">Start hour (24h)</label>
                          <input type="number" min={0} max={23} value={startHour} onChange={(e) => setStartHour(Number(e.target.value))} className="glass-input" />
                        </div>
                        <div>
                          <label className="block text-[12px] text-[var(--text-muted)] mb-1">End hour (24h)</label>
                          <input type="number" min={1} max={24} value={endHour} onChange={(e) => setEndHour(Number(e.target.value))} className="glass-input" />
                        </div>
                      </div>
                      <select value={timezone} onChange={(e) => setTimezone(e.target.value)} className="glass-input">
                        <option value="America/New_York">Eastern (ET)</option>
                        <option value="America/Chicago">Central (CT)</option>
                        <option value="America/Denver">Mountain (MT)</option>
                        <option value="America/Los_Angeles">Pacific (PT)</option>
                      </select>
                      <div className="flex flex-wrap gap-1.5">
                        {DAY_LABELS.map((d, idx) => {
                          const on = schedDays.includes(idx);
                          return (
                            <button
                              key={d}
                              type="button"
                              onClick={() => toggleDay(idx)}
                              className={`rounded-full px-3 py-1 text-[12px] font-medium cursor-pointer transition-colors ${
                                on ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-fill)] text-[var(--text-secondary)]'
                              }`}
                            >
                              {d}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* SAFETY & A/B VARIANTS */}
            {inspectorTab === 'safety' && (
              <div className="space-y-4">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
                    <Shield className="w-4 h-4 text-[var(--accent)]" />
                    <span>Loop protection &amp; limits</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">Cooldown (min)</label>
                      <input type="number" min={0} max={1440} value={cooldownMinutes} onChange={(e) => setCooldownMinutes(Number(e.target.value))} className="glass-input !px-2.5" />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">Max / day</label>
                      <input type="number" min={1} max={5000} value={maxRunsPerDay} onChange={(e) => setMaxRunsPerDay(Number(e.target.value))} className="glass-input !px-2.5" />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">Max depth</label>
                      <input type="number" min={1} max={5} value={maxDepth} onChange={(e) => setMaxDepth(Number(e.target.value))} className="glass-input !px-2.5" />
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--divider)] space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <FlaskConical className="w-4 h-4 text-purple-500" />
                      <div>
                        <p className="text-[13px] font-semibold text-[var(--text-primary)]">A/B Split Testing</p>
                        <p className="text-[11.5px] text-[var(--text-muted)]">Test two first-touch messages automatically.</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={abEnabled}
                      onClick={() => setAbEnabled((v) => !v)}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                        abEnabled ? 'bg-purple-500' : 'bg-[var(--bg-fill-hover)]'
                      }`}
                    >
                      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${abEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </div>

                  {abEnabled && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)]">
                        <span>Variant A: {abSplitPct}%</span>
                        <span>Variant B: {100 - abSplitPct}%</span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={90}
                        step={5}
                        value={abSplitPct}
                        onChange={(e) => setAbSplitPct(Number(e.target.value))}
                        className="w-full accent-purple-500"
                      />
                      <div>
                        <label className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">Variant A message</label>
                        <textarea rows={2} value={varAMsg} onChange={(e) => setVarAMsg(e.target.value)} className="glass-input !rounded-[12px] text-[12.5px]" />
                      </div>
                      <div>
                        <label className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">Variant B message</label>
                        <textarea rows={2} value={varBMsg} onChange={(e) => setVarBMsg(e.target.value)} className="glass-input !rounded-[12px] text-[12.5px]" />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TEST / PREVIEW MODE */}
            {inspectorTab === 'test' && (
              <div className="space-y-4">
                <p className="text-[12.5px] text-[var(--text-secondary)]">
                  Simulate this automation with zero real SMS, email, calls, or database edits.
                </p>

                <div>
                  <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Test customer</label>
                  <select value={simClientId} onChange={(e) => setSimClientId(e.target.value)} className="glass-input">
                    <option value="sample">Sample Lead (Jordan Mercer · MD)</option>
                    {clients.slice(0, 25).map((c) => (
                      <option key={c.id} value={c.id}>{c.name} ({c.state || '—'} · {stageLabel(c.stage)})</option>
                    ))}
                  </select>
                </div>

                {trigger.type === 'kanban_transition' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[12px] text-[var(--text-muted)] mb-1">From stage</label>
                      <select value={simFromStage} onChange={(e) => setSimFromStage(e.target.value)} className="glass-input">
                        {activeStages.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[12px] text-[var(--text-muted)] mb-1">To stage</label>
                      <select value={simToStage} onChange={(e) => setSimToStage(e.target.value)} className="glass-input">
                        {activeStages.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                      </select>
                    </div>
                  </div>
                )}

                {trigger.type === 'tag_added' && (
                  <input value={simTag} onChange={(e) => setSimTag(e.target.value)} placeholder="Simulated tag added…" className="glass-input" />
                )}

                {trigger.type === 'no_reply_timeout' && (
                  <input type="number" min={1} value={simHours} onChange={(e) => setSimHours(Number(e.target.value) || 48)} className="glass-input" />
                )}

                <button
                  type="button"
                  disabled={simLoading}
                  onClick={() => void runSimulation()}
                  className="primary-glass-btn w-full rounded-full h-10 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{simLoading ? 'Simulating…' : 'Run dry-run preview'}</span>
                </button>

                {simResult && (
                  <div className="rounded-[16px] bg-[var(--bg-fill)] border border-[var(--divider)] p-3.5 space-y-3 animate-in">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${simResult.wouldRun ? 'pill-ok' : 'pill-depends'}`}>
                        {simResult.wouldRun ? 'Would Execute' : 'Would Skip'}
                      </span>
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${simResult.triggerMatched ? 'pill-ok' : 'pill-decline'}`}>
                        Trigger {simResult.triggerMatched ? 'match' : 'miss'}
                      </span>
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${simResult.conditionsPassed ? 'pill-ok' : 'pill-decline'}`}>
                        Conditions {simResult.conditionsPassed ? 'pass' : 'fail'}
                      </span>
                      {simResult.variant && (
                        <span className="rounded-full bg-purple-500/15 text-purple-500 px-2.5 py-0.5 text-[11px] font-semibold">
                          Variant {simResult.variant}
                        </span>
                      )}
                    </div>

                    <div className="space-y-2">
                      {simResult.stepResults.map((s, idx) => (
                        <div key={idx} className="rounded-[12px] bg-[var(--bg-elevated)] px-3 py-2 text-[12px] border border-[var(--divider)]">
                          <span className="font-semibold text-[var(--text-primary)] mr-1.5">
                            {idx + 1}. {s.type.replace(/_/g, ' ')}
                          </span>
                          <span className="text-[var(--text-secondary)]">{s.summary}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </GlassCard>
        </div>
      </div>
    </div>
  );
}
