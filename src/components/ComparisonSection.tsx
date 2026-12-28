import React, { useMemo, useState } from 'react';
import {
  Check,
  ExternalLink,
  Info,
  Minus,
  Plus,
  ShieldCheck,
  Sparkles,
  TrendingDown,
} from 'lucide-react';
import {
  COMPETITORS,
  COMPARISON_ROWS,
  HONEST_TRADE_OFFS,
  IAGENT_TIERS,
  PRICING_VERIFIED_DATE,
  STACK_PRESETS,
  computeCompetitorCost,
  computeStackComparison,
  formatMoney,
  type BillingCycle,
  type CompetitorApp,
  type IAgentTierId,
  type MatrixValue,
} from '../data/competitorComparison';
import { GlassCard } from './GlassUI';

type MatrixFilter = 'core' | 'insurance' | 'crm_ops' | 'all';

function BrandLogo({
  app,
  size = 28,
}: {
  app: CompetitorApp;
  size?: number;
}) {
  const surfaceClass =
    app.logoSurface === 'mailchimp'
      ? 'bg-[#FFE01B] border-black/10'
      : app.logoSurface === 'dark'
      ? 'bg-[#111113] border-white/15'
      : app.logoSurface === 'white'
      ? 'bg-white border-black/10 dark:border-white/15'
      : 'bg-transparent border-black/5 dark:border-white/10';

  const pad = app.logoPad ? (size >= 30 ? 'p-1.5' : 'p-1') : '';
  const fit = app.logoFit === 'cover' ? 'object-cover' : 'object-contain';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-[10px] border overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.06)] ${surfaceClass} ${pad}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <img
        src={app.logo}
        alt=""
        loading="lazy"
        className={`w-full h-full ${fit}`}
      />
    </span>
  );
}

