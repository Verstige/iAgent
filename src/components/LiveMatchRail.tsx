import { AlertTriangle, ArrowRight, ShieldCheck, Sparkles } from 'lucide-react';
import { PIVOT_LADDER } from '../data/carriers';
import type { UnderwritingResult, WalkthroughMode } from '../types';
import { CarrierDot, GlassCard, StatusPill } from './GlassUI';

export function LiveMatchRail({
  result,
  mode,
  onJumpToResults,
}: {
  result: UnderwritingResult;
  mode: WalkthroughMode;
  onJumpToResults?: () => void;
}) {
  const { primaryPick, backupPick, giTriggered, pivotStep } = result;

  return (
    <GlassCard variant="strong" className="p-5 flex flex-col gap-4 lg:sticky lg:top-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl flex items-center justify-center bg-[var(--accent-soft)] text-[var(--accent)]">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {mode === 'diy' ? 'Your Best Fit' : 'Live Match'}
            </p>
            <h3 className="text-[15px] font-bold leading-tight">
              {giTriggered ? 'Guaranteed Issue Path' : primaryPick.carrier.name}
            </h3>
          </div>
        </div>
        <StatusPill status={primaryPick.isGI ? 'depends' : primaryPick.status} label={primaryPick.isGI ? 'GI' : undefined} size="xs" />
      </div>

      {giTriggered ? (
        <div className="rounded-2xl p-3 bg-amber-500/12 border border-amber-500/25 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="text-[12px] leading-snug text-[var(--text-primary)]">
            <p className="font-semibold">
              {mode === 'diy'
                ? 'Guaranteed acceptance options are the fastest fit.'
                : 'GI-Everywhere trigger detected — skip standard apps.'}
            </p>
            <p className="text-[var(--text-secondary)] mt-0.5">{result.giTriggers.join(' · ')}</p>
          </div>
        </div>
      ) : null}

      <div
        className="rounded-2xl p-3.5 border"
        style={{
          background: primaryPick.carrier.accentSoft,
          borderColor: `${primaryPick.carrier.accent}35`,
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: primaryPick.carrier.accent }}>
            #1 Primary Pick
          </span>
          <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
            AM Best {primaryPick.carrier.amBest}
          </span>
        </div>
        <p className="text-[16px] font-bold mt-1">{primaryPick.carrier.name}</p>
        <p className="text-[12px] font-medium text-[var(--text-secondary)]">{primaryPick.productTier}</p>
        {mode === 'agent' ? (
          <p className="text-[12px] italic text-[var(--text-primary)]/85 mt-2 leading-snug">
            “{primaryPick.carrier.pitch}”
          </p>
        ) : null}
      </div>

      {backupPick ? (
        <div className="glass-subtle rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Backup #2</p>
            <div className="flex items-center gap-1.5 mt-0.5">
              <CarrierDot carrierId={backupPick.carrierId} size="sm" />
              <p className="text-[13px] font-semibold truncate">{backupPick.carrier.name}</p>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] truncate">{backupPick.productTier}</p>
          </div>
          <StatusPill status={backupPick.isGI ? 'depends' : backupPick.status} label={backupPick.isGI ? 'GI' : undefined} size="xs" />
        </div>
      ) : null}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            All Carriers
          </p>
          <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
            Rung {pivotStep}/5
          </span>
        </div>
        {result.evaluations.map((ev) => (
          <div
            key={ev.carrierId}
            className="flex items-center justify-between gap-2 py-1.5 border-b border-[var(--divider)] last:border-0"
          >
            <div className="flex items-center gap-2 min-w-0">
              <CarrierDot carrierId={ev.carrierId} size="sm" />
              <span className="text-[12.5px] font-medium truncate">{ev.carrier.shortName}</span>
            </div>
            <StatusPill
              status={ev.isGI ? 'depends' : ev.status}
              label={ev.isGI ? 'GI' : ev.status === 'ok' ? 'OK' : ev.status === 'depends' ? 'CHECK' : 'NO'}
              size="xs"
            />
          </div>
        ))}
      </div>

      {/* Mini Pivot Ladder */}
      <div className="space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
          Pivot Ladder
        </p>
        <div className="flex items-center gap-1">
          {PIVOT_LADDER.map((rung) => {
            const active = rung.step === pivotStep;
            return (
              <div
                key={rung.step}
                title={`Step ${rung.step}: ${rung.title}`}
                className={`flex-1 h-2 rounded-full transition-all duration-200 ${active ? 'scale-y-125' : 'opacity-25'}`}
                style={{ background: rung.color }}
              />
            );
          })}
        </div>
        <p className="text-[11.5px] text-[var(--text-secondary)] pt-0.5 leading-snug">
          <span className="font-semibold text-[var(--text-primary)]">
            {PIVOT_LADDER[pivotStep - 1].title}:
          </span>{' '}
          {PIVOT_LADDER[pivotStep - 1].carriers}
        </p>
      </div>

      {onJumpToResults ? (
        <button
          type="button"
          onClick={onJumpToResults}
          className="primary-glass-btn w-full rounded-2xl py-2.5 px-4 text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
        >
          View Full Game Plan
          <ArrowRight className="w-4 h-4" />
        </button>
      ) : null}

      <div className="flex items-start gap-1.5 text-[10.5px] text-[var(--text-muted)] leading-snug">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-75" />
        <span>Confirm in each carrier’s current agent guide before you submit.</span>
      </div>
    </GlassCard>
  );
}
