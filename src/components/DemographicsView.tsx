import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  HeartPulse,
  MessageSquareQuote,
  TrendingUp,
} from 'lucide-react';
import { CARRIERS } from '../data/carriers';
import type { ClientProfilePreset } from '../data/clientProfiles';
import {
  AGE_BAND_ANALYTICS,
  FUNERAL_COST_TIERS,
  MARKET_SEGMENTS,
  RESEARCH_HEADLINES,
  SSA_DRAFT_SCHEDULE,
  type AgeBandAnalytics,
} from '../data/demographicsData';
import { formatCurrency } from '../utils/storage';
import { DemographicsHeroBuilder } from './DemographicsHeroBuilder';
import { CarrierDot, GlassCard } from './GlassUI';

export function DemographicsView({
  onLaunchProfile,
  onToast,
}: {
  onLaunchProfile: (preset: ClientProfilePreset) => void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [selectedBandId, setSelectedBandId] = useState<string>('55_59');
  const [syncedBand, setSyncedBand] = useState<AgeBandAnalytics | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const band = useMemo(
    () => AGE_BAND_ANALYTICS.find((b) => b.id === selectedBandId) || AGE_BAND_ANALYTICS[4],
    [selectedBandId]
  );

  const leadCarrier = CARRIERS[band.leadCarrierId];
  const backupCarrier = CARRIERS[band.backupCarrierId];
  const maxFuneralCost = 16000;

  const ringR = 44;
  const ringCirc = 2 * Math.PI * ringR;
  const ringOffset = mounted ? ringCirc * (1 - band.ownershipPct / 100) : ringCirc;

  const applyBandToBuilder = (b = band) => {
    setSyncedBand({ ...b });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    onToast(`Loaded ${b.label} Band`, 'Live graph & preset builder synced.', 'info');
  };

  return (
    <div className="flex flex-col gap-6 animate-in">
      {/* #1 FIRST HERO TOOL: Interactive Live Demographic Preset Builder + Animated Gradient Graph */}
      <DemographicsHeroBuilder
        key={syncedBand ? `${syncedBand.id}-${syncedBand.midpointAge}` : 'default-hero'}
        initialBand={syncedBand}
        onLaunchProfile={onLaunchProfile}
        onToast={onToast}
      />

      {/* Research Benchmark Headlines Strip */}
      <GlassCard className="p-5 md:p-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 lg:gap-0 lg:divide-x divide-[var(--divider)]">
          {RESEARCH_HEADLINES.map((h) => (
            <div key={h.id} className="lg:px-5 first:lg:pl-0 last:lg:pr-0 flex flex-col gap-1">
              <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)] flex items-center gap-1.5">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ background: h.color, boxShadow: `0 0 8px ${h.color}` }}
                />
                {h.label}
              </p>
              <p
                className="text-[34px] sm:text-[40px] font-bold tracking-[-0.04em] leading-none tabular-nums"
                style={{ color: h.id === 'need-gap' ? 'var(--text-primary)' : h.color }}
              >
                {h.value}
              </p>
              <p className="text-[12px] text-[var(--text-secondary)]">{h.sub}</p>
              <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]/75">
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
              Tap any age band from 18–29 through 75+ to inspect ownership, health risk prevalence, debt exposure, and scripts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => applyBandToBuilder(band)}
            className="glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
          >
            Sync to Live Graph ↑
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
          <div className="lg:col-span-4 glass-subtle rounded-[24px] p-5 flex flex-col items-center justify-between text-center gap-4">
            <p className="text-[12px] font-bold uppercase tracking-[0.18em] text-[var(--accent)]">
              Ages {band.label} · {band.generation}
            </p>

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
                  stroke="var(--accent)"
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
                <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mt-1">
                  Insured
                </span>
              </div>
            </div>

            <div className="w-full grid grid-cols-2 gap-2.5 pt-2 border-t border-[var(--divider)]">
              <div className="text-left">
                <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Need-Gap</p>
                <p className="text-lg font-bold text-[var(--status-warn)] tabular-nums">{band.needGapPct}%</p>
              </div>
              <div className="text-right">
                <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Avg Draft</p>
                <p className="text-lg font-bold text-emerald-500 dark:text-emerald-400 tabular-nums">
                  ${band.avgMonthlyBudget}/mo
                </p>
              </div>
              <div className="text-left">
                <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Avg Mortgage</p>
                <p className="text-[14px] font-bold tabular-nums">{formatCurrency(band.avgMortgage)}</p>
              </div>
              <div className="text-right">
                <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Avg Face</p>
                <p className="text-[14px] font-bold tabular-nums">{formatCurrency(band.avgFaceAmount)}</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 glass-subtle rounded-[24px] p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-[14px] font-bold flex items-center gap-2">
                <HeartPulse className="w-4 h-4 text-[var(--status-danger)]" />
                Health Prevalence (CDC-Aligned)
              </h3>
              <p className="text-[12px] text-[var(--text-muted)]">
                Expect higher underwriting pivot probability as cohorts shift past age 55.
              </p>
            </div>

            <div className="flex flex-col gap-3.5">
              {[
                { label: 'Hypertension (High BP)', pct: band.hypertensionPct, color: '#f59e0b' },
                { label: 'Diabetes (Diagnosed)', pct: band.diabetesPct, color: 'var(--accent)' },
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
                        width: mounted ? `${Math.max(3, item.pct)}%` : '0%',
                        background: item.color,
                        transition: 'width 650ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--divider)] text-[12px]">
              <div>
                <p className="text-[var(--text-muted)] uppercase font-bold text-[12px]">$10k FE Avg</p>
                <p className="font-bold tabular-nums mt-0.5">{band.priceBenchmark10k}</p>
              </div>
              <div className="text-right">
                <p className="text-[var(--text-muted)] uppercase font-bold text-[12px]">$15k FE Avg</p>
                <p className="font-bold tabular-nums mt-0.5">{band.priceBenchmark15k}</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 glass-subtle rounded-[24px] p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Lead Carrier Pairing
                </span>
                <div className="flex items-center gap-1.5 text-[12px] font-bold">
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
                <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--accent)] flex items-center gap-1">
                  <MessageSquareQuote className="w-3 h-3" /> Discovery Opener
                </p>
                <p className="text-[12px] italic leading-snug text-[var(--text-primary)]">
                  “{band.discoveryOpener}”
                </p>
              </div>

              <div className="rounded-xl p-3 bg-black/[0.03] dark:bg-white/[0.04] border border-[var(--divider)] space-y-1">
                <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--status-danger)]">
                  Top Objection: {band.topObjection}
                </p>
                <p className="text-[12px] leading-snug text-[var(--text-secondary)]">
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

      {/* NFDA Funeral Cost Ladder + 2026 Social Security Draft Calendar */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <GlassCard className="p-5 md:p-6 xl:col-span-6 flex flex-col justify-between gap-5">
          <div>
            <h2 className="text-[17px] font-bold flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[var(--status-warn)]" />
              NFDA Final Expense Cost Ladder
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
              Use real published funeral medians to anchor why $10k–$20k protects families from debt.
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
                  <p className="text-[12px] text-[var(--text-muted)] leading-snug">
                    {tier.range} · {tier.note}
                  </p>
                </div>
              );
            })}
          </div>
        </GlassCard>

        <GlassCard className="p-5 md:p-6 xl:col-span-6 flex flex-col gap-3.5">
          <div>
            <h2 className="text-[17px] font-bold flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[var(--accent)]" />
              2026 Social Security Draft Calendar
            </h2>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
              Avg retired-worker benefit: <strong>~$2,071–$2,092/mo</strong> (2.8% COLA).
            </p>
          </div>
          <div className="flex flex-col gap-2.5 my-auto">
            {SSA_DRAFT_SCHEDULE.map((row) => (
              <div key={row.group} className="glass-subtle rounded-2xl px-4 py-3 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[var(--status-ok)] shrink-0 mt-0.5" />
                <div>
                  <p className="text-[13px] font-bold">
                    {row.group} → <span className="text-[var(--accent)]">{row.date}</span>
                  </p>
                  <p className="text-[12px] text-[var(--text-muted)] mt-0.5">{row.tip}</p>
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
      </div>

      {/* Market Opportunity Gaps */}
      <GlassCard className="p-5 md:p-6 flex flex-col gap-4">
        <h2 className="text-[17px] font-bold">U.S. Market Opportunity Gaps (LIMRA Research)</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {MARKET_SEGMENTS.map((seg) => (
            <div key={seg.title} className="glass-subtle rounded-2xl p-4 flex flex-col gap-1.5">
              <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                {seg.title}
              </p>
              <p className="text-3xl font-bold tabular-nums leading-none" style={{ color: seg.color }}>
                {seg.metric}
              </p>
              <p className="text-[12px] font-semibold text-[var(--text-secondary)]">{seg.sub}</p>
              <p className="text-[12px] text-[var(--text-muted)] leading-snug mt-0.5">
                {seg.detail}
              </p>
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
}
