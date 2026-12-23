import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookmarkPlus,
  CalendarClock,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { GOAL_OPTIONS, US_STATES } from '../data/carriers';
import {
  loadCustomProfiles,
  saveCustomProfiles,
  type ClientProfilePreset,
  type ProfileSegment,
} from '../data/clientProfiles';
import {
  AGE_BAND_ANALYTICS,
  getSuggestedDraftDate,
  type AgeBandAnalytics,
} from '../data/demographicsData';
import type { CoverageGoal } from '../types';
import { formatCurrency, uid } from '../utils/storage';
import { GlassCard } from './GlassUI';

type PolicyLens = 'whole_life' | 'iul' | 'term';

interface TimelinePoint {
  year: number;
  age: number;
  paidIn: number;
  cashValue: number;
  coverage: number;
}

const SP_RETURNS = [
  0.11, 0.08, -0.13, 0.16, 0.09, 0.04, 0.12, -0.09, 0.15, 0.07,
  0.10, -0.06, 0.14, 0.08, 0.03, 0.13, -0.10, 0.17, 0.06, 0.09,
  0.11, -0.04, 0.12, 0.08, 0.05, 0.10, -0.08, 0.13, 0.07, 0.09,
];

function buildTimeline({
  startAge,
  monthlyPayment,
  coverageAmount,
  horizon,
  lens,
}: {
  startAge: number;
  monthlyPayment: number;
  coverageAmount: number;
  horizon: 10 | 20 | 30;
  lens: PolicyLens;
}): TimelinePoint[] {
  const annual = Math.max(0, monthlyPayment) * 12;
  const pts: TimelinePoint[] = [];
  let cv = 0;

  for (let yr = 1; yr <= horizon; yr++) {
    const paidIn = annual * yr;
    if (lens === 'whole_life') {
      const factor = yr <= 2 ? 0.35 : yr <= 5 ? 0.72 : 0.9;
      cv = (cv + annual * factor) * 1.032;
    } else if (lens === 'iul') {
      const factor = yr <= 2 ? 0.4 : yr <= 5 ? 0.76 : 0.9;
      const raw = SP_RETURNS[(yr - 1) % SP_RETURNS.length];
      const credited = Math.max(0, Math.min(0.1, raw)); // 0% floor, 10% illustrative cap
      cv = (cv + annual * factor) * (1 + credited);
    } else {
      cv = 0;
    }

    const activeCoverage = lens === 'term' && yr > 20 ? 0 : coverageAmount;

    pts.push({
      year: yr,
      age: startAge + yr,
      paidIn: Math.round(paidIn),
      cashValue: Math.round(cv),
      coverage: Math.round(activeCoverage),
    });
  }
  return pts;
}

function lensFromGoal(goal: CoverageGoal): PolicyLens {
  if (goal === 'iul_cash_value' || goal === 'rop_term_iul' || goal === 'living_benefits') {
    return 'iul';
  }
  if (goal === 'mortgage_protection' || goal === 'level_term' || goal === 'fast_no_exam') {
    return 'term';
  }
  return 'whole_life';
}

