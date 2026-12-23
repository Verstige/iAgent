import { CallScriptPanel } from './CallScriptPanel';
import { VeteranReview } from './VeteranReview';
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  HeartPulse,
  Home,
  Landmark,
  Pill,
  Repeat,
  RotateCcw,
  Save,
  Search,
  Shield,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import { GOAL_OPTIONS, PIVOT_LADDER, US_STATES } from '../data/carriers';
import {
  loadCustomProfiles,
  PRELOADED_CLIENT_PROFILES,
  type ClientProfilePreset,
} from '../data/clientProfiles';
import { CONDITION_CATEGORIES, CONDITION_MAP, HEALTH_CONDITIONS } from '../data/conditions';
import { MEDICATIONS, MEDICATION_MAP } from '../data/medications';
import { CARRIER_EAPP_PORTALS } from '../data/portals';
import type {
  CoverageGoal,
  CrmClient,
  ExistingPolicyType,
  UnderwritingResult,
  WalkthroughMode,
  WalkthroughState,
} from '../types';
import { formatCurrency } from '../utils/storage';
import { BestFitModal } from './BestFitModal';
import { ContractProjectionCard } from './ContractProjectionCard';
import { CarrierDot, GlassCard, SegmentedControl, StatusPill } from './GlassUI';
import { LiveMatchRail } from './LiveMatchRail';
import { PolicyComparisonModal } from './PolicyComparisonModal';

const STEPS = [
  { label: 'Client & Goal', short: 'Basics' },
  { label: 'Health Snapshot', short: 'Health' },
  { label: 'Medications', short: 'Rx Meds' },
  { label: 'Best Match', short: 'Results' },
];

function GoalIcon({ name, className }: { name: string; className?: string }) {
  switch (name) {
    case 'home':
      return <Home className={className} />;
    case 'repeat':
      return <Repeat className={className} />;
    case 'heart-pulse':
      return <HeartPulse className={className} />;
    case 'trending-up':
      return <TrendingUp className={className} />;
    case 'zap':
      return <Zap className={className} />;
    case 'landmark':
      return <Landmark className={className} />;
    default:
      return <Shield className={className} />;
  }
}

