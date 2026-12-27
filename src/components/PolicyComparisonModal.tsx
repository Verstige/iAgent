import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Minus,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import type { ExistingPolicyType } from '../types';
import { formatCurrency } from '../utils/storage';

export type ComparisonMode = 'term_to_wl' | 'term_to_iul' | 'wl_to_iul' | 'work_to_own';

interface ProjectionPoint {
  year: number;
  age: number;
  paidIn: number;
  termCV: number;
  wlCV: number;
  iulCV: number;
  spRaw: number; // simulated S&P 500 illustrative curve showing dips vs 0% floor
}

const PRESET_LABELS: Array<{ id: ComparisonMode; label: string; currentLabel: string; targetLabel: string }> = [
  { id: 'term_to_iul', label: 'Term → IUL (S&P 500®)', currentLabel: 'Term Life', targetLabel: 'IUL · S&P 500®' },
  { id: 'term_to_wl', label: 'Term → Whole Life', currentLabel: 'Term Life', targetLabel: 'Whole Life' },
  { id: 'wl_to_iul', label: 'Whole Life → IUL', currentLabel: 'Whole Life', targetLabel: 'IUL · S&P 500®' },
  { id: 'work_to_own', label: 'Work Life → Permanent', currentLabel: 'Work / Group', targetLabel: 'Owned Permanent' },
];

// Deterministic illustrative annual returns depicting realistic S&P volatility (dips capped at 0% floor in IUL)
const ILLUSTRATIVE_SP_RETURNS = [
  0.11, 0.08, -0.14, 0.16, 0.09, 0.04, 0.12, -0.09, 0.15, 0.07,
  0.10, -0.06, 0.14, 0.08, 0.03, 0.13, -0.11, 0.17, 0.06, 0.09,
  0.11, -0.04, 0.12, 0.08, 0.05, 0.10, -0.08, 0.13, 0.07, 0.09,
];

function buildProjection({
  startAge,
  monthlyPremium,
  horizonYears,
  iulRate,
  wlRate = 0.032,
}: {
  startAge: number;
  monthlyPremium: number;
  horizonYears: number;
  iulRate: number;
  wlRate?: number;
}): ProjectionPoint[] {
  const annual = monthlyPremium * 12;
  const pts: ProjectionPoint[] = [];

  let wl = 0;
  let iul = 0;
  let spRaw = 0;

  for (let yr = 1; yr <= horizonYears; yr++) {
    const paidIn = annual * yr;
    // Early policy years carry higher cost-of-insurance & setup load (illustrative realism)
    const wlContribFactor = yr <= 2 ? 0.35 : yr <= 5 ? 0.72 : 0.90;
    const iulContribFactor = yr <= 2 ? 0.40 : yr <= 5 ? 0.76 : 0.90;

    wl = (wl + annual * wlContribFactor) * (1 + wlRate);

    // Apply illustrative S&P sequence scaled around chosen target average, enforcing 0% floor & 10% cap
    const rawSp = ILLUSTRATIVE_SP_RETURNS[(yr - 1) % ILLUSTRATIVE_SP_RETURNS.length];
    const scale = iulRate / 0.065;
    const adjustedSp = rawSp * scale;
    const creditedIul = Math.max(0, Math.min(0.10, adjustedSp));

    iul = (iul + annual * iulContribFactor) * (1 + creditedIul);
    spRaw = Math.max(0, (spRaw + annual * 0.90) * (1 + adjustedSp));

    pts.push({
      year: yr,
      age: startAge + yr,
      paidIn,
      termCV: 0,
      wlCV: Math.round(wl),
      iulCV: Math.round(iul),
      spRaw: Math.round(spRaw),
    });
  }

  return pts;
}

function defaultModeFromExisting(type?: ExistingPolicyType): ComparisonMode {
  if (type === 'whole_life') return 'wl_to_iul';
  if (type === 'group_work') return 'work_to_own';
  return 'term_to_iul';
}