function MatrixBadge({ value, emphasize = false }: { value: MatrixValue; emphasize?: boolean }) {
  const cls =
    value.kind === 'yes'
      ? emphasize
        ? 'bg-[var(--status-ok-bg)] text-[var(--status-ok)] border-[var(--status-ok-border)] font-semibold'
        : 'text-[var(--status-ok)] bg-[var(--status-ok-bg)]/70 border-transparent font-medium'
      : value.kind === 'conditional'
      ? 'bg-[var(--bg-fill)] text-[var(--text-primary)] border-[var(--divider)] font-medium'
      : value.kind === 'partial'
      ? 'text-[var(--text-secondary)] bg-transparent border-transparent'
      : value.kind === 'addon'
      ? 'text-[var(--status-warn)] bg-[var(--status-warn-bg)]/80 border-[var(--status-warn-border)]/70 font-medium'
      : 'text-[var(--text-muted)]/75 bg-transparent border-transparent';

  return (
    <div className="flex flex-col items-start gap-0.5">
      <span
        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11.5px] leading-tight whitespace-nowrap ${cls}`}
      >
        {value.kind === 'yes' ? (
          <Check className="w-3 h-3 shrink-0" strokeWidth={2.5} />
        ) : value.kind === 'no' ? (
          <Minus className="w-3 h-3 shrink-0 opacity-60" strokeWidth={2} />
        ) : null}
        {value.label}
      </span>
      {value.detail ? (
        <span className="text-[10.5px] leading-tight text-[var(--text-muted)] pl-1">
          {value.detail}
        </span>
      ) : null}
    </div>
  );
}

export function ComparisonSection({
  onSelectTier,
}: {
  onSelectTier?: (tierId: IAgentTierId) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([
    'calendly',
    'pipedrive',
    'mailchimp',
    'aircall',
    'zapier',
  ]);
  const [seats, setSeats] = useState(1);
  const [billing, setBilling] = useState<BillingCycle>('monthly');
  const [tierId, setTierId] = useState<IAgentTierId>('growth');
  const [activePreset, setActivePreset] = useState<string>('solo-stitch');
  const [matrixFilter, setMatrixFilter] = useState<MatrixFilter>('core');
  const [showAllFootnotes, setShowAllFootnotes] = useState(false);

  const calc = useMemo(
    () => computeStackComparison({ appIds: selectedIds, seats, billing, tierId }),
    [selectedIds, seats, billing, tierId]
  );

  const maxBar = Math.max(calc.stackMonthly, calc.iagentMonthly, 100);

  const toggleApp = (id: string) => {
    setActivePreset('custom');
    setSelectedIds((prev) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((item) => item !== id)
          : prev
        : [...prev, id]
    );
  };

  const applyPreset = (presetId: string) => {
    const preset = STACK_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setActivePreset(preset.id);
    setSelectedIds(preset.appIds);
    setSeats(preset.seats);
    setTierId(preset.tierId);
  };

  const matrixGroups = useMemo(() => {
    const core = COMPETITORS.filter((c) => c.coreFeatured);
    const insurance = COMPETITORS.filter((c) => c.category === 'insurance');
    const crm_ops = COMPETITORS.filter((c) => c.category !== 'insurance');
    return { core, insurance, crm_ops, all: COMPETITORS };
  }, []);

  const matrixApps = matrixGroups[matrixFilter];

  const groupedRows = useMemo(() => {
    const groups: Array<{ title: string; rows: typeof COMPARISON_ROWS }> = [];
    for (const row of COMPARISON_ROWS) {
      let existing = groups.find((g) => g.title === row.category);
      if (!existing) {
        existing = { title: row.category, rows: [] };
        groups.push(existing);
      }
      existing.rows.push(row);
    }
    return groups;
  }, []);

  // 12-month cumulative SVG chart points
  const chartW = 520;
  const chartH = 180;
  const padL = 48;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const maxYear = Math.max(calc.stackMonthly * 12, calc.iagentMonthly * 12, 1200);
  const niceMax = Math.ceil(maxYear / 500) * 500;
  const xAt = (m: number) => padL + ((m - 1) / 11) * plotW;
  const yAt = (val: number) => padT + plotH - (val / niceMax) * plotH;

  const stackPoints = Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1;
    return `${xAt(m).toFixed(1)},${yAt(calc.stackMonthly * m).toFixed(1)}`;
  }).join(' ');
  const iagentPoints = Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1;
    return `${xAt(m).toFixed(1)},${yAt(calc.iagentMonthly * m).toFixed(1)}`;
  }).join(' ');

  const savingsAreaPath = (() => {
    const top = Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      return `${idx === 0 ? 'M' : 'L'}${xAt(m).toFixed(1)},${yAt(calc.stackMonthly * m).toFixed(1)}`;
    }).join(' ');
    const bottom = Array.from({ length: 12 }, (_, idx) => {
      const m = 12 - idx;
      return `L${xAt(m).toFixed(1)},${yAt(calc.iagentMonthly * m).toFixed(1)}`;
    }).join(' ');
    return `${top} ${bottom} Z`;
  })();

  const displayedFootnotes = showAllFootnotes
    ? COMPETITORS
    : COMPETITORS.filter((c) => c.coreFeatured || selectedIds.includes(c.id));

  return (
    <section id="compare" className="space-y-12 scroll-mt-24">
      {/* Section Header */}
      <div className="text-center max-w-3xl mx-auto space-y-3">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-fill)] border border-[var(--divider)] px-3 py-1 text-[12px] font-medium text-[var(--text-secondary)]">
          <TrendingDown className="w-3.5 h-3.5 text-[var(--status-ok)]" />
          Honest, sourced stack comparison
        </div>
        <h2 className="type-large-title">
          See how much your agency saves replacing a stitched stack.
        </h2>
        <p className="text-[15px] text-[var(--text-secondary)] leading-relaxed">
          Compare iAgent side by side against published pricing for Calendly, Pipedrive, GoHighLevel,
          Spark Life, HubSpot, Salesforce, Close, AgencyZoom, Redtail, Mailchimp, Aircall, Twilio,
          and more. Toggle the apps you pay for today.
        </p>
      </div>

      {/* Liquid Glass Savings Calculator & Charts */}
      <GlassCard variant="strong" className="p-5 sm:p-7 md:p-8 space-y-7 relative overflow-hidden">
        {/* Preset Bar + Controls */}
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-[var(--text-muted)]">
                Quick scenarios
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {STACK_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.id)}
                    className={`rounded-full px-3 py-1.5 text-[12px] font-medium transition cursor-pointer border ${
                      activePreset === preset.id
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent shadow-sm'
                        : 'bg-[var(--bg-fill)] text-[var(--text-secondary)] border-[var(--divider)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-fill-hover)]'
                    }`}
                    title={preset.description}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Billing Toggle + Seat Stepper */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex items-center rounded-[12px] p-1 bg-[var(--bg-fill)] border border-[var(--divider)]">
                {(['monthly', 'annual'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setBilling(mode)}
                    className={`rounded-[8px] px-3 py-1 text-[12px] font-medium transition cursor-pointer ${
                      billing === mode
                        ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {mode === 'monthly' ? 'Monthly rates' : 'Annual-billed'}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-2 rounded-[12px] px-2 py-1 bg-[var(--bg-fill)] border border-[var(--divider)]">
                <span className="text-[12px] font-medium text-[var(--text-muted)] pl-1">
                  Accounts
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActivePreset('custom');
                    setSeats((n) => Math.max(1, n - 1));
                  }}
                  aria-label="Decrease accounts"
                  className="w-7 h-7 rounded-[8px] bg-[var(--bg-elevated)] border border-[var(--divider)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer hover:opacity-80"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-5 text-center text-[13px] font-semibold tabular-nums text-[var(--text-primary)]">
                  {seats}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActivePreset('custom');
                    setSeats((n) => Math.min(10, n + 1));
                  }}
                  aria-label="Increase accounts"
                  className="w-7 h-7 rounded-[8px] bg-[var(--bg-elevated)] border border-[var(--divider)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer hover:opacity-80"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Selectable App Stack Grid with Real Company Logos */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                Select the paid apps you’re replacing ({selectedIds.length} selected)
              </p>
              <span className="text-[11.5px] text-[var(--text-muted)]">
                Apple-to-apple math: per-seat & minimum licenses scale with accounts; flat tiers stay flat.
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
              {COMPETITORS.map((app) => {
                const active = selectedIds.includes(app.id);
                const cost = computeCompetitorCost(app, seats, billing);
                return (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => toggleApp(app.id)}
                    aria-pressed={active}
                    className={`group text-left rounded-[14px] p-2.5 border transition-all cursor-pointer flex items-center gap-2.5 min-w-0 ${
                      active
                        ? 'bg-[var(--bg-elevated)] border-[var(--accent)]/40 shadow-[0_2px_10px_rgba(0,0,0,0.06)] ring-1 ring-[var(--accent)]/15'
                        : 'bg-[var(--glass-bg-subtle)] border-[var(--divider)] opacity-75 hover:opacity-100 hover:bg-[var(--bg-fill)]'
                    }`}
                  >
                    <BrandLogo app={app} size={28} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[12.5px] font-semibold text-[var(--text-primary)] truncate">
                          {app.shortName}
                        </span>
                        {active ? (
                          <Check className="w-3.5 h-3.5 shrink-0 text-[var(--status-ok)]" strokeWidth={2.5} />
                        ) : null}
                      </div>
                      <div className="text-[11px] tabular-nums text-[var(--text-muted)] truncate">
                        {formatMoney(cost)}/mo · {app.planCompared}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* iAgent Tier Selector */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                Compare against iAgent tier
              </p>
              <span className="text-[11.5px] text-[var(--text-muted)]">
                No bundled multi-seat pools — priced per account × {seats}
              </span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {IAGENT_TIERS.map((tier) => {
                const active = tierId === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => {
                      setActivePreset('custom');
                      setTierId(tier.id);
                    }}
                    className={`text-left rounded-[14px] p-3 border transition-all cursor-pointer ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent shadow-sm'
                        : 'bg-[var(--glass-bg-subtle)] text-[var(--text-primary)] border-[var(--divider)] hover:bg-[var(--bg-fill)]'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="text-[13px] font-semibold">{tier.name}</span>
                      <span className="text-[14px] font-bold tabular-nums">
                        {formatMoney(tier.priceMonthly)}
                        <span className={`text-[11px] font-normal ${active ? 'opacity-75' : 'text-[var(--text-muted)]'}`}>
                          /mo
                        </span>
                      </span>
                    </div>
                    <p
                      className={`mt-1 text-[11px] leading-snug ${
                        active ? 'opacity-80' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {tier.credits.toLocaleString()} credits · {tier.id === 'starter' ? 'Outreach requires Growth' : `~${tier.estStandardMins} Std min`}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="border-t border-[var(--divider)]" />

        {/* Results Row: Savings Summary + Cost Stack Bar + 12-Month Cumulative Chart */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* KPI Summary Card */}
          <div className="lg:col-span-4 rounded-[18px] bg-[var(--bg-fill)] border border-[var(--divider)] p-5 flex flex-col justify-between gap-5">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-muted)]">
                <Sparkles className="w-3.5 h-3.5 text-[var(--status-ok)]" />
                {calc.monthlySavings >= 0 ? 'Estimated annual savings' : 'Annual cost difference'}
              </div>
              <div
                className={`text-[40px] sm:text-[44px] font-bold tracking-[-0.03em] leading-none tabular-nums ${
                  calc.monthlySavings >= 0
                    ? 'text-[var(--status-ok)]'
                    : 'text-[var(--text-primary)]'
                }`}
              >
                {calc.monthlySavings >= 0 ? '' : '+'}
                {formatMoney(Math.abs(calc.annualSavings))}
                <span className="text-[15px] font-medium text-[var(--text-muted)] ml-1">/yr</span>
              </div>
              <p className="text-[13px] text-[var(--text-secondary)] pt-1 leading-snug">
                {calc.monthlySavings >= 0 ? (
                  <>
                    Save <strong className="text-[var(--text-primary)] tabular-nums">{formatMoney(calc.monthlySavings)}/mo</strong>{' '}
                    (<strong className="text-[var(--status-ok)] tabular-nums">{calc.percentSaved}% less</strong>) vs.{' '}
                    {calc.items.length} selected {calc.items.length === 1 ? 'app' : 'apps'} on{' '}
                    {billing} billing.
                  </>
                ) : (
                  <>
                    Your selected stack is{' '}
                    <strong className="text-[var(--text-primary)] tabular-nums">
                      {formatMoney(Math.abs(calc.monthlySavings))}/mo
                    </strong>{' '}
                    lower in base subscription cost (before adding CRM, Rx engine, scripts, or AI voice UI).
                  </>
                )}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-4 border-t border-[var(--divider)]">
              <div>
                <p className="text-[11px] font-medium text-[var(--text-muted)]">Stack replaced</p>
                <p className="text-[18px] font-bold tabular-nums text-[var(--text-primary)] mt-0.5">
                  {formatMoney(calc.stackMonthly)}
                  <span className="text-[11px] font-normal text-[var(--text-muted)]">/mo</span>
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-[var(--text-muted)]">
                  iAgent {calc.tier.name}{seats > 1 ? ` × ${seats}` : ''}
                </p>
                <p className="text-[18px] font-bold tabular-nums text-[var(--status-ok)] mt-0.5">
                  {formatMoney(calc.iagentMonthly)}
                  <span className="text-[11px] font-normal text-[var(--text-muted)]">/mo</span>
                </p>
              </div>
            </div>

            {onSelectTier ? (
              <button
                type="button"
                onClick={() => onSelectTier(calc.tier.id)}
                className="primary-glass-btn w-full rounded-full h-10 text-[13px] font-medium cursor-pointer"
              >
                Start {calc.tier.name} ({formatMoney(calc.tier.priceMonthly)}/mo)
              </button>
            ) : null}
          </div>

          {/* Stacked Monthly Bar + 12-Month Cumulative Chart */}
          <div className="lg:col-span-8 flex flex-col gap-5">
            {/* Stacked Cost Breakdown */}
            <div className="rounded-[18px] bg-[var(--glass-bg-subtle)] border border-[var(--divider)] p-5 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                  Monthly cost stack replaced
                </h3>
                <span className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
                  {billing === 'monthly' ? 'Published monthly rates' : 'Annual-billed monthly equiv.'} · {seats}{' '}
                  {seats === 1 ? 'account' : 'accounts'}
                </span>
              </div>

              {/* Replaced Stack Stacked Bar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Replaced stack ({calc.items.length} apps)
                  </span>
                  <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatMoney(calc.stackMonthly)}/mo
                  </span>
                </div>
                <div className="h-7 w-full rounded-[10px] bg-[var(--bg-fill)] overflow-hidden flex p-0.5 gap-0.5 border border-[var(--divider)]">
                  {calc.items.map(({ app, cost }) => {
                    const pct = Math.max((cost / maxBar) * 100, 2);
                    return (
                      <div
                        key={app.id}
                        title={`${app.name}: ${formatMoney(cost)}/mo`}
                        className="h-full rounded-[7px] transition-all duration-300 relative group first:rounded-l-[8px] last:rounded-r-[8px]"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: app.brandColor,
                          opacity: 0.88,
                        }}
                      />
                    );
                  })}
                </div>
                {/* Inline Legend with real logos */}
                <div className="flex flex-wrap gap-x-3 gap-y-1.5 pt-1">
                  {calc.items.map(({ app, cost }) => (
                    <span
                      key={app.id}
                      className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]"
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: app.brandColor }}
                      />
                      <span>{app.shortName}</span>
                      <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                        {formatMoney(cost)}
                      </span>
                    </span>
                  ))}
                </div>
              </div>

              {/* iAgent Bar */}
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                    <img
                      src="/brand/iagent-mark-v4.svg"
                      alt=""
                      className="w-4 h-4 rounded-[4px] object-contain"
                    />
                    iAgent {calc.tier.name}
                    {seats > 1 ? ` (× ${seats})` : ''}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-bold tabular-nums text-[var(--status-ok)]">
                    {formatMoney(calc.iagentMonthly)}/mo
                    {calc.monthlySavings > 0 ? (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--status-ok-bg)] border border-[var(--status-ok-border)]">
                        -{calc.percentSaved}%
                      </span>
                    ) : null}
                  </span>
                </div>
                <div className="h-7 w-full rounded-[10px] bg-[var(--bg-fill)] overflow-hidden p-0.5 border border-[var(--divider)]">
                  <div
                    className="h-full rounded-[8px] bg-[var(--status-ok)] transition-all duration-300"
                    style={{
                      width: `${Math.max(Math.min((calc.iagentMonthly / maxBar) * 100, 100), 6)}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* 12-Month Cumulative Spend Line Chart */}
            <div className="rounded-[18px] bg-[var(--glass-bg-subtle)] border border-[var(--divider)] p-5 flex-1 flex flex-col justify-between gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                  12-month cumulative software spend
                </h3>
                <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-0.5 rounded-full bg-[var(--text-muted)]" />
                    Replaced stack
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-0.5 rounded-full bg-[var(--status-ok)]" />
                    iAgent {calc.tier.name}
                  </span>
                </div>
              </div>

              <div className="w-full overflow-hidden">
                <svg
                  viewBox={`0 0 ${chartW} ${chartH}`}
                  className="w-full h-[170px] sm:h-[185px]"
                  role="img"
                  aria-label={`12-month cumulative spend chart comparing replaced stack (${formatMoney(calc.stackMonthly * 12)}) versus iAgent ${calc.tier.name} (${formatMoney(calc.iagentMonthly * 12)})`}
                >
                  {/* Gridlines */}
                  {[0, 0.5, 1].map((frac) => {
                    const y = padT + plotH * (1 - frac);
                    const val = niceMax * frac;
                    return (
                      <g key={frac}>
                        <line
                          x1={padL}
                          x2={chartW - padR}
                          y1={y}
                          y2={y}
                          stroke="var(--divider)"
                          strokeWidth="1"
                          strokeDasharray={frac === 0 ? undefined : '3 3'}
                        />
                        <text
                          x={padL - 8}
                          y={y + 4}
                          textAnchor="end"
                          fill="var(--text-muted)"
                          fontSize="10"
                          style={{ fontVariantNumeric: 'tabular-nums' }}
                        >
                          {val >= 1000 ? `$${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k` : `$${Math.round(val)}`}
                        </text>
                      </g>
                    );
                  })}

                  {/* X axis month labels */}
                  {[1, 3, 6, 9, 12].map((m) => (
                    <text
                      key={m}
                      x={xAt(m)}
                      y={chartH - 8}
                      textAnchor="middle"
                      fill="var(--text-muted)"
                      fontSize="10"
                    >
                      Mo {m}
                    </text>
                  ))}

                  {/* Shaded savings area when stack > iAgent */}
                  {calc.monthlySavings > 0 ? (
                    <path d={savingsAreaPath} fill="var(--status-ok)" opacity="0.11" />
                  ) : null}

                  {/* Replaced stack line */}
                  <polyline
                    fill="none"
                    stroke="var(--text-muted)"
                    strokeWidth="2.2"
                    strokeDasharray="5 4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={stackPoints}
                  />

                  {/* iAgent line */}
                  <polyline
                    fill="none"
                    stroke="var(--status-ok)"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={iagentPoints}
                  />

                  {/* Endpoint dots */}
                  <circle
                    cx={xAt(12)}
                    cy={yAt(calc.stackMonthly * 12)}
                    r="4"
                    fill="var(--bg-elevated)"
                    stroke="var(--text-muted)"
                    strokeWidth="2"
                  />
                  <circle
                    cx={xAt(12)}
                    cy={yAt(calc.iagentMonthly * 12)}
                    r="4.5"
                    fill="var(--status-ok)"
                    stroke="var(--bg-elevated)"
                    strokeWidth="2"
                  />
                </svg>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Base software list prices only; excludes telecom overages, A2P/carrier fees, setup fees (e.g., HubSpot $1,500 onboarding), and tax.
              </p>
            </div>
          </div>
        </div>
      </GlassCard>

      {/* Feature-by-Feature Matrix with Actual Company Logos */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-[12.5px] font-medium text-[var(--text-muted)]">
              Head-to-head feature matrix
            </p>
            <h3 className="type-title-1 mt-0.5">
              Purpose-built for life insurance sales floors
            </h3>
          </div>

          <div className="inline-flex flex-wrap items-center rounded-[12px] p-1 bg-[var(--bg-fill)] border border-[var(--divider)] self-start sm:self-auto max-w-full">
            {(
              [
                ['core', `Core (${matrixGroups.core.length})`, `Core (${matrixGroups.core.length})`],
                ['insurance', `Insurance (${matrixGroups.insurance.length})`, `Insurance`],
                ['crm_ops', `Sales & ops (${matrixGroups.crm_ops.length})`, `Sales`],
                ['all', `All ${matrixGroups.all.length} apps`, `All ${matrixGroups.all.length}`],
              ] as const
            ).map(([key, desktopLabel, mobileLabel]) => (
              <button
                key={key}
                type="button"
                onClick={() => setMatrixFilter(key)}
                className={`rounded-[8px] px-2.5 sm:px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition cursor-pointer ${
                  matrixFilter === key
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="sm:hidden">{mobileLabel}</span>
                <span className="hidden sm:inline">{desktopLabel}</span>
              </button>
            ))}
          </div>
        </div>

        <GlassCard className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-[var(--divider)] bg-[var(--glass-bg-subtle)]">
                  <th className="sticky left-0 z-20 min-w-[156px] sm:min-w-[205px] max-w-[215px] px-3 sm:px-3.5 py-3 text-[12px] font-semibold text-[var(--text-muted)] bg-[var(--glass-bg-elevated)] backdrop-blur-xl border-r border-[var(--divider)]">
                    Feature / capability
                  </th>
                  <th className="min-w-[116px] sm:min-w-[122px] px-2.5 sm:px-3 py-3 bg-[var(--status-ok-bg)]/45 border-r border-[var(--status-ok-border)]/50 align-bottom">
                    <div className="flex items-center gap-1.5">
                      <img
                        src="/brand/iagent-mark-v4.svg"
                        alt="iAgent"
                        className="w-6 h-6 rounded-[7px] object-contain shrink-0"
                      />
                      <div>
                        <div className="text-[12.5px] font-bold text-[var(--text-primary)] leading-tight">
                          iAgent
                        </div>
                        <div className="text-[10px] font-medium text-[var(--status-ok)] tabular-nums whitespace-nowrap">
                          $49.99–$299.99
                        </div>
                      </div>
                    </div>
                  </th>
                  {matrixApps.map((app) => (
                    <th
                      key={app.id}
                      className="min-w-[106px] sm:min-w-[108px] px-2.5 py-3 align-bottom border-r last:border-r-0 border-[var(--divider)]/60"
                    >
                      <div className="flex items-center gap-1.5">
                        <BrandLogo app={app} size={22} />
                        <div className="min-w-0">
                          <div className="text-[11.5px] font-semibold text-[var(--text-primary)] leading-tight truncate">
                            {app.shortName}
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)] tabular-nums truncate">
                            {formatMoney(app.monthlyPrice)}/mo
                          </div>
                        </div>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {groupedRows.map((group) => (
                  <React.Fragment key={group.title}>
                    <tr className="bg-[var(--bg-fill)]/70 border-y border-[var(--divider)]">
                      <td
                        colSpan={matrixApps.length + 2}
                        className="px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]"
                      >
                        {group.title}
                      </td>
                    </tr>
                    {group.rows.map((row) => (
                      <tr
                        key={row.id}
                        className="border-b last:border-b-0 border-[var(--divider)] hover:bg-[var(--bg-fill)]/35 transition-colors"
                      >
                        <th
                          scope="row"
                          className="sticky left-0 z-10 px-3 sm:px-3.5 py-2.5 font-normal bg-[var(--glass-bg-elevated)] backdrop-blur-xl border-r border-[var(--divider)]"
                        >
                          <div className="text-[12px] sm:text-[12.5px] font-medium text-[var(--text-primary)] leading-snug">
                            {row.feature}
                          </div>
                          {row.sublabel ? (
                            <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5 leading-snug hidden sm:block">
                              {row.sublabel}
                            </div>
                          ) : null}
                        </th>
                        <td className="px-2.5 sm:px-3 py-2.5 bg-[var(--status-ok-bg)]/22 border-r border-[var(--status-ok-border)]/40 align-middle">
                          <MatrixBadge value={row.iagent} emphasize />
                        </td>
                        {matrixApps.map((app) => (
                          <td
                            key={app.id}
                            className="px-2.5 py-2.5 border-r last:border-r-0 border-[var(--divider)]/50 align-middle"
                          >
                            <MatrixBadge
                              value={
                                row.competitors[app.id] || {
                                  kind: 'no',
                                  label: '—',
                                }
                              }
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 border-t border-[var(--divider)] bg-[var(--glass-bg-subtle)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>Swipe horizontally on mobile to compare every column.</span>
            <span>
              AI Outreach parallel lines are unverified and not sold as a paid entitlement.
            </span>
          </div>
        </GlassCard>
      </div>

      {/* Honest Trade-offs Callout */}
      <GlassCard variant="subtle" className="p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="w-4.5 h-4.5 text-[var(--status-ok)] shrink-0 mt-0.5" />
          <div>
            <h4 className="text-[14px] font-semibold text-[var(--text-primary)]">
              Where competing platforms may be a better fit
            </h4>
            <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
              We don’t make inflated “beats everything” claims. Choose the right tool for how your agency works.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {HONEST_TRADE_OFFS.map((item) => (
            <div
              key={item.vendor}
              className="rounded-[14px] p-3.5 bg-[var(--glass-bg)] border border-[var(--divider)] space-y-1"
            >
              <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                {item.vendor}
              </div>
              <p className="text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                {item.note}
              </p>
            </div>
          ))}
        </div>
      </GlassCard>

      {/* Honest Sourced Pricing Footnotes + Trademark Nominative Use Notice */}
      <div className="space-y-3 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-secondary)]">
            <Info className="w-3.5 h-3.5" />
            Sourced pricing footnotes (verified {PRICING_VERIFIED_DATE})
          </div>
          <button
            type="button"
            onClick={() => setShowAllFootnotes((v) => !v)}
            className="text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2 cursor-pointer"
          >
            {showAllFootnotes
              ? 'Show selected apps only'
              : `Show all ${COMPETITORS.length} sources`}
          </button>
        </div>

        <ol className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
          {displayedFootnotes.map((app, i) => (
            <li key={app.id} className="flex items-start gap-2">
              <span className="font-semibold tabular-nums text-[var(--text-secondary)] shrink-0">
                {i + 1}.
              </span>
              <div>
                <span className="font-semibold text-[var(--text-secondary)]">{app.name}</span>{' '}
                — {app.footnote}{' '}
                <a
                  href={app.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2 whitespace-nowrap"
                >
                  {app.sourceLabel}
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              </div>
            </li>
          ))}
        </ol>

        <p className="text-[11px] leading-relaxed text-[var(--text-muted)] pt-2 border-t border-[var(--divider)]">
          <strong>Trademark &amp; nominative use notice:</strong> All third-party product names,
          logos, and trademarks shown above belong to their respective owners and are displayed
          solely for nominative identification and factual comparison. iAgent is not affiliated
          with, endorsed by, or sponsored by any listed vendor. Pricing reflects publicly listed US
          rates verified {PRICING_VERIFIED_DATE}; confirm current pricing and terms on each
          vendor’s official site. Underwriting and Rx screening inside iAgent is for informational
          agent workflow assistance only — always verify final eligibility in each carrier’s
          current underwriting guide before submitting an application.
        </p>
      </div>
    </section>
  );
}
