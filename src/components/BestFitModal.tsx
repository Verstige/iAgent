import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Minus,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { CARRIER_EAPP_PORTALS } from '../data/portals';
import type { CarrierEvaluation, UnderwritingResult, WalkthroughState } from '../types';
import { computeLiveQuote, suggestMonthlyForCoverage } from '../utils/quoteEstimator';
import { formatCurrency } from '../utils/storage';
import { CarrierDot, StatusPill } from './GlassUI';

export function BestFitModal({
  state,
  result,
  onAdjustBudget,
  onOpenComparison,
  onSaveToCrm,
  onClose,
}: {
  state: WalkthroughState;
  result: UnderwritingResult;
  onAdjustBudget: (nextMonthly: number, nextCoverage: number) => void;
  onOpenComparison?: () => void;
  onSaveToCrm: (createTask: boolean) => void;
  onClose: () => void;
}) {
  const options: Array<{ id: 'primary' | 'backup' | 'fallback'; label: string; ev: CarrierEvaluation }> = [];
  options.push({ id: 'primary', label: '#1 Best Fit', ev: result.primaryPick });
  if (result.backupPick) options.push({ id: 'backup', label: '#2 Backup', ev: result.backupPick });
  if (result.fallbackPick) options.push({ id: 'fallback', label: '#3 Fallback', ev: result.fallbackPick });

  const [selectedSlot, setSelectedSlot] = useState<'primary' | 'backup' | 'fallback'>('primary');
  const [createFollowUpTask, setCreateFollowUpTask] = useState(true);

  const activeEv = options.find((o) => o.id === selectedSlot)?.ev || result.primaryPick;

  const quote = computeLiveQuote({
    carrierId: activeEv.carrierId,
    age: state.age,
    gender: state.gender,
    tobacco: state.tobacco,
    goal: state.goal,
    pivotStep: result.pivotStep,
    isGI: activeEv.isGI,
    monthlyPremium: state.monthlyBudget,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const applyMonthly = (nextMo: number) => {
    const clamped = Math.max(15, Math.min(quote.limits.maxMonthlySlider, Math.round(nextMo)));
    const nextQuote = computeLiveQuote({
      carrierId: activeEv.carrierId,
      age: state.age,
      gender: state.gender,
      tobacco: state.tobacco,
      goal: state.goal,
      pivotStep: result.pivotStep,
      isGI: activeEv.isGI,
      monthlyPremium: clamped,
    });
    onAdjustBudget(clamped, Math.max(nextQuote.limits.minFace, nextQuote.estimatedCoverage));
  };

  const snapToOptimal = () => {
    const targetMonthly = suggestMonthlyForCoverage({
      carrierId: activeEv.carrierId,
      age: state.age,
      gender: state.gender,
      tobacco: state.tobacco,
      goal: state.goal,
      pivotStep: result.pivotStep,
      isGI: activeEv.isGI,
      coverageAmount: quote.optimalCoverageTarget,
    });
    applyMonthly(targetMonthly);
  };

  const fitColor =
    quote.fitStatus === 'optimal'
      ? '#10b981'
      : quote.fitStatus === 'meets_min'
      ? '#0a84ff'
      : quote.fitStatus === 'below_min'
      ? '#f59e0b'
      : '#a855f7';

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Best fitted policy live quote window"
    >
      {/* Translucent frosted backdrop with subtle opacity */}
      <div
        className="absolute inset-0 bg-black/45 dark:bg-black/68 backdrop-blur-xl transition-opacity"
        onClick={onClose}
      />

      {/* Frosted Liquid Glass Modal */}
      <div className="relative z-10 w-full max-w-[680px] max-h-[92vh] overflow-y-auto rounded-[32px] border border-white/25 dark:border-white/14 bg-white/78 dark:bg-[#0b0d12]/80 backdrop-blur-3xl shadow-[0_32px_90px_rgba(0,0,0,0.55)] p-5 sm:p-7 flex flex-col gap-5 animate-in">
        {/* Carrier accent ambient glow */}
        <div
          className="absolute -top-24 -right-24 w-72 h-72 rounded-full pointer-events-none blur-3xl opacity-25 dark:opacity-22"
          style={{ background: activeEv.carrier.accent }}
          aria-hidden="true"
        />
        <div
          className="absolute -bottom-24 -left-20 w-60 h-60 rounded-full pointer-events-none blur-3xl opacity-15 bg-[#0a84ff]"
          aria-hidden="true"
        />

        {/* Top Header */}
        <div className="relative flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.2em] text-[var(--accent)]">
              <Sparkles className="w-3.5 h-3.5" />
              Best-Fit Policy Match · Pivot Rung {result.pivotStep}/5
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <CarrierDot carrierId={activeEv.carrierId} size="lg" />
              <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight">
                {activeEv.carrier.name}
              </h2>
              <StatusPill
                status={activeEv.isGI ? 'depends' : activeEv.status}
                label={activeEv.isGI ? 'GUARANTEED ISSUE' : undefined}
                size="xs"
              />
            </div>
            <p className="text-[13.5px] font-semibold text-[var(--text-secondary)]">
              {activeEv.productTier}{' '}
              <span className="font-normal text-[var(--text-muted)]">
                · AM Best {activeEv.carrier.amBest} · Age {state.age}{' '}
                {state.tobacco === 'smoker' ? 'Smoker' : state.tobacco === 'recent_quit' ? 'Recent Quit' : 'Non-Smoker'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-btn rounded-full p-2 shrink-0 cursor-pointer"
            aria-label="Close best-fit quote window"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Compare Top 3 Pills */}
        {options.length > 1 ? (
          <div className="relative flex flex-wrap gap-2">
            {options.map((opt) => {
              const active = opt.id === selectedSlot;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedSlot(opt.id)}
                  className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all border ${
                    active
                      ? 'primary-glass-btn border-transparent'
                      : 'bg-black/5 dark:bg-white/6 border-[var(--divider)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <CarrierDot carrierId={opt.ev.carrierId} size="sm" />
                  {opt.label}: {opt.ev.carrier.shortName}
                </button>
              );
            })}
          </div>
        ) : null}

        {/* Transparent Oversized Numbers Strip (Monthly / Annual AP / Est. Coverage) */}
        <div className="relative grid grid-cols-1 sm:grid-cols-3 border-t border-b border-[var(--divider)] py-5 gap-5 sm:gap-0 sm:divide-x divide-[var(--divider)] bg-transparent">
          <div className="sm:pr-5 flex flex-col gap-1">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
              Monthly Premium
            </p>
            <p className="text-[42px] sm:text-[46px] font-bold tracking-[-0.04em] leading-none tabular-nums text-[var(--text-primary)]">
              ${quote.monthlyPremium}
            </p>
            <p className="text-[11.5px] text-[var(--text-muted)]">per month draft</p>
          </div>

          <div className="sm:px-5 flex flex-col gap-1">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Annual Premium
            </p>
            <p className="text-[42px] sm:text-[46px] font-bold tracking-[-0.04em] leading-none tabular-nums text-emerald-500 dark:text-emerald-400">
              {formatCurrency(quote.annualPremium)}
            </p>
            <p className="text-[11.5px] text-[var(--text-muted)]">annualized AP (×12)</p>
          </div>

          <div className="sm:pl-5 flex flex-col gap-1">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
              Est. Coverage
            </p>
            <p className="text-[38px] sm:text-[40px] font-bold tracking-[-0.04em] leading-none tabular-nums text-[var(--text-primary)]">
              {formatCurrency(quote.estimatedCoverage)}
            </p>
            <p className="text-[11.5px] text-[var(--text-muted)]">
              ~${quote.ratePerThousandMonthly.toFixed(2)} / $1k mo
            </p>
          </div>
        </div>

        {/* Real-Time Monthly Premium Adjuster */}
        <div className="relative flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[12.5px] font-bold">Adjust Monthly Premium in Real Time</p>
              <p className="text-[11.5px] text-[var(--text-muted)]">
                Min required: <strong className="text-[var(--text-primary)]">${quote.minRequiredMonthly}/mo</strong> ({formatCurrency(quote.limits.minFace)} face) · Max cap {formatCurrency(quote.limits.maxFace)}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyMonthly(quote.monthlyPremium - 5)}
                className="glass-btn w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                aria-label="Decrease monthly premium by $5"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <div className="relative">
                <span className="text-[12px] text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2">$</span>
                <input
                  type="number"
                  min={15}
                  max={quote.limits.maxMonthlySlider}
                  value={quote.monthlyPremium}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (!Number.isNaN(v)) applyMonthly(v);
                  }}
                  className="glass-input !w-[76px] !py-1.5 !pl-6 !pr-2 !text-[13.5px] !font-bold tabular-nums text-center"
                />
              </div>
              <button
                type="button"
                onClick={() => applyMonthly(quote.monthlyPremium + 5)}
                className="glass-btn w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                aria-label="Increase monthly premium by $5"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <input
            type="range"
            className="ios-slider w-full"
            min={15}
            max={quote.limits.maxMonthlySlider}
            step={5}
            value={Math.min(quote.limits.maxMonthlySlider, Math.max(15, quote.monthlyPremium))}
            onChange={(e) => applyMonthly(Number(e.target.value))}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>$15/mo</span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyMonthly(quote.minRequiredMonthly)}
                className="rounded-full px-2.5 py-1 bg-black/5 dark:bg-white/8 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] font-semibold transition-colors cursor-pointer"
              >
                Snap Min (${quote.minRequiredMonthly})
              </button>
              <button
                type="button"
                onClick={snapToOptimal}
                className="rounded-full px-2.5 py-1 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 font-semibold transition-colors cursor-pointer"
              >
                Best Fit ({formatCurrency(quote.optimalCoverageTarget)})
              </button>
            </div>
            <span>${quote.limits.maxMonthlySlider}/mo</span>
          </div>

          {/* Live Minimum / Optimal Requirement Meter */}
          <div className="rounded-2xl px-4 py-3 border border-[var(--divider)] bg-black/3 dark:bg-white/[0.03] flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-[12px] font-bold inline-flex items-center gap-1.5"
                style={{ color: fitColor }}
              >
                {quote.fitStatus === 'below_min' ? (
                  <AlertTriangle className="w-3.5 h-3.5" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                {quote.fitLabel}
              </span>
              <span className="text-[11px] font-semibold text-[var(--text-muted)] tabular-nums">
                {quote.limits.label}
              </span>
            </div>
            <div className="h-2 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{
                  width: `${Math.max(quote.fitStatus === 'below_min' ? 10 : 18, quote.coverageStepPct)}%`,
                  background: fitColor,
                }}
              />
            </div>
            <p className="text-[12px] text-[var(--text-secondary)] leading-snug">
              {quote.fitDetail}
            </p>
          </div>
        </div>

        {/* Pitch & Disclaimer */}
        <div className="relative flex flex-col gap-1.5">
          <p className="text-[12.5px] italic text-[var(--text-secondary)]">
            “{activeEv.carrier.pitch}”
          </p>
          <p className="text-[11px] text-[var(--text-muted)] flex items-start gap-1.5 leading-snug">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--accent)]" />
            {quote.limits.disclaimer}
          </p>
        </div>

        {/* Footer Actions */}
        <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[var(--divider)]">
          <label className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={createFollowUpTask}
              onChange={(e) => setCreateFollowUpTask(e.target.checked)}
              className="accent-[var(--accent)] w-4 h-4"
            />
            Create follow-up task for today
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={CARRIER_EAPP_PORTALS[activeEv.carrierId].url}
              target="_blank"
              rel="noopener noreferrer"
              className="glass-btn rounded-full px-3.5 py-2.5 text-[12.5px] font-semibold inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[var(--accent)]" /> {activeEv.carrier.shortName} E-App
            </a>
            {onOpenComparison ? (
              <button
                type="button"
                onClick={onOpenComparison}
                className="glass-btn rounded-full px-3.5 py-2.5 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <TrendingUp className="w-3.5 h-3.5 text-emerald-500" /> Compare Chart
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="glass-btn rounded-full px-4 py-2.5 text-[13px] font-semibold cursor-pointer"
            >
              View Breakdown
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onSaveToCrm(createFollowUpTask);
              }}
              className="primary-glass-btn rounded-full px-5 py-2.5 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-4 h-4" /> Save to CRM
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
