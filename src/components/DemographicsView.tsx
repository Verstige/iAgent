import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookmarkPlus,
  CalendarClock,
  CheckCircle2,
  HeartPulse,
  MessageSquareQuote,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { CARRIERS, GOAL_OPTIONS, US_STATES } from '../data/carriers';
import {
  loadCustomProfiles,
  saveCustomProfiles,
  type ClientProfilePreset,
  type ProfileSegment,
} from '../data/clientProfiles';
import {
  AGE_BAND_ANALYTICS,
  FUNERAL_COST_TIERS,
  getSuggestedDraftDate,
  MARKET_SEGMENTS,
  RESEARCH_HEADLINES,
  SSA_DRAFT_SCHEDULE,
} from '../data/demographicsData';
import type { CoverageGoal } from '../types';
import { formatCurrency, uid } from '../utils/storage';
import { CarrierDot, GlassCard } from './GlassUI';

export function DemographicsView({
  onLaunchProfile,
  onToast,
}: {
  onLaunchProfile: (preset: ClientProfilePreset) => void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [selectedBandId, setSelectedBandId] = useState<string>('55_59');
  const [mounted, setMounted] = useState(false);

  // Interactive Live Persona & Preset Builder state
  const [presetTitle, setPresetTitle] = useState('');
  const [age, setAge] = useState(56);
  const [gender, setGender] = useState<'female' | 'male' | 'other'>('female');
  const [stateCode, setStateCode] = useState('TX');
  const [tobacco, setTobacco] = useState<'non_smoker' | 'smoker' | 'recent_quit'>('non_smoker');
  const [goal, setGoal] = useState<CoverageGoal>('final_expense');
  const [monthlyIncome, setMonthlyIncome] = useState(2100);
  const [monthlyBudget, setMonthlyBudget] = useState(85);
  const [coverageAmount, setCoverageAmount] = useState(15000);
  const [birthDay, setBirthDay] = useState(14);
  const [legacySsi, setLegacySsi] = useState(false);

  // Trigger smooth bar/ring entrance animations after first paint
  useEffect(() => {
    const id = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const band = useMemo(
    () => AGE_BAND_ANALYTICS.find((b) => b.id === selectedBandId) || AGE_BAND_ANALYTICS[2],
    [selectedBandId]
  );

  const leadCarrier = CARRIERS[band.leadCarrierId];
  const backupCarrier = CARRIERS[band.backupCarrierId];

  // Derived real-time persona analytics
  const incomePct = useMemo(() => {
    if (!monthlyIncome || monthlyIncome <= 0) return 0;
    return (monthlyBudget / monthlyIncome) * 100;
  }, [monthlyBudget, monthlyIncome]);

  const draftDateLabel = useMemo(
    () => getSuggestedDraftDate(birthDay, legacySsi),
    [birthDay, legacySsi]
  );

  const funeralAdequacy = useMemo(() => {
    if (coverageAmount >= 16000) return { label: 'Covers All-In Burial + Plot', pct: 100, color: '#10b981' };
    if (coverageAmount >= 9995) return { label: 'Covers Burial w/ Vault (NFDA)', pct: 82, color: '#0a84ff' };
    if (coverageAmount >= 6280) return { label: 'Covers Cremation w/ Viewing', pct: 58, color: '#f59e0b' };
    return { label: 'Covers Direct Cremation Only', pct: 34, color: '#fb7185' };
  }, [coverageAmount]);

  const maxFuneralCost = 16000;

  // Ownership ring SVG math
  const ringR = 44;
  const ringCirc = 2 * Math.PI * ringR;
  const ringOffset = mounted ? ringCirc * (1 - band.ownershipPct / 100) : ringCirc;

  const applyBandToBuilder = (b = band) => {
    setAge(b.midpointAge);
    setGoal(b.typicalGoal);
    setCoverageAmount(b.avgFaceAmount);
    setMonthlyBudget(b.avgMonthlyBudget);
    onToast(`Loaded ${b.label} Band`, 'Persona Builder synced to cohort benchmarks.', 'info');
  };

  const buildPresetObject = (): ClientProfilePreset => {
    const inferredSegment: ProfileSegment =
      age >= 50 && age <= 59
        ? '50s_focus'
        : goal === 'mortgage_protection' || goal === 'level_term' || goal === 'rop_term_iul'
        ? 'term_mortgage'
        : 'final_expense';
    const matchingBand =
      AGE_BAND_ANALYTICS.find((b) => age <= b.midpointAge + 4) ||
      AGE_BAND_ANALYTICS[AGE_BAND_ANALYTICS.length - 1];

    return {
      id: uid('prof'),
      title:
        presetTitle.trim() ||
        `${age} · ${GOAL_OPTIONS.find((g) => g.id === goal)?.shortLabel || 'Custom'} (${formatCurrency(coverageAmount)})`,
      subtitle: `$${monthlyBudget}/mo (~${incomePct.toFixed(1)}% income) · Draft: ${draftDateLabel}`,
      badge: age >= 50 && age <= 59 ? '50s Intel' : 'Custom',
      segment: inferredSegment,
      recommendedCarrierId: matchingBand.leadCarrierId,
      ruleSummary: `${matchingBand.keyInsight}`,
      age,
      gender,
      state: stateCode,
      tobacco,
      goal,
      coverageAmount,
      monthlyBudget,
      selectedConditions: [],
      notes: `Draft suggestion: ${draftDateLabel}. Budget is ${incomePct.toFixed(1)}% of $${monthlyIncome}/mo income.`,
      isCustom: true,
    };
  };

  const handleSavePreset = () => {
    const preset = buildPresetObject();
    const existing = loadCustomProfiles();
    saveCustomProfiles([preset, ...existing]);
    setPresetTitle('');
    onToast('Saved to Playbook', `${preset.title} is now on your Home Dashboard.`, 'success');
  };

  return (
    <div className="flex flex-col gap-6 animate-in">
      {/* Hero Banner with Live Animated Glow */}
      <GlassCard variant="strong" className="p-6 md:p-8 relative overflow-hidden flex flex-col gap-6">
        <div
          className="absolute -top-28 -right-24 w-80 h-80 rounded-full pointer-events-none blur-3xl opacity-25 bg-[#0a84ff] animate-pulse"
          aria-hidden="true"
        />
        <div
          className="absolute -bottom-28 -left-24 w-72 h-72 rounded-full pointer-events-none blur-3xl opacity-18 bg-emerald-400"
          aria-hidden="true"
        />

        <div className="relative flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-[0.22em] text-[var(--accent)]">
              <Sparkles className="w-3.5 h-3.5" />
              Demographics &amp; Buyer Intelligence Lab
            </div>
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight leading-tight">
              Know Every Buyer Before You Dial
            </h1>
            <p className="text-[13.5px] md:text-[14.5px] text-[var(--text-secondary)] leading-relaxed">
              Grounded in published U.S. benchmarks from <strong>LIMRA</strong>, <strong>NFDA</strong>,{' '}
              <strong>Federal Reserve SCF</strong>, <strong>CDC</strong>, and <strong>SSA (2026)</strong>.
              Explore live age cohorts, build custom presets, and launch directly into the Walkthrough.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onLaunchProfile(buildPresetObject())}
            className="primary-glass-btn rounded-full px-5 py-2.5 text-[13.5px] font-semibold inline-flex items-center gap-2 cursor-pointer self-start md:self-auto shrink-0"
          >
            Launch Persona in Call <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {/* 4 Transparent Animated Headline KPIs */}
        <div className="relative grid grid-cols-2 lg:grid-cols-4 border-t border-[var(--divider)] pt-5 gap-5 lg:gap-0 lg:divide-x divide-[var(--divider)]">
          {RESEARCH_HEADLINES.map((h) => (
            <div key={h.id} className="lg:px-5 first:lg:pl-0 last:lg:pr-0 flex flex-col gap-1">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)] flex items-center gap-1.5">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ background: h.color, boxShadow: `0 0 8px ${h.color}` }}
                />
                {h.label}
              </p>
              <p
                className="text-[36px] sm:text-[42px] font-bold tracking-[-0.04em] leading-none tabular-nums"
                style={{ color: h.id === 'need-gap' ? 'var(--text-primary)' : h.color }}
              >
                {h.value}
              </p>
              <p className="text-[11.5px] text-[var(--text-secondary)]">{h.sub}</p>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]/75">
                Source: {h.source}
              </span>
            </div>
          ))}
        </div>
      </GlassCard>

      {/* Interactive Age-Band Intelligence Explorer */}
      <GlassCard className="p-5 md:p-6 flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-bold flex items-center gap-2">
              <Activity className="w-4 h-4 text-[var(--accent)]" />
              Live Age-Cohort Explorer (CDC · Fed SCF · LIMRA)
            </h2>
            <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
              Tap any age band to animate ownership, health risk prevalence, debt exposure, and discovery scripts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => applyBandToBuilder(band)}
            className="glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
          >
            Sync to Builder ↓
          </button>
        </div>

        {/* Cohort Selector Pills */}
        <div className="flex flex-wrap gap-2">
          {AGE_BAND_ANALYTICS.map((b) => {
            const active = b.id === selectedBandId;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => setSelectedBandId(b.id)}
                className={`rounded-full px-4 py-2 text-[12.5px] font-bold transition-all cursor-pointer border ${
                  active
                    ? 'primary-glass-btn border-transparent scale-[1.03]'
                    : 'glass-subtle border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Ages {b.label}
              </button>
            );
          })}
        </div>

        {/* Animated Cohort Dashboard Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left: Animated Ownership Ring + Debt / Budget KPIs */}
          <div className="lg:col-span-4 glass-subtle rounded-[24px] p-5 flex flex-col items-center justify-between text-center gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--accent)]">
                Ages {band.label} · {band.generation}
              </p>
            </div>

            <div className="relative w-32 h-32 flex items-center justify-center">
              <svg viewBox="0 0 110 110" className="w-full h-full -rotate-90">
                <circle
                  cx="55"
                  cy="55"
                  r={ringR}
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.1"
                  strokeWidth="10"
                />
                <circle
                  cx="55"
                  cy="55"
                  r={ringR}
                  fill="none"
                  stroke="#0a84ff"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={ringOffset}
                  style={{ transition: 'stroke-dashoffset 700ms cubic-bezier(0.22, 1, 0.36, 1)' }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-3xl font-bold tabular-nums leading-none">
                  {band.ownershipPct}%
                </span>
                <span className="text-[9.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mt-1">
                  Insured
                </span>
              </div>
            </div>

            <div className="w-full grid grid-cols-2 gap-2.5 pt-2 border-t border-[var(--divider)]">
              <div className="text-left">
                <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Need-Gap</p>
                <p className="text-lg font-bold text-amber-500 tabular-nums">{band.needGapPct}%</p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Avg Draft</p>
                <p className="text-lg font-bold text-emerald-500 dark:text-emerald-400 tabular-nums">
                  ${band.avgMonthlyBudget}/mo
                </p>
              </div>
              <div className="text-left">
                <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Avg Mortgage</p>
                <p className="text-[14px] font-bold tabular-nums">{formatCurrency(band.avgMortgage)}</p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Avg Face</p>
                <p className="text-[14px] font-bold tabular-nums">{formatCurrency(band.avgFaceAmount)}</p>
              </div>
            </div>
          </div>

          {/* Middle: Animated Health Risk Prevalence Bars */}
          <div className="lg:col-span-4 glass-subtle rounded-[24px] p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-[14px] font-bold flex items-center gap-2">
                <HeartPulse className="w-4 h-4 text-rose-500" />
                Health Prevalence (CDC-Aligned)
              </h3>
              <p className="text-[11.5px] text-[var(--text-muted)]">
                Expect higher underwriting pivot probability as cohorts shift past age 55.
              </p>
            </div>

            <div className="flex flex-col gap-3.5">
              {[
                { label: 'Hypertension (High BP)', pct: band.hypertensionPct, color: '#f59e0b' },
                { label: 'Diabetes (Diagnosed)', pct: band.diabetesPct, color: '#0a84ff' },
                { label: 'Heart Disease History', pct: band.heartDiseasePct, color: '#fb7185' },
              ].map((item) => (
                <div key={item.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-semibold text-[var(--text-primary)]">{item.label}</span>
                    <span className="font-bold tabular-nums" style={{ color: item.color }}>
                      {item.pct}%
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: mounted ? `${item.pct}%` : '0%',
                        background: item.color,
                        transition: 'width 650ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--divider)] text-[11px]">
              <div>
                <p className="text-[var(--text-muted)] uppercase font-bold text-[9.5px]">$10k FE Avg</p>
                <p className="font-bold tabular-nums mt-0.5">{band.priceBenchmark10k}</p>
              </div>
              <div className="text-right">
                <p className="text-[var(--text-muted)] uppercase font-bold text-[9.5px]">$15k FE Avg</p>
                <p className="font-bold tabular-nums mt-0.5">{band.priceBenchmark15k}</p>
              </div>
            </div>
          </div>

          {/* Right: Carrier Match & Live Call Playbook */}
          <div className="lg:col-span-4 glass-subtle rounded-[24px] p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Lead Carrier Pairing
                </span>
                <div className="flex items-center gap-1.5 text-[11.5px] font-bold">
                  <CarrierDot carrierId={band.leadCarrierId} size="sm" />
                  <span>{leadCarrier.shortName}</span>
                  <span className="text-[var(--text-muted)] font-normal">/</span>
                  <CarrierDot carrierId={band.backupCarrierId} size="sm" />
                  <span className="text-[var(--text-secondary)]">{backupCarrier.shortName}</span>
                </div>
              </div>

              <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                {band.keyInsight}
              </p>

              <div className="rounded-xl p-3 bg-[var(--accent-soft)] border border-[var(--accent)]/25 space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent)] flex items-center gap-1">
                  <MessageSquareQuote className="w-3 h-3" /> Discovery Opener
                </p>
                <p className="text-[12px] italic leading-snug text-[var(--text-primary)]">
                  “{band.discoveryOpener}”
                </p>
              </div>

              <div className="rounded-xl p-3 bg-black/[0.03] dark:bg-white/[0.04] border border-[var(--divider)] space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-rose-500">
                  Top Objection: {band.topObjection}
                </p>
                <p className="text-[11.5px] leading-snug text-[var(--text-secondary)]">
                  {band.rebuttal}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                onLaunchProfile({
                  id: `band-${band.id}`,
                  title: `Ages ${band.label} · ${band.generation}`,
                  subtitle: band.keyInsight,
                  badge: band.label,
                  segment: band.midpointAge >= 50 && band.midpointAge <= 59 ? '50s_focus' : 'final_expense',
                  recommendedCarrierId: band.leadCarrierId,
                  ruleSummary: band.keyInsight,
                  age: band.midpointAge,
                  gender: 'female',
                  state: 'TX',
                  tobacco: 'non_smoker',
                  goal: band.typicalGoal,
                  coverageAmount: band.avgFaceAmount,
                  monthlyBudget: band.avgMonthlyBudget,
                  selectedConditions: [],
                  notes: `Opener: ${band.discoveryOpener}`,
                })
              }
              className="primary-glass-btn rounded-2xl py-2.5 px-4 text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              Launch Ages {band.label} in Walkthrough <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </GlassCard>

      {/* NFDA Funeral Cost Benchmarks & Interactive Persona Builder */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Animated NFDA Funeral Cost Comparison */}
        <GlassCard className="p-5 md:p-6 xl:col-span-5 flex flex-col justify-between gap-5">
          <div>
            <h2 className="text-[17px] font-bold flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-amber-500" />
              NFDA Final Expense Cost Ladder
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
              Use real published funeral medians to anchor why $10k–$20k protects families from GoFundMe debt.
            </p>
          </div>

          <div className="flex flex-col gap-3.5 my-auto">
            {FUNERAL_COST_TIERS.map((tier) => {
              const pct = Math.round((tier.cost / maxFuneralCost) * 100);
              return (
                <div key={tier.id} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-[12px]">
                    <span className="font-semibold truncate">{tier.label}</span>
                    <span className="font-bold tabular-nums shrink-0" style={{ color: tier.color }}>
                      {formatCurrency(tier.cost)}
                    </span>
                  </div>
                  <div className="h-3 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: mounted ? `${Math.max(12, pct)}%` : '0%',
                        background: tier.color,
                        transition: 'width 750ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    />
                  </div>
                  <p className="text-[10.5px] text-[var(--text-muted)] leading-snug">
                    {tier.range} · {tier.note}
                  </p>
                </div>
              );
            })}
          </div>
        </GlassCard>

        {/* Interactive Live Persona & Preset Builder */}
        <GlassCard variant="strong" className="p-5 md:p-6 xl:col-span-7 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[17px] font-bold flex items-center gap-2">
                <Users className="w-4 h-4 text-[var(--accent)]" />
                Live Demographic Preset Builder
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                Dial in affordability, NFDA adequacy &amp; Social Security draft day — save straight to your Dashboard.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-[10.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Custom Preset Name
              </label>
              <input
                className="glass-input !py-2 !text-[13px]"
                placeholder="e.g., 56F Fixed SS Income · $15k Burial"
                value={presetTitle}
                onChange={(e) => setPresetTitle(e.target.value)}
              />
            </div>

            <div>
              <label className="block text-[10.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Age: <span className="text-[var(--accent)] tabular-nums">{age}</span>
              </label>
              <input
                type="range"
                min={25}
                max={85}
                value={age}
                onChange={(e) => setAge(Number(e.target.value))}
                className="ios-slider w-full mt-2"
              />
            </div>

            <div>
              <label className="block text-[10.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Gender / State
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  className="glass-input !py-1.5 !text-[12px]"
                  value={gender}
                  onChange={(e) => setGender(e.target.value as 'female' | 'male' | 'other')}
                >
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="other">Other</option>
                </select>
                <select
                  className="glass-input !py-1.5 !text-[12px]"
                  value={stateCode}
                  onChange={(e) => setStateCode(e.target.value)}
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
              <label className="block text-[10.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Tobacco / Goal
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  className="glass-input !py-1.5 !text-[12px]"
                  value={tobacco}
                  onChange={(e) => setTobacco(e.target.value as 'non_smoker' | 'smoker' | 'recent_quit')}
                >
                  <option value="non_smoker">Non-Smk</option>
                  <option value="smoker">Smoker</option>
                  <option value="recent_quit">Quitting</option>
                </select>
                <select
                  className="glass-input !py-1.5 !text-[12px]"
                  value={goal}
                  onChange={(e) => setGoal(e.target.value as CoverageGoal)}
                >
                  {GOAL_OPTIONS.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.shortLabel}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Monthly Income / SS ($)
              </label>
              <input
                type="number"
                min={500}
                step={100}
                className="glass-input !py-1.5 !text-[13px] tabular-nums"
                value={monthlyIncome}
                onChange={(e) => setMonthlyIncome(Number(e.target.value) || 0)}
              />
            </div>

            <div>
              <label className="block text-[10.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Monthly Budget ($/mo)
              </label>
              <input
                type="number"
                min={20}
                step={5}
                className="glass-input !py-1.5 !text-[13px] tabular-nums"
                value={monthlyBudget}
                onChange={(e) => setMonthlyBudget(Number(e.target.value) || 0)}
              />
            </div>

            <div>
              <label className="block text-[10.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Face Coverage ($)
              </label>
              <input
                type="number"
                min={5000}
                step={1000}
                className="glass-input !py-1.5 !text-[13px] tabular-nums"
                value={coverageAmount}
                onChange={(e) => setCoverageAmount(Number(e.target.value) || 0)}
              />
            </div>
          </div>

          {/* Live Analytical Readouts */}
          <div className="grid grid-cols-1 sm:grid-cols-3 border-t border-b border-[var(--divider)] py-4 gap-4 sm:gap-0 sm:divide-x divide-[var(--divider)]">
            <div className="sm:pr-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Income Ratio
              </p>
              <p
                className={`text-3xl font-bold tabular-nums mt-0.5 ${
                  incomePct <= 6 ? 'text-emerald-500 dark:text-emerald-400' : incomePct <= 10 ? 'text-amber-500' : 'text-rose-500'
                }`}
              >
                {incomePct.toFixed(1)}%
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                {incomePct <= 6 ? 'Ideal persistency zone' : incomePct <= 10 ? 'Moderate — verify comfort' : 'High lapse risk'}
              </p>
            </div>

            <div className="sm:px-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Burial Adequacy
              </p>
              <p className="text-lg font-bold leading-snug mt-1" style={{ color: funeralAdequacy.color }}>
                {funeralAdequacy.label}
              </p>
              <div className="h-1.5 rounded-full bg-black/8 dark:bg-white/10 mt-2 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${funeralAdequacy.pct}%`, background: funeralAdequacy.color }}
                />
              </div>
            </div>

            <div className="sm:pl-4 space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1">
                <CalendarClock className="w-3 h-3 text-[var(--accent)]" /> SS Draft Helper
              </p>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-[var(--text-secondary)]">DOB day:</span>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={birthDay}
                  onChange={(e) => setBirthDay(Math.max(1, Math.min(31, Number(e.target.value) || 1)))}
                  className="glass-input !w-14 !py-0.5 !px-2 !text-[12px] text-center tabular-nums"
                />
                <label className="text-[10.5px] inline-flex items-center gap-1 text-[var(--text-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={legacySsi}
                    onChange={(e) => setLegacySsi(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  SSI
                </label>
              </div>
              <p className="text-[12px] font-bold text-[var(--accent)]">{draftDateLabel}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-[11.5px] text-[var(--text-muted)]">
              Annual AP: <strong className="text-[var(--text-primary)] tabular-nums">{formatCurrency(monthlyBudget * 12)}</strong>
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSavePreset}
                className="glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-[var(--accent)]" /> Save Custom Preset
              </button>
              <button
                type="button"
                onClick={() => onLaunchProfile(buildPresetObject())}
                className="primary-glass-btn rounded-full px-5 py-2 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                Open in Walkthrough <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </GlassCard>
      </div>

      {/* Market Opportunity Segments + SSA 2026 Draft Schedule */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <GlassCard className="p-5 lg:col-span-7 flex flex-col gap-3.5">
          <h2 className="text-[16px] font-bold">U.S. Market Opportunity Gaps (LIMRA Research)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {MARKET_SEGMENTS.map((seg) => (
              <div key={seg.title} className="glass-subtle rounded-2xl p-4 flex flex-col gap-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  {seg.title}
                </p>
                <p className="text-3xl font-bold tabular-nums leading-none" style={{ color: seg.color }}>
                  {seg.metric}
                </p>
                <p className="text-[11px] font-semibold text-[var(--text-secondary)]">{seg.sub}</p>
                <p className="text-[11.5px] text-[var(--text-muted)] leading-snug mt-0.5">
                  {seg.detail}
                </p>
              </div>
            ))}
          </div>
        </GlassCard>

        <GlassCard className="p-5 lg:col-span-5 flex flex-col gap-3.5">
          <div>
            <h2 className="text-[16px] font-bold flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[var(--accent)]" />
              2026 Social Security Draft Calendar
            </h2>
            <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
              Avg retired-worker benefit: <strong>~$2,071–$2,092/mo</strong> (2.8% COLA).
            </p>
          </div>
          <div className="flex flex-col gap-2">
            {SSA_DRAFT_SCHEDULE.map((row) => (
              <div key={row.group} className="glass-subtle rounded-2xl px-3.5 py-2.5 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <div>
                  <p className="text-[12.5px] font-bold">
                    {row.group} → <span className="text-[var(--accent)]">{row.date}</span>
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{row.tip}</p>
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