export function DemographicsHeroBuilder({
  externalBand,
  onLaunchProfile,
  onToast,
}: {
  externalBand?: AgeBandAnalytics | null;
  onLaunchProfile: (preset: ClientProfilePreset) => void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [presetTitle, setPresetTitle] = useState('');
  const [age, setAge] = useState(54);
  const [gender, setGender] = useState<'female' | 'male' | 'other'>('female');
  const [stateCode, setStateCode] = useState('TX');
  const [tobacco, setTobacco] = useState<'non_smoker' | 'smoker' | 'recent_quit'>('non_smoker');
  const [goal, setGoal] = useState<CoverageGoal>('final_expense');
  const [lens, setLens] = useState<PolicyLens>('whole_life');
  const [horizon, setHorizon] = useState<10 | 20 | 30>(20);
  const [monthlyIncome, setMonthlyIncome] = useState(2100);
  const [monthlyBudget, setMonthlyBudget] = useState(85);
  const [coverageAmount, setCoverageAmount] = useState(25000);
  const [birthDay, setBirthDay] = useState(14);
  const [legacySsi, setLegacySsi] = useState(false);
  const [focusYear, setFocusYear] = useState<number>(20);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  // Sync smoothly if a cohort pill from below triggers "Sync to Builder"
  useEffect(() => {
    if (!externalBand) return;
    setAge(externalBand.midpointAge);
    setGoal(externalBand.typicalGoal);
    setLens(lensFromGoal(externalBand.typicalGoal));
    setCoverageAmount(externalBand.avgFaceAmount);
    setMonthlyBudget(externalBand.avgMonthlyBudget);
  }, [externalBand]);

  const applyBand = (b: AgeBandAnalytics) => {
    setAge(b.midpointAge);
    setGoal(b.typicalGoal);
    setLens(lensFromGoal(b.typicalGoal));
    setCoverageAmount(b.avgFaceAmount);
    setMonthlyBudget(b.avgMonthlyBudget);
    onToast(`Loaded Ages ${b.label}`, `${b.generation} averages applied live.`, 'info');
  };

  const safeFocusYear = Math.min(horizon, Math.max(1, focusYear));

  const points = useMemo(
    () =>
      buildTimeline({
        startAge: age,
        monthlyPayment: monthlyBudget,
        coverageAmount,
        horizon,
        lens,
      }),
    [age, monthlyBudget, coverageAmount, horizon, lens]
  );

  const activePt = points[safeFocusYear - 1] || points[points.length - 1];

  const incomePct = monthlyIncome > 0 ? (monthlyBudget / monthlyIncome) * 100 : 0;
  const draftDateLabel = getSuggestedDraftDate(birthDay, legacySsi);

  const funeralAdequacy = useMemo(() => {
    if (coverageAmount >= 16000) return { label: 'Covers All-In Burial + Plot', pct: 100, color: '#10b981' };
    if (coverageAmount >= 9995) return { label: 'Covers Burial w/ Vault (NFDA)', pct: 82, color: '#0a84ff' };
    if (coverageAmount >= 6280) return { label: 'Covers Cremation w/ Viewing', pct: 58, color: '#f59e0b' };
    return { label: 'Covers Direct Cremation Only', pct: 34, color: '#fb7185' };
  }, [coverageAmount]);

  // SVG Gradient Chart Geometry
  const W = 680;
  const H = 268;
  const padL = 56;
  const padR = 18;
  const padT = 22;
  const padB = 34;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;

  const maxY = useMemo(() => {
    // Scale gracefully so both Cash Value and Coverage remain clearly readable!
    const peak = Math.max(
      15000,
      ...points.map((p) => Math.max(p.paidIn, p.cashValue, lens === 'term' ? p.coverage * 0.4 : p.coverage))
    );
    const nice = peak <= 50000 ? 10000 : peak <= 150000 ? 25000 : 50000;
    return Math.ceil(peak / nice) * nice;
  }, [points, lens]);

  const xAt = (yr: number) => padL + ((yr - 1) / Math.max(1, horizon - 1)) * chartW;
  const yAt = (val: number) =>
    padT + chartH - (Math.max(0, Math.min(maxY, val)) / Math.max(1, maxY)) * chartH;

  const linePath = (getter: (p: TimelinePoint) => number) =>
    points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xAt(p.year).toFixed(1)} ${yAt(getter(p)).toFixed(1)}`)
      .join(' ');

  const areaPath = (getter: (p: TimelinePoint) => number) => {
    const l = linePath(getter);
    const lastX = xAt(points[points.length - 1].year).toFixed(1);
    const firstX = xAt(points[0].year).toFixed(1);
    const baseY = (padT + chartH).toFixed(1);
    return `${l} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`;
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxY * t));
  const xTicks = Array.from(
    new Set([1, Math.round(horizon * 0.25), Math.round(horizon * 0.5), Math.round(horizon * 0.75), horizon])
  );

  const shortMoney = (n: number) => {
    if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1000) return `$${Math.round(n / 1000)}k`;
    return `$${n}`;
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
      ruleSummary: matchingBand.keyInsight,
      age,
      gender,
      state: stateCode,
      tobacco,
      goal,
      coverageAmount,
      monthlyBudget,
      selectedConditions: [],
      notes: `Draft suggestion: ${draftDateLabel}. Budget is ${incomePct.toFixed(1)}% of $${monthlyIncome}/mo income. Lens: ${lens.toUpperCase()}.`,
      isCustom: true,
    };
  };

  const handleSavePreset = () => {
    const preset = buildPresetObject();
    saveCustomProfiles([preset, ...loadCustomProfiles()]);
    setPresetTitle('');
    onToast('Saved to Playbook', `${preset.title} is now on your Home Dashboard.`, 'success');
  };

  const handleSvgPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    const ratio = (relX - padL) / chartW;
    const yr = Math.round(1 + ratio * (horizon - 1));
    setFocusYear(Math.max(1, Math.min(horizon, yr)));
  };

  const netBenefit = activePt.coverage + activePt.cashValue - activePt.paidIn;

  return (
    <GlassCard variant="strong" className="p-5 sm:p-7 md:p-8 relative overflow-hidden flex flex-col gap-6">
      {/* Animated Ambient Gradient Glows */}
      <div
        className="absolute -top-32 -right-28 w-96 h-96 rounded-full pointer-events-none blur-3xl opacity-22 bg-[#0a84ff] animate-pulse"
        aria-hidden="true"
      />
      <div
        className="absolute -bottom-32 -left-24 w-80 h-80 rounded-full pointer-events-none blur-3xl opacity-18 bg-emerald-400"
        aria-hidden="true"
      />

      {/* Hero Header */}
      <div className="relative flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.22em] text-[var(--accent)] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            Live Demographic Preset Builder &amp; Lifetime Projection
          </p>
          <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight leading-tight">
            Interactive Payment, Cash Value &amp; Coverage Studio
          </h1>
          <p className="text-[13px] sm:text-[14px] text-[var(--text-secondary)]">
            Dial in any age demographic from <strong>18 to 85</strong> and watch monthly payments,
            cash value, and active death benefit animate in real time from Day 1 through Year {horizon}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSavePreset}
            className="glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-[var(--accent)]" /> Save Preset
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

      {/* Quick Age-Cohort Switcher Chips (18–29 through 75+) */}
      <div className="relative flex flex-wrap items-center gap-1.5">
        <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)] mr-1">
          Quick Age:
        </span>
        {AGE_BAND_ANALYTICS.map((b) => {
          const active = Math.abs(age - b.midpointAge) <= 4;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => applyBand(b)}
              className={`rounded-full px-3 py-1 text-[11.5px] font-bold cursor-pointer transition-all border ${
                active
                  ? 'primary-glass-btn border-transparent'
                  : 'glass-subtle border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {b.label}
            </button>
          );
        })}
      </div>

      {/* Main Split: Animated Gradient Graph (Left 7 cols) + Live Controls (Right 5 cols) */}
      <div className="relative grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* LEFT: Interactive Gradient Graph Studio */}
        <div className="xl:col-span-7 flex flex-col gap-4 rounded-[26px] border border-[var(--divider)] bg-black/[0.025] dark:bg-black/45 p-4 sm:p-5 backdrop-blur-xl">
          {/* Policy Type Lens + Horizon Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'whole_life' as const, label: 'Whole Life / FE' },
                { id: 'iul' as const, label: 'IUL · S&P 500®' },
                { id: 'term' as const, label: 'Term Life' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLens(opt.id)}
                  className={`rounded-full px-3 py-1.5 text-[11.5px] font-bold cursor-pointer transition-all ${
                    lens === opt.id
                      ? 'primary-glass-btn'
                      : 'bg-black/5 dark:bg-white/6 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 bg-black/5 dark:bg-white/6 rounded-full p-0.5">
              {([10, 20, 30] as const).map((yrs) => (
                <button
                  key={yrs}
                  type="button"
                  onClick={() => {
                    setHorizon(yrs);
                    setFocusYear(yrs);
                  }}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold cursor-pointer transition-colors ${
                    horizon === yrs ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {yrs}Y
                </button>
              ))}
            </div>
          </div>

          {/* Transparent Big Live KPIs at Active Scrubbed Year */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-b border-[var(--divider)] py-3.5">
            <div>
              <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                Yr {safeFocusYear} · Age {activePt.age}
              </p>
              <p className="text-[24px] sm:text-[26px] font-bold tracking-tight tabular-nums text-[var(--text-primary)] leading-tight">
                {formatCurrency(activePt.coverage)}
              </p>
              <p className="text-[10px] text-[#0a84ff] font-semibold">Active Coverage</p>
            </div>
            <div>
              <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                Est. Cash Value
              </p>
              <p className="text-[24px] sm:text-[26px] font-bold tracking-tight tabular-nums text-emerald-500 dark:text-emerald-400 leading-tight">
                {formatCurrency(activePt.cashValue)}
              </p>
              <p className="text-[10px] text-[var(--text-muted)]">
                {lens === 'iul' ? 'S&P 500® 0% floor' : lens === 'whole_life' ? 'Steady buildup' : 'No cash value'}
              </p>
            </div>
            <div>
              <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                Total Paid In
              </p>
              <p className="text-[24px] sm:text-[26px] font-bold tracking-tight tabular-nums text-amber-500 dark:text-amber-400 leading-tight">
                {formatCurrency(activePt.paidIn)}
              </p>
              <p className="text-[10px] text-[var(--text-muted)] tabular-nums">${monthlyBudget}/mo × {safeFocusYear * 12}</p>
            </div>
            <div>
              <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                Net Family Value
              </p>
              <p className="text-[24px] sm:text-[26px] font-bold tracking-tight tabular-nums leading-tight">
                {netBenefit >= 0 ? '+' : ''}{shortMoney(netBenefit)}
              </p>
              <p className="text-[10px] text-[var(--text-muted)]">Benefit + CV − Paid</p>
            </div>
          </div>

          {/* Interactive SVG Gradient Graph */}
          <div className="w-full overflow-hidden">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              onPointerMove={(e) => {
                if (e.buttons === 1) handleSvgPointer(e);
              }}
              onPointerDown={handleSvgPointer}
              className="w-full h-auto block select-none cursor-crosshair touch-none"
              role="img"
              aria-label="Interactive gradient chart of monthly payments, cash value, and coverage over time"
            >
              <defs>
                <linearGradient id="demoCovGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0a84ff" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#0a84ff" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="demoCvGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.48" />
                  <stop offset="55%" stopColor="#06b6d4" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#06b6d4" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="demoCvStroke" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#38bdf8" />
                  <stop offset="50%" stopColor="#10b981" />
                  <stop offset="100%" stopColor="#34d399" />
                </linearGradient>
                <linearGradient id="demoPaidGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
                </linearGradient>
                <filter id="glowLine" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="3" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {/* Subtle Horizontal Grid */}
              {yTicks.map((tick) => {
                const y = yAt(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={padL}
                      x2={W - padR}
                      y1={y}
                      y2={y}
                      stroke="currentColor"
                      strokeOpacity="0.08"
                    />
                    <text
                      x={padL - 8}
                      y={y + 4}
                      textAnchor="end"
                      fontSize="10"
                      fill="currentColor"
                      fillOpacity="0.52"
                    >
                      {shortMoney(tick)}
                    </text>
                  </g>
                );
              })}

              {/* X Axis Labels (Year + Client Age) */}
              {xTicks.map((yr) => (
                <text
                  key={yr}
                  x={xAt(yr)}
                  y={H - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fill="currentColor"
                  fillOpacity="0.55"
                >
                  Yr {yr} (Age {age + yr})
                </text>
              ))}

              {/* Coverage Area + Glowing Line */}
              <path
                d={areaPath((p) => p.coverage)}
                fill="url(#demoCovGrad)"
                style={{ opacity: mounted ? 1 : 0, transition: 'opacity 600ms ease' }}
              />
              <path
                d={linePath((p) => p.coverage)}
                fill="none"
                stroke="#0a84ff"
                strokeWidth="2.4"
                strokeDasharray={lens === 'term' ? '6 4' : undefined}
                strokeOpacity="0.88"
                style={{ transition: 'd 350ms ease' }}
              />

              {/* Cumulative Paid In Area + Dashed Amber Curve */}
              <path d={areaPath((p) => p.paidIn)} fill="url(#demoPaidGrad)" />
              <path
                d={linePath((p) => p.paidIn)}
                fill="none"
                stroke="#f59e0b"
                strokeWidth="2.2"
                strokeDasharray="5 4"
                strokeLinecap="round"
              />

              {/* Cash Value Gradient Area + Glowing Emerald/Cyan Line */}
              <path
                d={areaPath((p) => p.cashValue)}
                fill="url(#demoCvGrad)"
                style={{ opacity: mounted ? 1 : 0, transition: 'opacity 700ms ease' }}
              />
              <path
                d={linePath((p) => p.cashValue)}
                fill="none"
                stroke="url(#demoCvStroke)"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                filter="url(#glowLine)"
              />

              {/* Interactive Vertical Crosshair Beacon */}
              <line
                x1={xAt(safeFocusYear)}
                x2={xAt(safeFocusYear)}
                y1={padT}
                y2={padT + chartH}
                stroke="currentColor"
                strokeOpacity="0.35"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />
              <circle
                cx={xAt(safeFocusYear)}
                cy={yAt(activePt.coverage)}
                r="5"
                fill="#0a84ff"
                stroke="#ffffff"
                strokeWidth="2"
              />
              <circle
                cx={xAt(safeFocusYear)}
                cy={yAt(activePt.paidIn)}
                r="5"
                fill="#f59e0b"
                stroke="#ffffff"
                strokeWidth="2"
              />
              <circle
                cx={xAt(safeFocusYear)}
                cy={yAt(activePt.cashValue)}
                r="6.5"
                fill="#10b981"
                stroke="#ffffff"
                strokeWidth="2"
              />
            </svg>
          </div>

          {/* Legend + Interactive Year Scrubber */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-3.5">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-500 dark:text-emerald-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-gradient-to-r from-sky-400 to-emerald-400" />
                  Cash Value
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#0a84ff]">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#0a84ff]" />
                  Coverage Benefit
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-amber-500">
                  <span className="w-3 border-t-2 border-dashed border-amber-500" />
                  Monthly Payments Paid
                </span>
              </div>
              <span className="text-[10.5px] text-[var(--text-muted)]">Drag graph or slider</span>
            </div>

            <input
              type="range"
              className="ios-slider w-full"
              min={1}
              max={horizon}
              step={1}
              value={safeFocusYear}
              onChange={(e) => setFocusYear(Number(e.target.value))}
            />
          </div>

          <p className="text-[10.5px] text-[var(--text-muted)] flex items-start gap-1.5 leading-snug">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--accent)]" />
            Illustrative planning projection (not a carrier illustration or guaranteed return). Actual
            Whole Life dividends and IUL S&amp;P 500® caps/charges vary by carrier.
          </p>
        </div>

        {/* RIGHT: Live Builder Controls & Real-Time Analytics */}
        <div className="xl:col-span-5 flex flex-col justify-between gap-4">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-[13px] font-bold">
              <Users className="w-4 h-4 text-[var(--accent)]" />
              Customize Demographic Preset
            </div>

            <input
              className="glass-input !py-2 !text-[13px]"
              placeholder="Preset title (e.g., 54F Pre-Retiree · $15k WL)"
              value={presetTitle}
              onChange={(e) => setPresetTitle(e.target.value)}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex justify-between text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  <span>Age</span>
                  <span className="text-[var(--accent)] tabular-nums">{age} yrs</span>
                </div>
                <input
                  type="range"
                  min={18}
                  max={85}
                  value={age}
                  onChange={(e) => setAge(Number(e.target.value))}
                  className="ios-slider w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  <span>Monthly Budget</span>
                  <span className="text-emerald-500 tabular-nums">${monthlyBudget}/mo</span>
                </div>
                <input
                  type="range"
                  min={25}
                  max={600}
                  step={5}
                  value={monthlyBudget}
                  onChange={(e) => setMonthlyBudget(Number(e.target.value))}
                  className="ios-slider w-full"
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                <span>Face Coverage Amount</span>
                <span className="text-[#0a84ff] tabular-nums">{formatCurrency(coverageAmount)}</span>
              </div>
              <input
                type="range"
                min={5000}
                max={lens === 'term' || lens === 'iul' ? 500000 : 50000}
                step={lens === 'term' || lens === 'iul' ? 5000 : 1000}
                value={Math.min(
                  lens === 'term' || lens === 'iul' ? 500000 : 50000,
                  Math.max(5000, coverageAmount)
                )}
                onChange={(e) => setCoverageAmount(Number(e.target.value))}
                className="ios-slider w-full"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Gender
                </label>
                <select
                  className="glass-input !py-1.5 !text-[12px]"
                  value={gender}
                  onChange={(e) => setGender(e.target.value as 'female' | 'male' | 'other')}
                >
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  State
                </label>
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
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Tobacco
                </label>
                <select
                  className="glass-input !py-1.5 !text-[12px]"
                  value={tobacco}
                  onChange={(e) =>
                    setTobacco(e.target.value as 'non_smoker' | 'smoker' | 'recent_quit')
                  }
                >
                  <option value="non_smoker">Non-Smk</option>
                  <option value="smoker">Smoker</option>
                  <option value="recent_quit">Quitting</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Primary Goal
                </label>
                <select
                  className="glass-input !py-1.5 !text-[12px]"
                  value={goal}
                  onChange={(e) => {
                    const nextGoal = e.target.value as CoverageGoal;
                    setGoal(nextGoal);
                    setLens(lensFromGoal(nextGoal));
                  }}
                >
                  {GOAL_OPTIONS.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.shortLabel}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Monthly Income / SS ($)
                </label>
                <input
                  type="number"
                  min={500}
                  step={100}
                  className="glass-input !py-1.5 !text-[12.5px] tabular-nums"
                  value={monthlyIncome}
                  onChange={(e) => setMonthlyIncome(Number(e.target.value) || 0)}
                />
              </div>
            </div>
          </div>

          {/* Live Analytical Checks */}
          <div className="rounded-2xl border border-[var(--divider)] bg-black/[0.025] dark:bg-white/[0.03] p-3.5 flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3 divide-x divide-[var(--divider)]">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Income Ratio
                </p>
                <p
                  className={`text-2xl font-bold tabular-nums leading-tight mt-0.5 ${
                    incomePct <= 6
                      ? 'text-emerald-500 dark:text-emerald-400'
                      : incomePct <= 10
                      ? 'text-amber-500'
                      : 'text-rose-500'
                  }`}
                >
                  {incomePct.toFixed(1)}%
                </p>
                <p className="text-[10.5px] text-[var(--text-muted)]">
                  {incomePct <= 6 ? 'Ideal persistency' : incomePct <= 10 ? 'Check comfort' : 'High lapse risk'}
                </p>
              </div>
              <div className="pl-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Annual AP
                </p>
                <p className="text-2xl font-bold tabular-nums leading-tight mt-0.5 text-[var(--accent)]">
                  {formatCurrency(monthlyBudget * 12)}
                </p>
                <p className="text-[10.5px] text-[var(--text-muted)]">
                  Est. 75% adv @ 90%: {formatCurrency(Math.round(monthlyBudget * 12 * 0.9 * 0.75))}
                </p>
              </div>
            </div>

            <div className="space-y-1 pt-2 border-t border-[var(--divider)]">
              <div className="flex justify-between text-[11px]">
                <span className="font-semibold text-[var(--text-secondary)]">NFDA Burial Check</span>
                <span className="font-bold" style={{ color: funeralAdequacy.color }}>
                  {funeralAdequacy.label}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${funeralAdequacy.pct}%`, background: funeralAdequacy.color }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--divider)] text-[11px]">
              <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-muted)]">
                <CalendarClock className="w-3.5 h-3.5 text-[var(--accent)]" /> SS Draft:
              </span>
              <div className="flex items-center gap-1.5">
                <span className="text-[var(--text-muted)]">DOB</span>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={birthDay}
                  onChange={(e) => setBirthDay(Math.max(1, Math.min(31, Number(e.target.value) || 1)))}
                  className="glass-input !w-12 !py-0.5 !px-1.5 !text-[11.5px] text-center tabular-nums"
                />
                <label className="inline-flex items-center gap-1 text-[10.5px] text-[var(--text-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={legacySsi}
                    onChange={(e) => setLegacySsi(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  SSI
                </label>
              </div>
              <span className="font-bold text-[var(--accent)]">{draftDateLabel}</span>
            </div>
          </div>
        </div>
      </div>
    </GlassCard>
  );
}