export function WalkthroughView({
  state,
  result,
  clients = [],
  agentName = 'your insurance agent',
  onChange,
  onReset,
  onSaveToCrm,
  onToast,
}: {
  state: WalkthroughState;
  result: UnderwritingResult;
  clients?: CrmClient[];
  agentName?: string;
  onChange: (next: WalkthroughState) => void;
  onReset: () => void;
  onSaveToCrm: (createTask: boolean) => void;
  onToast?: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [callFocus, setCallFocus] = useState(false);
  useEffect(() => {
    if (callFocus) document.body.classList.add('call-focus-active');
    else document.body.classList.remove('call-focus-active');
    return () => document.body.classList.remove('call-focus-active');
  }, [callFocus]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setCallFocus(false); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  const [condSearch, setCondSearch] = useState('');
  const [condCategory, setCondCategory] = useState<string>('All');
  const [medSearch, setMedSearch] = useState('');
  const [createFollowUpTask, setCreateFollowUpTask] = useState(true);
  const [showBestFitModal, setShowBestFitModal] = useState(false);
  const [showComparisonModal, setShowComparisonModal] = useState(false);
  const allPresets = useMemo<ClientProfilePreset[]>(
    () => [...loadCustomProfiles(), ...PRELOADED_CLIENT_PROFILES],
    []
  );

  const loadExistingClient = (clientId: string) => {
    const client = clients.find((c) => c.id === clientId);
    if (!client) return;
    onChange({
      ...state,
      linkedClientId: client.id,
      clientName: client.name,
      clientPhone: client.phone,
      clientEmail: client.email,
      age: client.age,
      gender: client.gender,
      state: client.state,
      tobacco: client.tobacco,
      goal: client.goal,
      coverageAmount: client.coverageAmount,
      monthlyBudget: client.monthlyBudget,
      veteranProfile: client.veteranProfile,
      selectedConditions: [...client.conditions],
      followUpAnswers: { ...client.followUpAnswers },
      selectedMedications: [...client.medications],
      notes: client.notes,
    });
    onToast?.('Client Loaded', `${client.name} auto-filled into this contract.`, 'success');
  };

  const loadDemographicPreset = (presetId: string) => {
    const preset = allPresets.find((p) => p.id === presetId);
    if (!preset) return;
    onChange({
      ...state,
      age: preset.age,
      gender: preset.gender,
      state: preset.state,
      tobacco: preset.tobacco,
      goal: preset.goal,
      coverageAmount: preset.coverageAmount,
      monthlyBudget: preset.monthlyBudget,
      veteranProfile: preset.veteranProfile ? { ...preset.veteranProfile } : undefined,
      selectedConditions: [...preset.selectedConditions],
      followUpAnswers: { ...(preset.followUpAnswers || {}) },
      selectedMedications: [...(preset.selectedMedications || [])],
      notes: preset.notes || state.notes,
    });
    onToast?.('Preset Applied', `${preset.title} loaded.`, 'info');
  };

  const existing = state.existingPolicy || {
    hasPolicy: false,
    type: 'term' as ExistingPolicyType,
    monthlyPremium: 65,
    coverageAmount: 250000,
    yearsRemaining: 12,
  };

  const updateExisting = (patch: Partial<typeof existing>) => {
    setField('existingPolicy', { ...existing, ...patch });
  };

  const isTermGoal =
    state.goal === 'mortgage_protection' ||
    state.goal === 'level_term' ||
    state.goal === 'rop_term_iul' ||
    state.goal === 'fast_no_exam';

  const filteredConditions = useMemo(() => {
    const q = condSearch.trim().toLowerCase();
    return HEALTH_CONDITIONS.filter((c) => {
      if (condCategory !== 'All' && c.category !== condCategory) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        (c.keywords || []).some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [condSearch, condCategory]);

  const filteredMeds = useMemo(() => {
    const q = medSearch.trim().toLowerCase();
    if (!q) return MEDICATIONS.slice(0, 36);
    return MEDICATIONS.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
    ).slice(0, 48);
  }, [medSearch]);

  const setField = <K extends keyof WalkthroughState>(key: K, value: WalkthroughState[K]) => {
    onChange({ ...state, [key]: value });
  };

  const toggleCondition = (condId: string) => {
    const exists = state.selectedConditions.includes(condId);
    const nextConds = exists
      ? state.selectedConditions.filter((id) => id !== condId)
      : [...state.selectedConditions, condId];
    const nextFollowUps = { ...state.followUpAnswers };
    if (exists) delete nextFollowUps[condId];
    onChange({
      ...state,
      selectedConditions: nextConds,
      followUpAnswers: nextFollowUps,
    });
  };

  const toggleMed = (medName: string) => {
    const exists = state.selectedMedications.includes(medName);
    const nextMeds = exists
      ? state.selectedMedications.filter((m) => m !== medName)
      : [...state.selectedMedications, medName];
    onChange({ ...state, selectedMedications: nextMeds });
  };

  const handleGoalSelect = (goal: CoverageGoal) => {
    const opt = GOAL_OPTIONS.find((g) => g.id === goal);
    onChange({
      ...state,
      goal,
      coverageAmount: opt ? opt.defaultCoverage : state.coverageAmount,
    });
  };

  const goStep = (step: number) => {
    const clamped = Math.max(0, Math.min(3, step));
    setField('step', clamped);
    if (clamped === 3) {
      setShowBestFitModal(true);
    } else {
      setShowBestFitModal(false);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className={`flex flex-col gap-5 animate-in ${callFocus ? 'call-workspace' : ''}`}>
      {/* Header & Mode Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {state.mode === 'diy' ? 'Find Your Best Coverage' : 'New Contract & Walkthrough'}
          </h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
            {state.mode === 'diy'
              ? 'Answer a few simple questions to see your best-fit protection options.'
              : 'Load a CRM client or custom preset, run live underwriting, project cash value, and launch the e-app.'}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" aria-pressed={callFocus} onClick={() => setCallFocus(!callFocus)} className="primary-glass-btn rounded-full px-4 py-2 text-xs font-semibold">{callFocus ? 'Exit call focus' : 'Start call focus'}</button>
          <SegmentedControl<WalkthroughMode>
            size="sm"
            value={state.mode}
            onChange={(m) => setField('mode', m)}
            options={[
              { value: 'agent', label: 'Agent Copilot' },
              { value: 'diy', label: 'DIY Client View' },
            ]}
          />
          <button
            type="button"
            onClick={onReset}
            className="glass-btn rounded-full px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        </div>
      </div>

      {callFocus ? <div className="call-script-dock"><CallScriptPanel state={state} agentName={agentName} onStep={step => { setField('step', step); setShowBestFitModal(false); }} onExit={() => setCallFocus(false)} /></div> : null}
      {/* Stepper Bar */}
      <GlassCard className="p-2.5">
        <div className="grid grid-cols-4 gap-1.5">
          {STEPS.map((s, idx) => {
            const active = state.step === idx;
            const done = state.step > idx;
            return (
              <button
                key={s.label}
                type="button"
                onClick={() => goStep(idx)}
                className={`rounded-2xl px-2.5 py-2 flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  active
                    ? 'primary-glass-btn'
                    : done
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25'
                    : 'hover:bg-white/40 dark:hover:bg-white/5 text-[var(--text-secondary)]'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
                    active
                      ? 'bg-white/25 text-white'
                      : done
                      ? 'bg-emerald-500 text-white'
                      : 'bg-black/10 dark:bg-white/10'
                  }`}
                >
                  {done ? <Check className="w-3 h-3" /> : idx + 1}
                </span>
                <span className="text-[12.5px] font-semibold truncate hidden sm:inline">{s.label}</span>
                <span className="text-[11.5px] font-semibold truncate sm:hidden">{s.short}</span>
              </button>
            );
          })}
        </div>
      </GlassCard>

      {state.step === 0 ? <VeteranReview value={state.veteranProfile} onChange={v => setField('veteranProfile', v)} /> : null}
      {/* Mobile live-match summary strip */}
      {state.step < 3 && !callFocus ? (
        <div className="lg:hidden">
          <GlassCard variant="strong" className="px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <CarrierDot carrierId={result.primaryPick.carrierId} size="md" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Live #1 Match · Rung {result.pivotStep}/5
                </p>
                <p className="text-[13.5px] font-bold truncate">
                  {result.primaryPick.carrier.name} — {result.primaryPick.productTier}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => goStep(3)}
              className="text-[12px] font-semibold text-[var(--accent)] shrink-0 cursor-pointer"
            >
              Details
            </button>
          </GlassCard>
        </div>
      ) : null}

      {/* Main Split Workspace */}
      <div className={`grid grid-cols-1 gap-5 items-start ${callFocus ? '' : 'lg:grid-cols-12'}`}>
        <div className={callFocus ? 'flex flex-col gap-5' : state.step === 3 ? 'lg:col-span-12 flex flex-col gap-5' : 'lg:col-span-8 flex flex-col gap-5'}>
          {/* STEP 0: BASICS & GOAL */}
          {state.step === 0 ? (
            <GlassCard className="p-5 md:p-6 flex flex-col gap-6">
              {state.mode === 'agent' ? (
                <div className="rounded-2xl p-4 glass-subtle border border-[var(--divider)] flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11.5px] font-bold uppercase tracking-wider text-[var(--accent)] inline-flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" /> Quick Auto-Fill (No Re-Typing)
                    </span>
                    {state.linkedClientId ? (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                        Linked: {state.clientName || 'CRM Client'}
                        <button
                          type="button"
                          onClick={() => setField('linkedClientId', undefined)}
                          className="hover:text-white cursor-pointer"
                          title="Unlink CRM client"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
                        Load Existing CRM Client
                      </label>
                      <select
                        className="glass-input !py-2 !text-[12.5px]"
                        value={state.linkedClientId || ''}
                        onChange={(e) => {
                          if (e.target.value) loadExistingClient(e.target.value);
                        }}
                      >
                        <option value="">Choose a client to auto-fill…</option>
                        {clients.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.age} · {c.state} · {formatCurrency(c.coverageAmount)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
                        Load Demographic / Custom Preset
                      </label>
                      <select
                        className="glass-input !py-2 !text-[12.5px]"
                        defaultValue=""
                        onChange={(e) => {
                          if (e.target.value) {
                            loadDemographicPreset(e.target.value);
                            e.target.value = '';
                          }
                        }}
                      >
                        <option value="">Choose a preset profile…</option>
                        {allPresets.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.isCustom ? '★ ' : ''}{p.title} ({p.age} · ${p.monthlyBudget}/mo)
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5">
                    {state.mode === 'diy' ? 'Your Name (optional)' : 'Client Name'}
                  </label>
                  <input
                    className="glass-input"
                    placeholder="e.g., Maria Santos"
                    value={state.clientName}
                    onChange={(e) => setField('clientName', e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5">
                      Age
                    </label>
                    <input
                      type="number"
                      min={18}
                      max={95}
                      className="glass-input"
                      value={state.age}
                      onChange={(e) => setField('age', Number(e.target.value) || 18)}
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5">
                      State
                    </label>
                    <select
                      className="glass-input"
                      value={state.state}
                      onChange={(e) => setField('state', e.target.value)}
                    >
                      {US_STATES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5">
                    Phone (for CRM packet)
                  </label>
                  <input
                    className="glass-input"
                    placeholder="(555) 555-0100"
                    value={state.clientPhone}
                    onChange={(e) => setField('clientPhone', e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5">
                    Email (optional)
                  </label>
                  <input
                    className="glass-input"
                    placeholder="client@example.com"
                    value={state.clientEmail}
                    onChange={(e) => setField('clientEmail', e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5">
                    Gender
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['female', 'male', 'other'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setField('gender', g)}
                        className={`rounded-2xl py-2 text-[13px] font-semibold capitalize cursor-pointer transition-all ${
                          state.gender === g
                            ? 'primary-glass-btn'
                            : 'glass-subtle hover:bg-white/60 dark:hover:bg-white/10'
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5">
                    Tobacco / Nicotine Use
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'non_smoker', label: 'Non-Smoker' },
                      { id: 'smoker', label: 'Smoker' },
                      { id: 'recent_quit', label: 'Quitting' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setField('tobacco', opt.id as WalkthroughState['tobacco'])}
                        className={`rounded-2xl py-2 text-[12px] font-semibold cursor-pointer transition-all ${
                          state.tobacco === opt.id
                            ? 'primary-glass-btn'
                            : 'glass-subtle hover:bg-white/60 dark:hover:bg-white/10'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {state.tobacco === 'recent_quit' ? (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1.5 font-medium">
                      Tip: Americo Eagle Premier gives smokers non-smoker rates for 3 yrs if they quit.
                    </p>
                  ) : null}
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-2">
                  {state.mode === 'diy' ? 'What matters most to you?' : 'Primary Coverage Goal'}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {GOAL_OPTIONS.map((g) => {
                    const active = state.goal === g.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => handleGoalSelect(g.id)}
                        className={`rounded-2xl p-3.5 text-left flex items-start gap-3 cursor-pointer transition-all border ${
                          active
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)] shadow-sm'
                            : 'glass-subtle border-transparent hover:border-[var(--divider)]'
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            active ? 'bg-[var(--accent)] text-white' : 'bg-black/5 dark:bg-white/10 text-[var(--text-secondary)]'
                          }`}
                        >
                          <GoalIcon name={g.icon} className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-bold leading-snug">{g.label}</p>
                          <p className="text-[11.5px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                            {state.mode === 'diy' ? g.clientDescription : g.description}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-1">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[12px] font-semibold text-[var(--text-secondary)]">
                      Target Coverage Amount
                    </label>
                    <span className="text-[14px] font-bold text-[var(--accent)]">
                      {formatCurrency(state.coverageAmount)}
                    </span>
                  </div>
                  <input
                    type="range"
                    className="ios-slider w-full"
                    min={isTermGoal ? 50000 : 5000}
                    max={isTermGoal ? 1000000 : 50000}
                    step={isTermGoal ? 25000 : 1000}
                    value={Math.min(
                      isTermGoal ? 1000000 : 50000,
                      Math.max(isTermGoal ? 50000 : 5000, state.coverageAmount)
                    )}
                    onChange={(e) => setField('coverageAmount', Number(e.target.value))}
                  />
                  <div className="flex justify-between text-[10.5px] text-[var(--text-muted)] mt-1">
                    <span>{isTermGoal ? '$50k' : '$5k'}</span>
                    <span>{isTermGoal ? '$1M' : '$50k'}</span>
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[12px] font-semibold text-[var(--text-secondary)]">
                      Comfort Monthly Budget
                    </label>
                    <span className="text-[14px] font-bold text-[var(--accent)]">
                      ${state.monthlyBudget}/mo
                    </span>
                  </div>
                  <input
                    type="range"
                    className="ios-slider w-full"
                    min={25}
                    max={400}
                    step={5}
                    value={state.monthlyBudget}
                    onChange={(e) => setField('monthlyBudget', Number(e.target.value))}
                  />
                  <div className="flex justify-between text-[10.5px] text-[var(--text-muted)] mt-1">
                    <span>$25/mo</span>
                    <span>$400/mo</span>
                  </div>
                </div>
              </div>

              {/* Existing Policy Check + Visual Comparison Launcher */}
              <div className="rounded-2xl p-4 glass-subtle border border-[var(--divider)] flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[13.5px] font-bold flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-emerald-500" />
                      {state.mode === 'diy'
                        ? 'Do you currently have a life insurance policy?'
                        : 'Does the client currently have a policy?'}
                    </p>
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      Pull up an interactive Term vs Whole Life vs IUL (S&amp;P 500®) comparison chart.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateExisting({ hasPolicy: false })}
                      className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer transition-all ${
                        !existing.hasPolicy ? 'primary-glass-btn' : 'glass-btn'
                      }`}
                    >
                      No
                    </button>
                    <button
                      type="button"
                      onClick={() => updateExisting({ hasPolicy: true })}
                      className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer transition-all ${
                        existing.hasPolicy ? 'primary-glass-btn' : 'glass-btn'
                      }`}
                    >
                      Yes, Has Policy
                    </button>
                  </div>
                </div>

                {existing.hasPolicy ? (
                  <div className="flex flex-col gap-3 pt-2 border-t border-[var(--divider)] animate-in">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[10.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
                          Current Policy Type
                        </label>
                        <select
                          className="glass-input !py-2 !text-[12.5px]"
                          value={existing.type}
                          onChange={(e) =>
                            updateExisting({ type: e.target.value as ExistingPolicyType })
                          }
                        >
                          <option value="term">Term Life (Expires)</option>
                          <option value="whole_life">Whole Life</option>
                          <option value="group_work">Work / Group Life</option>
                          <option value="other">Other Policy</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
                          Current Monthly ($/mo)
                        </label>
                        <input
                          type="number"
                          min={10}
                          className="glass-input !py-2 !text-[12.5px]"
                          value={existing.monthlyPremium}
                          onChange={(e) =>
                            updateExisting({ monthlyPremium: Number(e.target.value) || 0 })
                          }
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
                          {existing.type === 'term' ? 'Years Left' : 'Current Coverage ($)'}
                        </label>
                        {existing.type === 'term' ? (
                          <input
                            type="number"
                            min={1}
                            max={40}
                            className="glass-input !py-2 !text-[12.5px]"
                            value={existing.yearsRemaining || 12}
                            onChange={(e) =>
                              updateExisting({ yearsRemaining: Number(e.target.value) || 10 })
                            }
                          />
                        ) : (
                          <input
                            type="number"
                            min={5000}
                            step={5000}
                            className="glass-input !py-2 !text-[12.5px]"
                            value={existing.coverageAmount}
                            onChange={(e) =>
                              updateExisting({ coverageAmount: Number(e.target.value) || 25000 })
                            }
                          />
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11.5px] text-[var(--text-secondary)]">
                        Compare side-by-side cash value, 0% market floor &amp; lifetime benefits.
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowComparisonModal(true)}
                        className="primary-glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <TrendingUp className="w-3.5 h-3.5" />
                        Open Comparison Chart
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </GlassCard>
          ) : null}

          {/* STEP 1: HEALTH SNAPSHOT */}
          {state.step === 1 ? (
            <GlassCard className="p-5 md:p-6 flex flex-col gap-5">
              <div>
                <h2 className="text-[17px] font-bold flex items-center gap-2">
                  <HeartPulse className="w-5 h-5 text-rose-500" />
                  {state.mode === 'diy'
                    ? 'Have you been diagnosed with any of these?'
                    : 'Health Conditions & Knockout Screen'}
                </h2>
                <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
                  Tap everything that applies. Follow-up timing questions appear right underneath so the
                  match stays accurate.
                </p>
              </div>

              {/* Extra GI-Everywhere quick toggles (from p17) */}
              <div className="rounded-2xl p-3.5 bg-amber-500/10 border border-amber-500/25 flex flex-col gap-2.5">
                <p className="text-[12px] font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4" />
                  Quick Guaranteed-Issue Check (other p.17 triggers)
                </p>
                <div className="flex flex-wrap gap-2">
                  {[
                    { key: 'pulmonaryFibrosis', label: 'Pulmonary fibrosis' },
                    { key: 'mentalIncapacity', label: 'Mental incapacity' },
                    { key: 'boneMarrowTransplant', label: 'Bone-marrow transplant' },
                  ].map((item) => {
                    const k = item.key as keyof WalkthroughState['extraGIEverywhere'];
                    const active = state.extraGIEverywhere[k];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() =>
                          onChange({
                            ...state,
                            extraGIEverywhere: {
                              ...state.extraGIEverywhere,
                              [k]: !active,
                            },
                          })
                        }
                        className={`rounded-full px-3 py-1.5 text-[12px] font-semibold cursor-pointer transition-all border ${
                          active
                            ? 'bg-rose-500 text-white border-rose-500'
                            : 'glass-subtle hover:bg-white/60 dark:hover:bg-white/10'
                        }`}
                      >
                        {active ? '✓ ' : '+ '}
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Search & Category Filter */}
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    className="glass-input pl-9"
                    placeholder="Search condition (e.g., CHF, cancer, COPD, insulin, stent)..."
                    value={condSearch}
                    onChange={(e) => setCondSearch(e.target.value)}
                  />
                </div>
                <select
                  className="glass-input sm:w-[210px]"
                  value={condCategory}
                  onChange={(e) => setCondCategory(e.target.value)}
                >
                  <option value="All">All Categories (35)</option>
                  {CONDITION_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {/* Selected chips + follow-up questions */}
              {state.selectedConditions.length > 0 ? (
                <div className="flex flex-col gap-3 rounded-2xl p-3.5 glass-subtle">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-bold">
                      Selected ({state.selectedConditions.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({ ...state, selectedConditions: [], followUpAnswers: {} })
                      }
                      className="text-[11px] font-semibold text-rose-500 hover:underline cursor-pointer"
                    >
                      Clear all
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {state.selectedConditions.map((id) => {
                      const c = CONDITION_MAP.get(id);
                      if (!c) return null;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => toggleCondition(id)}
                          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-semibold bg-[var(--accent)] text-white cursor-pointer"
                        >
                          {c.name}
                          <X className="w-3 h-3" />
                        </button>
                      );
                    })}
                  </div>

                  {/* Smart follow-up prompts */}
                  {state.selectedConditions
                    .map((id) => CONDITION_MAP.get(id))
                    .filter((c) => c && c.followUp)
                    .map((c) => (
                      <div
                        key={`fu-${c!.id}`}
                        className="rounded-xl p-3 bg-white/60 dark:bg-white/5 border border-[var(--glass-border-outer)]"
                      >
                        <p className="text-[12px] font-bold text-[var(--text-primary)]">
                          {c!.name}:{' '}
                          <span className="font-medium text-[var(--text-secondary)]">
                            {c!.followUp!.prompt}
                          </span>
                        </p>
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {c!.followUp!.options.map((opt) => {
                            const selected = state.followUpAnswers[c!.id] === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  onChange({
                                    ...state,
                                    followUpAnswers: {
                                      ...state.followUpAnswers,
                                      [c!.id]: opt.value,
                                    },
                                  })
                                }
                                className={`rounded-full px-3 py-1 text-[11.5px] font-semibold cursor-pointer transition-all border ${
                                  selected
                                    ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                                    : 'glass-subtle hover:bg-white/70 dark:hover:bg-white/10'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                </div>
              ) : null}

              {/* Condition Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[380px] overflow-y-auto pr-1">
                {filteredConditions.map((cond) => {
                  const selected = state.selectedConditions.includes(cond.id);
                  return (
                    <button
                      key={cond.id}
                      type="button"
                      onClick={() => toggleCondition(cond.id)}
                      className={`rounded-2xl p-3 text-left flex items-start justify-between gap-2 cursor-pointer transition-all border ${
                        selected
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                          : 'glass-subtle border-transparent hover:border-[var(--divider)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold leading-snug">{cond.name}</p>
                        <p className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                          {cond.alwaysGI
                            ? 'All 4 FE decline → Guaranteed Issue'
                            : state.mode === 'diy'
                            ? cond.category
                            : `Pivot: ${cond.pivotTo}`}
                        </p>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 border ${
                          selected
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                            : 'border-[var(--text-muted)]/40'
                        }`}
                      >
                        {selected ? <Check className="w-3 h-3" /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Term / Mortgage Protection specific knockouts (p28) */}
              {isTermGoal ? (
                <div className="rounded-2xl p-4 bg-sky-500/10 border border-sky-500/25 flex flex-col gap-3">
                  <div>
                    <h3 className="text-[13.5px] font-bold flex items-center gap-2">
                      <Home className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      Mortgage Protection / Term Knockouts
                    </h3>
                    <p className="text-[11.5px] text-[var(--text-secondary)] mt-0.5">
                      Applies to Americo HMS / CBO and Mutual of Omaha TLE / IULE.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {[
                      {
                        key: 'americoAnyYes',
                        label: 'Any "Yes" on Americo instant-app health Qs',
                      },
                      { key: 'duiReckless5Yr', label: 'DUI / DWI or reckless driving (5 yrs)' },
                      { key: 'alcoholDrug10Yr', label: 'Alcohol / drug use or treatment (10 yrs)' },
                      { key: 'felony10Yr', label: 'Felony conviction (10 yrs)' },
                      { key: 'highBpHospital5Yr', label: 'Hospitalized for high BP (5 yrs)' },
                      { key: 'tableRatingAbove4', label: 'Table rating above Table 4' },
                      { key: 'overBuildChart', label: 'Over carrier build chart' },
                    ].map((flag) => {
                      const k = flag.key as keyof WalkthroughState['termFlags'];
                      const active = state.termFlags[k];
                      return (
                        <button
                          key={flag.key}
                          type="button"
                          onClick={() =>
                            onChange({
                              ...state,
                              termFlags: { ...state.termFlags, [k]: !active },
                            })
                          }
                          className={`rounded-xl px-3 py-2 text-left text-[12px] font-semibold flex items-center gap-2 cursor-pointer transition-all border ${
                            active
                              ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                              : 'glass-subtle border-transparent hover:border-[var(--divider)]'
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                              active ? 'bg-rose-500 border-rose-500 text-white' : 'border-[var(--text-muted)]/40'
                            }`}
                          >
                            {active ? <Check className="w-3 h-3" /> : null}
                          </span>
                          <span className="leading-snug">{flag.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </GlassCard>
          ) : null}

          {/* STEP 2: MEDICATIONS */}
          {state.step === 2 ? (
            <GlassCard className="p-5 md:p-6 flex flex-col gap-5">
              <div>
                <h2 className="text-[17px] font-bold flex items-center gap-2">
                  <Pill className="w-5 h-5 text-violet-500" />
                  {state.mode === 'diy'
                    ? 'Current Prescription Medications'
                    : 'Knockout Medications Checker (~190+ Drugs)'}
                </h2>
                <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
                  Search any medication the client mentions. Flags Mutual of Omaha, Americo, Corebridge,
                  and Transamerica instantly (including Eliquis &amp; Xarelto term knockouts).
                </p>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  className="glass-input pl-9"
                  placeholder="Type medication name or condition (e.g., Eliquis, Entresto, Spiriva, Lantus, Biktarvy)..."
                  value={medSearch}
                  onChange={(e) => setMedSearch(e.target.value)}
                />
              </div>

              {state.selectedMedications.length > 0 ? (
                <div className="rounded-2xl p-3.5 glass-subtle flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-bold">
                      Selected Medications ({state.selectedMedications.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setField('selectedMedications', [])}
                      className="text-[11px] font-semibold text-rose-500 hover:underline cursor-pointer"
                    >
                      Clear all
                    </button>
                  </div>
                  <div className="flex flex-col gap-2">
                    {state.selectedMedications.map((medName) => {
                      const med = MEDICATION_MAP.get(medName.toLowerCase());
                      if (!med) return null;
                      return (
                        <div
                          key={medName}
                          className="rounded-xl p-2.5 bg-white/60 dark:bg-white/5 border border-[var(--glass-border-outer)] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-[13px] font-bold">{med.name}</span>
                              <span className="text-[11px] text-[var(--text-muted)]">{med.category}</span>
                            </div>
                            {med.termFlag ? (
                              <p className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold mt-0.5">
                                ⚠ {med.termFlag}
                              </p>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <StatusPill status={med.moo} label={`MoO: ${med.moo === 'decline' ? 'NO' : 'CHK'}`} size="xs" />
                            <StatusPill
                              status={med.americo}
                              label={`AM: ${med.americo === 'decline' ? 'NO' : med.americo === 'depends' ? 'CHK' : '—'}`}
                              size="xs"
                            />
                            <StatusPill
                              status={med.corebridge}
                              label={`CB: ${med.corebridge === 'decline' ? 'NO' : med.corebridge === 'depends' ? 'CHK' : '—'}`}
                              size="xs"
                            />
                            <StatusPill
                              status={med.transamerica}
                              label={`TA: ${med.transamerica === 'decline' ? 'NO' : med.transamerica === 'depends' ? 'CHK' : '—'}`}
                              size="xs"
                            />
                            <button
                              type="button"
                              onClick={() => toggleMed(med.name)}
                              className="p-1 text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                              aria-label={`Remove ${med.name}`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[380px] overflow-y-auto pr-1">
                {filteredMeds.map((med) => {
                  const selected = state.selectedMedications.includes(med.name);
                  return (
                    <button
                      key={med.name}
                      type="button"
                      onClick={() => toggleMed(med.name)}
                      className={`rounded-2xl p-3 text-left flex items-center justify-between gap-2 cursor-pointer transition-all border ${
                        selected
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                          : 'glass-subtle border-transparent hover:border-[var(--divider)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold truncate">
                          {med.name}
                          {med.termFlag ? (
                            <span className="ml-1.5 text-[10px] text-rose-500 font-bold">TERM</span>
                          ) : null}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">{med.category}</p>
                      </div>
                      <StatusPill
                        status={med.moo}
                        label={med.moo === 'decline' ? 'MoO NO' : 'MoO CHK'}
                        size="xs"
                      />
                    </button>
                  );
                })}
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1.5">
                  Call Notes / Extra Medications Not Listed
                </label>
                <textarea
                  rows={2}
                  className="glass-input resize-none"
                  placeholder="Write down dosages, doctors, fill dates, or follow-up details..."
                  value={state.notes}
                  onChange={(e) => setField('notes', e.target.value)}
                />
              </div>
            </GlassCard>
          ) : null}

          {/* STEP 3: FULL RESULTS GAME PLAN */}
          {state.step === 3 ? (
            <div className="flex flex-col gap-5">
              {/* Quick Re-open Live Quote Pop-Up Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 glass-subtle rounded-2xl px-4 py-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Sparkles className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  <p className="text-[13px] font-semibold truncate">
                    Live Estimate: <span className="tabular-nums font-bold">${state.monthlyBudget}/mo</span> ·{' '}
                    <span className="tabular-nums font-bold text-emerald-500 dark:text-emerald-400">
                      {formatCurrency(state.monthlyBudget * 12)} AP
                    </span>{' '}
                    · <span className="tabular-nums">{formatCurrency(state.coverageAmount)}</span> face
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowComparisonModal(true)}
                    className="glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-500" /> Compare Policy Chart
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBestFitModal(true)}
                    className="primary-glass-btn rounded-full px-4 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Adjust Quote Window
                  </button>
                </div>
              </div>

              {/* GI or Term Pivot Alert Banner */}
              {result.giTriggered ? (
                <GlassCard className="p-5 border-amber-500/40 bg-amber-500/12 flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="w-11 h-11 rounded-2xl bg-amber-500/20 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-6 h-6" />
                  </div>
                  <div className="flex-1">
                    <h3 className="text-[16px] font-bold">
                      {state.mode === 'diy'
                        ? 'Best Path: Guaranteed Acceptance Whole Life'
                        : 'Declined Everywhere → Go Straight to Guaranteed Issue'}
                    </h3>
                    <p className="text-[13px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                      Triggers: <strong>{result.giTriggers.join(', ')}</strong>. No exam, no health
                      questions, 2-year graded benefit.
                    </p>
                  </div>
                </GlassCard>
              ) : null}

              {result.termPivotSuggested && result.termPivotAdvice ? (
                <GlassCard className="p-4 border-sky-500/35 bg-sky-500/10 flex items-start gap-3">
                  <Home className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                  <p className="text-[13px] leading-snug">
                    <strong>Term Pivot Rule:</strong> {result.termPivotAdvice}
                  </p>
                </GlassCard>
              ) : null}

              {/* Top 3 Recommendations Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  { label: '#1 Primary Pick', ev: result.primaryPick, featured: true },
                  { label: '#2 Backup Option', ev: result.backupPick, featured: false },
                  { label: '#3 Fallback / Pivot', ev: result.fallbackPick, featured: false },
                ]
                  .filter((x) => Boolean(x.ev))
                  .map(({ label, ev, featured }) => {
                    if (!ev) return null;
                    return (
                      <GlassCard
                        key={label}
                        variant={featured ? 'strong' : 'default'}
                        className="p-5 flex flex-col gap-3 relative overflow-hidden"
                      >
                        <div
                          className="absolute top-0 left-0 right-0 h-1.5"
                          style={{ background: ev.carrier.accent }}
                        />
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span
                            className="text-[11px] font-bold uppercase tracking-wider"
                            style={{ color: ev.carrier.accent }}
                          >
                            {label}
                          </span>
                          <StatusPill
                            status={ev.isGI ? 'depends' : ev.status}
                            label={ev.isGI ? 'GI' : undefined}
                            size="xs"
                          />
                        </div>
                        <div>
                          <h3 className="text-xl font-bold">{ev.carrier.name}</h3>
                          <p className="text-[13px] font-semibold text-[var(--text-secondary)]">
                            {ev.productTier}
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                            AM Best {ev.carrier.amBest} · {ev.carrier.founded}
                          </p>
                        </div>
                        <p className="text-[12.5px] leading-snug text-[var(--text-primary)]">
                          {ev.headline}
                        </p>
                        {state.mode === 'agent' ? (
                          <div className="rounded-xl p-3 glass-subtle text-[12px] italic leading-snug">
                            “{ev.carrier.pitch}”
                          </div>
                        ) : null}
                        {ev.reasons.length > 0 ? (
                          <ul className="space-y-1 text-[12px] text-[var(--text-secondary)]">
                            {ev.reasons.slice(0, 2).map((r) => (
                              <li key={r} className="flex items-start gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                                <span>{r}</span>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </GlassCard>
                    );
                  })}
              </div>

              {/* Action Checklist & Save to CRM Bar */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <GlassCard className="p-5 lg:col-span-7 flex flex-col gap-3">
                  <h3 className="text-[15px] font-bold flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-[var(--accent)]" />
                    {state.mode === 'diy' ? 'Next Steps' : 'Call Action Game Plan'}
                  </h3>
                  <ul className="space-y-2">
                    {result.actionChecklist.map((item) => (
                      <li
                        key={item}
                        className="glass-subtle rounded-2xl px-3.5 py-2.5 text-[13px] flex items-start gap-2.5"
                      >
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </GlassCard>

                <GlassCard variant="strong" className="p-5 lg:col-span-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <h3 className="text-[15px] font-bold flex items-center gap-2">
                      <Save className="w-4 h-4 text-[var(--accent)]" />
                      Save to CRM &amp; Contract Packet
                    </h3>
                    <p className="text-[12.5px] text-[var(--text-secondary)] leading-snug">
                      Creates a client card with all health answers, meds, recommended carrier, and a
                      copy-ready contract sheet for carrier e-apps.
                    </p>
                    <label className="flex items-center gap-2 text-[12.5px] font-medium pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createFollowUpTask}
                        onChange={(e) => setCreateFollowUpTask(e.target.checked)}
                        className="accent-[var(--accent)] w-4 h-4"
                      />
                      Auto-create follow-up reminder task for today
                    </label>
                  </div>
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => onSaveToCrm(createFollowUpTask)}
                      className="primary-glass-btn rounded-2xl py-3 px-4 text-[14px] font-semibold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      {state.linkedClientId ? 'Update Linked CRM Client' : 'Save Client to CRM'}
                    </button>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <a
                        href={CARRIER_EAPP_PORTALS[result.primaryPick.carrierId].url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="glass-btn rounded-xl py-2.5 px-3 text-[12px] font-semibold flex items-center justify-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[var(--accent)]" />
                        Open {result.primaryPick.carrier.shortName} E-App
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          const condList =
                            state.selectedConditions
                              .map((id) => CONDITION_MAP.get(id)?.name || id)
                              .join(', ') || 'None';
                          const packet = [
                            `=== CONTRACT E-APP SUMMARY ===`,
                            `Client: ${state.clientName || 'Client'}`,
                            `Age / Gender / State: ${state.age} / ${state.gender} / ${state.state}`,
                            `Phone: ${state.clientPhone || '—'} · Email: ${state.clientEmail || '—'}`,
                            `Tobacco: ${state.tobacco}`,
                            `Target Carrier: ${result.primaryPick.carrier.name} (${result.primaryPick.productTier})`,
                            `Coverage: ${formatCurrency(state.coverageAmount)} · Budget: $${state.monthlyBudget}/mo`,
                            `Conditions: ${condList}`,
                            `Medications: ${state.selectedMedications.join(', ') || 'None'}`,
                            `Notes: ${state.notes || '—'}`,
                          ].join('\n');
                          navigator.clipboard?.writeText(packet).then(
                            () => onToast?.('E-App Summary Copied', 'Ready to paste into carrier portal.', 'success'),
                            () => onToast?.('Copy unavailable', 'Please copy from the Contract Sheet.', 'warning')
                          );
                        }}
                        className="glass-btn rounded-xl py-2.5 px-3 text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ClipboardCopy className="w-3.5 h-3.5 text-emerald-500" />
                        Copy E-App Summary
                      </button>
                    </div>
                  </div>
                </GlassCard>
              </div>

              {/* Live Integrated Demographic Gradient Projection Chart */}
              <ContractProjectionCard
                age={state.age}
                monthlyBudget={state.monthlyBudget}
                coverageAmount={state.coverageAmount}
                goal={state.goal}
              />

              {/* Interactive Pivot Ladder (p29) */}
              <GlassCard className="p-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-[15px] font-bold">The Pivot Ladder</h3>
                  <span className="text-[12px] font-semibold text-[var(--accent)]">
                    Client sits on Step {result.pivotStep} of 5
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
                  {PIVOT_LADDER.map((rung) => {
                    const active = rung.step === result.pivotStep;
                    return (
                      <div
                        key={rung.step}
                        className={`rounded-2xl p-3.5 transition-all border ${
                          active
                            ? 'glass-strong scale-[1.02]'
                            : 'glass-subtle opacity-65'
                        }`}
                        style={{
                          borderColor: active ? rung.color : undefined,
                          boxShadow: active ? `0 0 0 2px ${rung.color}33` : undefined,
                        }}
                      >
                        <div className="flex items-center justify-between mb-1.5">
                          <span
                            className="w-6 h-6 rounded-full text-white text-[11px] font-bold flex items-center justify-center"
                            style={{ background: rung.color }}
                          >
                            {rung.step}
                          </span>
                          {active ? (
                            <span
                              className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full text-white"
                              style={{ background: rung.color }}
                            >
                              Here
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[12.5px] font-bold leading-snug">{rung.title}</p>
                        <p className="text-[11px] text-[var(--text-secondary)] mt-1 leading-snug">
                          {rung.detail}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </GlassCard>

              {/* Full 5-Carrier Breakdown Table */}
              <GlassCard className="p-5">
                <h3 className="text-[15px] font-bold mb-3">All 5 Carriers — Underwriting Breakdown</h3>
                <div className="flex flex-col gap-3">
                  {result.evaluations.map((ev) => (
                    <div key={ev.carrierId} className="glass-subtle rounded-2xl p-4 flex flex-col gap-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <CarrierDot carrierId={ev.carrierId} size="lg" />
                          <div>
                            <p className="text-[14.5px] font-bold">
                              #{ev.rank} {ev.carrier.name}{' '}
                              <span className="text-[12px] font-medium text-[var(--text-muted)]">
                                · AM Best {ev.carrier.amBest}
                              </span>
                            </p>
                            <p className="text-[12px] text-[var(--text-secondary)]">{ev.productTier}</p>
                          </div>
                        </div>
                        <StatusPill
                          status={ev.isGI ? 'depends' : ev.status}
                          label={ev.isGI ? 'GUARANTEED ISSUE' : undefined}
                        />
                      </div>

                      {ev.conditionHits.length > 0 ? (
                        <div className="flex flex-col gap-1.5 pl-1">
                          {ev.conditionHits.map((h) => (
                            <div
                              key={h.conditionName}
                              className="flex flex-wrap items-center gap-2 text-[12px]"
                            >
                              <StatusPill status={h.status} size="xs" />
                              <span className="font-semibold">{h.conditionName}:</span>
                              <span className="text-[var(--text-secondary)]">{h.detail}</span>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {ev.medicationHits.length > 0 ? (
                        <div className="flex flex-col gap-1.5 pl-1">
                          {ev.medicationHits.map((m) => (
                            <div
                              key={m.medicationName}
                              className="flex flex-wrap items-center gap-2 text-[12px]"
                            >
                              <StatusPill status={m.status} size="xs" />
                              <span className="font-semibold">Rx {m.medicationName}:</span>
                              <span className="text-[var(--text-secondary)]">{m.note}</span>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {ev.termWarnings.length > 0 ? (
                        <div className="rounded-xl p-2.5 bg-rose-500/10 border border-rose-500/20 text-[12px] text-rose-700 dark:text-rose-300 space-y-1">
                          {ev.termWarnings.map((w) => (
                            <p key={w}>• {w}</p>
                          ))}
                        </div>
                      ) : null}

                      {ev.warnings.length > 0 ? (
                        <div className="text-[11.5px] text-[var(--text-muted)] space-y-0.5">
                          {ev.warnings.map((w) => (
                            <p key={w}>Note: {w}</p>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </GlassCard>
            </div>
          ) : null}

          {/* Bottom Navigation Buttons */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              disabled={state.step === 0}
              onClick={() => goStep(state.step - 1)}
              className={`glass-btn rounded-full px-5 py-2.5 text-[13.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                state.step === 0 ? 'opacity-40 pointer-events-none' : ''
              }`}
            >
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
            {state.step < 3 && !callFocus ? (
              <button
                type="button"
                onClick={() => goStep(state.step + 1)}
                className="primary-glass-btn rounded-full px-6 py-2.5 text-[13.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {state.step === 2 ? 'See Best Match' : 'Continue'}
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => goStep(0)}
                className="glass-btn rounded-full px-5 py-2.5 text-[13.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                Edit Answers
              </button>
            )}
          </div>
        </div>

        {/* Right Sticky Live Match Rail (Desktop, Steps 0–2) */}
        {state.step < 3 && !callFocus ? (
          <div className="hidden lg:block lg:col-span-4">
            <LiveMatchRail result={result} mode={state.mode} onJumpToResults={() => goStep(3)} />
          </div>
        ) : null}
      </div>

      {/* Frosted Best-Fit Policy Pop-Up with Real-Time Monthly ↔ Annual ↔ Coverage Adjuster */}
      {showBestFitModal ? (
        <BestFitModal
          state={state}
          result={result}
          onAdjustBudget={(monthlyBudget, coverageAmount) =>
            onChange({ ...state, monthlyBudget, coverageAmount })
          }
          onOpenComparison={() => {
            setShowBestFitModal(false);
            setShowComparisonModal(true);
          }}
          onSaveToCrm={onSaveToCrm}
          onClose={() => setShowBestFitModal(false)}
        />
      ) : null}

      {/* Interactive Term vs Whole Life vs IUL (S&P 500®) Comparison Chart Modal */}
      {showComparisonModal ? (
        <PolicyComparisonModal
          startAge={state.age}
          initialMonthly={existing.hasPolicy ? Math.max(state.monthlyBudget, existing.monthlyPremium) : state.monthlyBudget}
          initialCoverage={existing.hasPolicy ? existing.coverageAmount : state.coverageAmount}
          existingType={existing.hasPolicy ? existing.type : 'term'}
          existingYearsLeft={existing.yearsRemaining}
          onClose={() => setShowComparisonModal(false)}
        />
      ) : null}
    </div>
  );
}