export function PolicyComparisonModal({
  startAge,
  initialMonthly,
  initialCoverage,
  existingType,
  existingYearsLeft,
  onClose,
}: {
  startAge: number;
  initialMonthly: number;
  initialCoverage: number;
  existingType?: ExistingPolicyType;
  existingYearsLeft?: number;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<ComparisonMode>(() => defaultModeFromExisting(existingType));
  const [monthly, setMonthly] = useState(() => Math.max(50, Math.min(600, Math.round(initialMonthly || 150))));
  const [horizon, setHorizon] = useState<10 | 20 | 30>(20);
  const [iulRate, setIulRate] = useState<0.045 | 0.065 | 0.08>(0.065);
  const [focusYear, setFocusYear] = useState<number>(20);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const safeFocusYear = Math.min(horizon, Math.max(1, focusYear));

  const points = useMemo(
    () =>
      buildProjection({
        startAge: startAge || 45,
        monthlyPremium: monthly,
        horizonYears: horizon,
        iulRate,
      }),
    [startAge, monthly, horizon, iulRate]
  );

  const selectedPt = points[safeFocusYear - 1] || points[points.length - 1];
  const preset = PRESET_LABELS.find((p) => p.id === mode) || PRESET_LABELS[0];

  const isTermCurrent = mode === 'term_to_wl' || mode === 'term_to_iul' || mode === 'work_to_own';
  const showWL = mode === 'term_to_wl' || mode === 'wl_to_iul' || mode === 'work_to_own';
  const showIUL = mode === 'term_to_iul' || mode === 'wl_to_iul' || mode === 'work_to_own';

  // SVG chart dimensions & coordinate helpers
  const W = 640;
  const H = 250;
  const padL = 56;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;

  const maxY = useMemo(() => {
    const peak = Math.max(
      10000,
      ...points.map((p) => Math.max(p.wlCV, p.iulCV, p.paidIn))
    );
    return Math.ceil(peak / 10000) * 10000;
  }, [points]);

  const xAt = (year: number) => padL + ((year - 1) / Math.max(1, horizon - 1)) * chartW;
  const yAt = (val: number) => padT + chartH - (Math.max(0, Math.min(maxY, val)) / maxY) * chartH;

  const buildPath = (getter: (p: ProjectionPoint) => number) =>
    points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xAt(p.year).toFixed(1)} ${yAt(getter(p)).toFixed(1)}`)
      .join(' ');

  const buildArea = (getter: (p: ProjectionPoint) => number) => {
    const line = buildPath(getter);
    const lastX = xAt(points[points.length - 1].year).toFixed(1);
    const firstX = xAt(points[0].year).toFixed(1);
    const baseY = (padT + chartH).toFixed(1);
    return `${line} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`;
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxY * t));
  const xTicks = Array.from(new Set([1, Math.round(horizon * 0.25), Math.round(horizon * 0.5), Math.round(horizon * 0.75), horizon]));

  const currentCash = isTermCurrent ? 0 : selectedPt.wlCV;
  const targetCash = mode === 'term_to_wl' ? selectedPt.wlCV : selectedPt.iulCV;
  const netGain = targetCash - currentCash;

  const benefits = [
    {
      label: 'Coverage Length',
      current:
        mode === 'work_to_own'
          ? 'Ends if job changes'
          : isTermCurrent
          ? `Temporary (${existingYearsLeft || 20} yrs)`
          : 'Lifetime (Guaranteed)',
      wl: 'Lifetime (Guaranteed)',
      iul: 'Lifetime (Flexible)',
    },
    {
      label: 'Cash Value Growth',
      current: mode === 'wl_to_iul' ? 'Steady Fixed' : '$0 Cash Value',
      wl: 'Guaranteed Steady',
      iul: 'S&P 500® Indexed',
    },
    {
      label: 'Market Crash Protection',
      current: mode === 'wl_to_iul' ? 'Guaranteed' : 'N/A',
      wl: 'Guaranteed Principal',
      iul: '0% Index Floor*',
    },
    {
      label: 'Living Benefits Riders',
      current: 'Usually None',
      wl: 'Optional Riders',
      iul: 'Chronic · Critical · Term.',
    },
    {
      label: 'Tax-Adv. Policy Loans',
      current: mode === 'wl_to_iul' ? 'Yes' : 'No',
      wl: 'Yes (Tax-Deferred)',
      iul: 'Yes (Policy Loans*)',
    },
    {
      label: 'Rate After Term Ends',
      current: isTermCurrent ? 'Spikes 5–10× / Ends' : 'Locked In',
      wl: 'Locked for Life',
      iul: 'Flexible Contributions',
    },
  ];

  const shortMoney = (n: number) => {
    if (n >= 1000) return `$${Math.round(n / 1000)}k`;
    return `$${n}`;
  };

  return (
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Policy Comparison Chart"
    >
      {/* Translucent frosted backdrop */}
      <div
        className="absolute inset-0 bg-black/48 dark:bg-black/72 backdrop-blur-xl transition-opacity"
        onClick={onClose}
      />

      {/* Main Frosted Modal */}
      <div className="relative z-10 w-full max-w-[820px] max-h-[92vh] overflow-y-auto rounded-[32px] border border-white/25 dark:border-white/14 bg-white/82 dark:bg-[#080a10]/84 backdrop-blur-3xl shadow-[0_36px_100px_rgba(0,0,0,0.62)] p-5 sm:p-7 flex flex-col gap-5 animate-in">
        {/* Subtle ambient glows */}
        <div
          className="absolute -top-24 -right-24 w-72 h-72 rounded-full pointer-events-none blur-3xl opacity-20 bg-emerald-400"
          aria-hidden="true"
        />
        <div
          className="absolute -bottom-24 -left-20 w-64 h-64 rounded-full pointer-events-none blur-3xl opacity-18 bg-[var(--accent)]"
          aria-hidden="true"
        />

        {/* Header */}
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-[0.2em] text-[var(--accent)]">
              <TrendingUp className="w-3.5 h-3.5" />
              Visual Policy Upgrade Comparison
            </div>
            <h2 className="text-2xl font-bold tracking-tight mt-0.5">
              {preset.currentLabel} vs. {preset.targetLabel}
            </h2>
            <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
              Show clients why building permanent cash value (Whole Life or S&amp;P 500® Indexed IUL) beats expiring coverage.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-btn rounded-full p-2 cursor-pointer shrink-0"
            aria-label="Close comparison chart"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Comparison Scenario Switcher */}
        <div className="relative flex flex-wrap gap-2">
          {PRESET_LABELS.map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer transition-all border ${
                  active
                    ? 'primary-glass-btn border-transparent'
                    : 'bg-black/5 dark:bg-white/6 border-[var(--divider)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Transparent Year-Focus KPI Readout Strip */}
        <div className="relative grid grid-cols-1 sm:grid-cols-3 border-t border-b border-[var(--divider)] py-4 gap-4 sm:gap-0 sm:divide-x divide-[var(--divider)] bg-transparent">
          <div className="sm:pr-5">
            <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-slate-400" />
              {preset.currentLabel} · Yr {safeFocusYear}
            </p>
            <p className="text-[36px] sm:text-[40px] font-bold tracking-[-0.04em] leading-none tabular-nums mt-1 text-[var(--text-secondary)]">
              {formatCurrency(currentCash)}
            </p>
            <p className="text-[12px] text-[var(--text-muted)] mt-1">
              {isTermCurrent
                ? `${formatCurrency(initialCoverage || 250000)} temp benefit · $0 equity`
                : `Est. steady WL cash value`}
            </p>
          </div>

          <div className="sm:px-5">
            <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full"
                style={{ background: mode === 'term_to_wl' ? 'var(--accent)' : '#10b981' }}
              />
              {preset.targetLabel} · Age {selectedPt.age}
            </p>
            <p
              className="text-[36px] sm:text-[40px] font-bold tracking-[-0.04em] leading-none tabular-nums mt-1"
              style={{ color: mode === 'term_to_wl' ? 'var(--accent)' : '#10b981' }}
            >
              {formatCurrency(targetCash)}
            </p>
            <p className="text-[12px] text-[var(--text-muted)] mt-1">
              Total paid in: {formatCurrency(selectedPt.paidIn)}
            </p>
          </div>

          <div className="sm:pl-5">
            <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 text-[var(--accent)]" />
              Projected Advantage
            </p>
            <p className="text-[36px] sm:text-[40px] font-bold tracking-[-0.04em] leading-none tabular-nums mt-1 text-[var(--text-primary)]">
              +{formatCurrency(Math.max(0, netGain))}
            </p>
            <p className="text-[12px] text-[var(--text-muted)] mt-1">
              More cash value at Year {safeFocusYear}
            </p>
          </div>
        </div>

        {/* Interactive SVG Multi-Line Chart */}
        <div className="relative rounded-2xl border border-[var(--divider)] bg-black/[0.02] dark:bg-black/35 p-3 sm:p-4 flex flex-col gap-3">
          {/* Legend & Horizon Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <div className="flex flex-wrap items-center gap-3.5">
              {showIUL ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-500 dark:text-emerald-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--status-ok)]" />
                  IUL (S&amp;P 500® · 0% Floor)
                </span>
              ) : null}
              {showWL ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--accent)]">
                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent)]" />
                  Whole Life (Steady)
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-muted)]">
                <span className="w-3 border-t-2 border-dashed border-slate-400" />
                Total Paid In
              </span>
              {isTermCurrent ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-rose-400">
                  <span className="w-3 border-t-2 border-rose-400/80" />
                  Term ($0 CV)
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-1">
              {([10, 20, 30] as const).map((yrs) => (
                <button
                  key={yrs}
                  type="button"
                  onClick={() => {
                    setHorizon(yrs);
                    setFocusYear(yrs);
                  }}
                  className={`rounded-full px-2.5 py-1 text-[12px] font-bold cursor-pointer transition-colors ${
                    horizon === yrs
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {yrs} Yr
                </button>
              ))}
            </div>
          </div>

          {/* SVG Graph */}
          <div className="w-full overflow-hidden">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="w-full h-auto block select-none"
              role="img"
              aria-label="Projected cash value comparison chart across policy types"
            >
              <defs>
                <linearGradient id="iulGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="wlGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
                </linearGradient>
              </defs>

              {/* Horizontal Grid Lines */}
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
                      className="tabular-nums"
                    >
                      {shortMoney(tick)}
                    </text>
                  </g>
                );
              })}

              {/* X Axis Labels */}
              {xTicks.map((yr) => (
                <text
                  key={yr}
                  x={xAt(yr)}
                  y={H - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fill="currentColor"
                  fillOpacity="0.52"
                >
                  Yr {yr}
                </text>
              ))}

              {/* Term $0 baseline */}
              {isTermCurrent ? (
                <line
                  x1={padL}
                  x2={W - padR}
                  y1={yAt(0)}
                  y2={yAt(0)}
                  stroke="#fb7185"
                  strokeWidth="2.5"
                  strokeOpacity="0.85"
                />
              ) : null}

              {/* Total Paid In (dashed) */}
              <path
                d={buildPath((p) => p.paidIn)}
                fill="none"
                stroke="#94a3b8"
                strokeWidth="1.75"
                strokeDasharray="5 5"
                strokeOpacity="0.7"
              />

              {/* Whole Life Area + Line */}
              {showWL ? (
                <>
                  <path d={buildArea((p) => p.wlCV)} fill="url(#wlGrad)" />
                  <path
                    d={buildPath((p) => p.wlCV)}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              ) : null}

              {/* IUL S&P 500 Area + Line */}
              {showIUL ? (
                <>
                  <path d={buildArea((p) => p.iulCV)} fill="url(#iulGrad)" />
                  <path
                    d={buildPath((p) => p.iulCV)}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              ) : null}

              {/* Active Year Vertical Scrubber Crosshair */}
              <line
                x1={xAt(safeFocusYear)}
                x2={xAt(safeFocusYear)}
                y1={padT}
                y2={padT + chartH}
                stroke="currentColor"
                strokeOpacity="0.32"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />
              {showWL ? (
                <circle
                  cx={xAt(safeFocusYear)}
                  cy={yAt(selectedPt.wlCV)}
                  r="5.5"
                  fill="var(--accent)"
                  stroke="#ffffff"
                  strokeWidth="2"
                />
              ) : null}
              {showIUL ? (
                <circle
                  cx={xAt(safeFocusYear)}
                  cy={yAt(selectedPt.iulCV)}
                  r="6"
                  fill="#10b981"
                  stroke="#ffffff"
                  strokeWidth="2"
                />
              ) : null}
            </svg>
          </div>

          {/* Interactive Scrubber & Monthly Controls */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1 border-t border-[var(--divider)]">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-semibold text-[var(--text-secondary)]">
                  Inspect Year (Scrub Timeline)
                </span>
                <span className="font-bold text-[var(--accent)] tabular-nums">
                  Year {safeFocusYear} · Age {selectedPt.age}
                </span>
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

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-semibold text-[var(--text-secondary)]">
                  Monthly Contribution
                </span>
                <span className="font-bold text-emerald-500 dark:text-emerald-400 tabular-nums">
                  ${monthly}/mo ({formatCurrency(monthly * 12)}/yr)
                </span>
              </div>
              <input
                type="range"
                className="ios-slider w-full"
                min={50}
                max={600}
                step={10}
                value={monthly}
                onChange={(e) => setMonthly(Number(e.target.value))}
              />
            </div>
          </div>

          {/* IUL S&P Illustrative Rate Selector */}
          {showIUL ? (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px]">
              <span className="text-[var(--text-muted)] font-medium">
                IUL S&amp;P 500® Illustrative Avg Rate (0% Floor / 10% Cap):
              </span>
              <div className="flex items-center gap-1.5">
                {[
                  { val: 0.045 as const, label: '4.5% Conservative' },
                  { val: 0.065 as const, label: '6.5% Balanced' },
                  { val: 0.08 as const, label: '8.0% Growth' },
                ].map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => setIulRate(opt.val)}
                    className={`rounded-full px-2.5 py-1 text-[12px] font-bold cursor-pointer transition-colors ${
                      iulRate === opt.val
                        ? 'bg-emerald-500 text-white'
                        : 'bg-black/5 dark:bg-white/8 text-[var(--text-secondary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Side-by-Side Benefit Matrix */}
        <div className="relative overflow-x-auto rounded-2xl border border-[var(--divider)]">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-[var(--divider)] bg-black/[0.03] dark:bg-white/[0.03]">
                <th className="py-2.5 px-3.5 font-bold text-[var(--text-muted)] uppercase text-[12px] tracking-wider">
                  Policy Feature
                </th>
                <th className="py-2.5 px-3.5 font-bold text-[var(--text-muted)] uppercase text-[12px] tracking-wider">
                  {preset.currentLabel}
                </th>
                <th className="py-2.5 px-3.5 font-bold text-[var(--accent)] uppercase text-[12px] tracking-wider">
                  Whole Life
                </th>
                <th className="py-2.5 px-3.5 font-bold text-emerald-500 dark:text-emerald-400 uppercase text-[12px] tracking-wider">
                  IUL (S&amp;P 500®)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--divider)]">
              {benefits.map((row) => (
                <tr key={row.label} className="hover:bg-white/5 transition-colors">
                  <td className="py-2.5 px-3.5 font-semibold whitespace-nowrap">{row.label}</td>
                  <td className="py-2.5 px-3.5 text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <Minus className="w-3 h-3 shrink-0 opacity-50" />
                      {row.current}
                    </span>
                  </td>
                  <td className="py-2.5 px-3.5 font-medium">
                    <span className="inline-flex items-center gap-1 text-[var(--text-primary)]">
                      <CheckCircle2 className="w-3 h-3 text-[var(--accent)] shrink-0" />
                      {row.wl}
                    </span>
                  </td>
                  <td className="py-2.5 px-3.5 font-semibold">
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                      {row.iul}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Compliance Disclaimer */}
        <p className="relative text-[12px] text-[var(--text-muted)] flex items-start gap-1.5 leading-snug">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--accent)]" />
          *Illustrative educational comparison only — not a carrier illustration, security, or guarantee of future S&amp;P 500® returns. IUL policies are life insurance (not direct stock investments); credited interest is subject to carrier caps, participation rates, spreads, and policy charges, and excludes dividends. Always run an official carrier illustration before replacing an existing policy.
        </p>
      </div>
    </div>
  );
}
