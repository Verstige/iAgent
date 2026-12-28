import { useMemo, useState } from 'react';
import { ShieldCheck, Sparkles } from 'lucide-react';
import type { CoverageGoal } from '../types';
import { formatCurrency } from '../utils/storage';
import { GlassCard } from './GlassUI';

type Lens = 'whole_life' | 'iul' | 'term';

const SP_SEQ = [
  0.11, 0.08, -0.13, 0.16, 0.09, 0.04, 0.12, -0.09, 0.15, 0.07,
  0.10, -0.06, 0.14, 0.08, 0.03, 0.13, -0.10, 0.17, 0.06, 0.09,
  0.11, -0.04, 0.12, 0.08, 0.05, 0.10, -0.08, 0.13, 0.07, 0.09,
];

function defaultLens(goal: CoverageGoal): Lens {
  if (goal === 'iul_cash_value' || goal === 'rop_term_iul' || goal === 'living_benefits') return 'iul';
  if (goal === 'mortgage_protection' || goal === 'level_term' || goal === 'fast_no_exam') return 'term';
  return 'whole_life';
}

export function ContractProjectionCard({
  age,
  monthlyBudget,
  coverageAmount,
  goal,
}: {
  age: number;
  monthlyBudget: number;
  coverageAmount: number;
  goal: CoverageGoal;
}) {
  const [lensOverride, setLensOverride] = useState<Lens | null>(null);
  const [horizon, setHorizon] = useState<10 | 20 | 30>(20);
  const [focusYear, setFocusYear] = useState<number>(20);

  const lens = lensOverride ?? defaultLens(goal);
  const safeYr = Math.min(horizon, Math.max(1, focusYear));

  const points = useMemo(() => {
    const annual = Math.max(0, monthlyBudget) * 12;
    const out: Array<{ year: number; age: number; paidIn: number; cashValue: number; coverage: number }> = [];
    let cv = 0;
    for (let yr = 1; yr <= horizon; yr++) {
      const paidIn = annual * yr;
      if (lens === 'whole_life') {
        const factor = yr <= 2 ? 0.35 : yr <= 5 ? 0.72 : 0.9;
        cv = (cv + annual * factor) * 1.032;
      } else if (lens === 'iul') {
        const factor = yr <= 2 ? 0.4 : yr <= 5 ? 0.76 : 0.9;
        const credited = Math.max(0, Math.min(0.1, SP_SEQ[(yr - 1) % SP_SEQ.length]));
        cv = (cv + annual * factor) * (1 + credited);
      } else {
        cv = 0;
      }
      out.push({
        year: yr,
        age: age + yr,
        paidIn: Math.round(paidIn),
        cashValue: Math.round(cv),
        coverage: lens === 'term' && yr > 20 ? 0 : Math.round(coverageAmount),
      });
    }
    return out;
  }, [age, monthlyBudget, coverageAmount, horizon, lens]);

  const active = points[safeYr - 1] || points[points.length - 1];

  const W = 640;
  const H = 195;
  const padL = 50;
  const padR = 14;
  const padT = 14;
  const padB = 28;
  const cW = W - padL - padR;
  const cH = H - padT - padB;

  const maxY = Math.max(
    15000,
    Math.ceil(
      Math.max(...points.map((p) => Math.max(p.paidIn, p.cashValue, lens === 'term' ? p.coverage * 0.35 : p.coverage))) /
        10000
    ) * 10000
  );

  const xAt = (yr: number) => padL + ((yr - 1) / Math.max(1, horizon - 1)) * cW;
  const yAt = (v: number) => padT + cH - (Math.max(0, Math.min(maxY, v)) / maxY) * cH;

  const path = (fn: (p: (typeof points)[number]) => number) =>
    points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(p.year).toFixed(1)} ${yAt(fn(p)).toFixed(1)}`).join(' ');
  const area = (fn: (p: (typeof points)[number]) => number) =>
    `${path(fn)} L ${xAt(horizon).toFixed(1)} ${(padT + cH).toFixed(1)} L ${xAt(1).toFixed(1)} ${(padT + cH).toFixed(1)} Z`;

  const short = (n: number) => (n >= 1000 ? `$${Math.round(n / 1000)}k` : `$${n}`);

  return (
    <GlassCard className="p-5 flex flex-col gap-4 relative overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[var(--accent)]" />
          <h3 className="text-[15.5px] font-bold">Live Payment &amp; Cash Value Projection</h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'whole_life' as const, label: 'WL / FE' },
              { id: 'iul' as const, label: 'IUL · S&P' },
              { id: 'term' as const, label: 'Term' },
            ] as const
          ).map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => setLensOverride(o.id)}
              className={`rounded-full px-2.5 py-1 text-[12px] font-bold cursor-pointer ${
                lens === o.id ? 'primary-glass-btn' : 'glass-subtle text-[var(--text-secondary)]'
              }`}
            >
              {o.label}
            </button>
          ))}
          <span className="w-px h-4 bg-[var(--divider)] mx-0.5" />
          {([10, 20, 30] as const).map((yrs) => (
            <button
              key={yrs}
              type="button"
              onClick={() => {
                setHorizon(yrs);
                setFocusYear(yrs);
              }}
              className={`rounded-full px-2 py-1 text-[12px] font-bold cursor-pointer ${
                horizon === yrs ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-muted)]'
              }`}
            >
              {yrs}Y
            </button>
          ))}
        </div>
      </div>

      {/* Live Numbers */}
      <div className="grid grid-cols-3 gap-3 border-t border-b border-[var(--divider)] py-3">
        <div>
          <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Yr {safeYr} · Age {active.age}
          </p>
          <p className="text-xl sm:text-2xl font-bold tabular-nums text-[var(--accent)]">
            {formatCurrency(active.coverage)}
          </p>
          <p className="text-[12px] text-[var(--text-muted)]">Coverage</p>
        </div>
        <div>
          <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Est. Cash Value
          </p>
          <p className="text-xl sm:text-2xl font-bold tabular-nums text-emerald-500 dark:text-emerald-400">
            {formatCurrency(active.cashValue)}
          </p>
          <p className="text-[12px] text-[var(--text-muted)]">
            {lens === 'iul' ? 'S&P 500® 0% floor' : lens === 'whole_life' ? 'Steady buildup' : '$0 cash value'}
          </p>
        </div>
        <div>
          <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Total Paid In
          </p>
          <p className="text-xl sm:text-2xl font-bold tabular-nums text-[var(--status-warn)]">
            {formatCurrency(active.paidIn)}
          </p>
          <p className="text-[12px] text-[var(--text-muted)]">${monthlyBudget}/mo × {safeYr * 12}</p>
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block select-none">
        <defs>
          <linearGradient id="cpCvGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#06b6d4" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="cpPaidGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
          </linearGradient>
        </defs>

        {[0, 0.5, 1].map((t) => {
          const val = Math.round(maxY * t);
          return (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={yAt(val)} y2={yAt(val)} stroke="currentColor" strokeOpacity="0.08" />
              <text x={padL - 8} y={yAt(val) + 4} textAnchor="end" fontSize="10" fill="currentColor" fillOpacity="0.5">
                {short(val)}
              </text>
            </g>
          );
        })}

        {[1, Math.round(horizon / 2), horizon].map((yr) => (
          <text key={yr} x={xAt(yr)} y={H - 8} textAnchor="middle" fontSize="10" fill="currentColor" fillOpacity="0.5">
            Yr {yr} (Age {age + yr})
          </text>
        ))}

        <path d={path((p) => p.coverage)} fill="none" stroke="var(--accent)" strokeWidth="2.2" strokeDasharray={lens === 'term' ? '5 4' : undefined} />
        <path d={area((p) => p.paidIn)} fill="url(#cpPaidGrad)" />
        <path d={path((p) => p.paidIn)} fill="none" stroke="#f59e0b" strokeWidth="2" strokeDasharray="4 4" />
        <path d={area((p) => p.cashValue)} fill="url(#cpCvGrad)" />
        <path d={path((p) => p.cashValue)} fill="none" stroke="#10b981" strokeWidth="2.8" strokeLinecap="round" />

        <line x1={xAt(safeYr)} x2={xAt(safeYr)} y1={padT} y2={padT + cH} stroke="currentColor" strokeOpacity="0.3" strokeDasharray="3 3" />
        <circle cx={xAt(safeYr)} cy={yAt(active.cashValue)} r="5.5" fill="#10b981" stroke="var(--bg-elevated)" strokeWidth="2" />
        <circle cx={xAt(safeYr)} cy={yAt(active.paidIn)} r="4.5" fill="#f59e0b" stroke="var(--bg-elevated)" strokeWidth="1.5" />
      </svg>

      <input
        type="range"
        min={1}
        max={horizon}
        value={safeYr}
        onChange={(e) => setFocusYear(Number(e.target.value))}
        className="ios-slider w-full"
      />

      <p className="text-[12px] text-[var(--text-muted)] flex items-start gap-1.5">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--accent)]" />
        Illustrative planning estimate synced live to this client’s contract values. Verify final illustration inside carrier e-app.
      </p>
    </GlassCard>
  );
}
