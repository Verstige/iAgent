import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  CalendarClock,
  CheckCircle2,
  DollarSign,
  Lock,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  getBonusProgress,
  getCurrentRank,
  MONTHLY_BONUS_TIERS,
} from '../data/compensationData';
import type { CrmClient, TeamMember } from '../types';
import { formatCurrency } from '../utils/storage';
import { GlassCard } from './GlassUI';

export function PaymentsView({
  activeUser,
  clients,
  overrideEst,
  onOpenRankings,
}: {
  activeUser: TeamMember;
  clients: CrmClient[];
  overrideEst: number;
  onOpenRankings: () => void;
}) {
  const [scope, setScope] = useState<'issued_all' | 'this_month'>('issued_all');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const currentMonth = new Date().toISOString().slice(0, 7);

  const personalClients = useMemo(
    () =>
      clients.filter(
        (c) =>
          (c.ownerId === activeUser.id || !c.ownerId) &&
          (c.stage === 'issued' || c.policy?.status === 'issued')
      ),
    [clients, activeUser.id]
  );

  const scopedClients = useMemo(() => {
    if (scope === 'this_month') {
      return personalClients.filter((c) => {
        const refDate = c.policy?.effectiveDate || c.policy?.submittedDate || c.updatedAt;
        return (refDate || '').slice(0, 7) === currentMonth;
      });
    }
    return personalClients;
  }, [personalClients, scope, currentMonth]);

  const issuedIP = scopedClients.reduce(
    (sum, c) => sum + (c.policy?.monthlyPremium || 0) * 12,
    0
  );

  const pendingClients = clients.filter(
    (c) =>
      (c.ownerId === activeUser.id || !c.ownerId) &&
      (c.stage === 'app_submitted' || c.stage === 'pending_uw')
  );
  const pendingAP = pendingClients.reduce(
    (sum, c) => sum + (c.policy?.monthlyPremium || 0) * 12,
    0
  );

  const compLevel = Math.max(80, Math.min(145, activeUser.compLevel || 80));
  const rank = getCurrentRank(compLevel);

  // Blueprint Pillars 1 & 2 math:
  // Gross commission = IP × (compLevel / 100)
  // Advance = 75% (9 months) · Backend = 25% (months 10, 11, 12 evenly)
  const grossPersonalComm = issuedIP * (compLevel / 100);
  const advance75 = grossPersonalComm * 0.75;
  const backend25 = grossPersonalComm * 0.25;
  const monthlyBackendSlice = backend25 / 3;

  const bonusInfo = getBonusProgress(issuedIP);
  const unlockedBonus = bonusInfo.unlocked?.bonus || 0;
  const totalEstPay = grossPersonalComm + unlockedBonus + overrideEst;

  return (
    <div className="flex flex-col gap-5 animate-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-[10.5px] font-bold uppercase tracking-[0.2em] text-[var(--accent)] flex items-center gap-1.5">
            <Banknote className="w-3.5 h-3.5" />
            Real-Time Compensation &amp; Bonus Tracker
          </p>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight mt-0.5">
            Payments &amp; Monthly Bonuses
          </h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
            Automatically calculated from your CRM Issued Paid policies at your{' '}
            <strong className="text-[var(--accent)]">{compLevel}%</strong> contract ({rank.title}).
          </p>
        </div>

        <div className="flex items-center gap-1.5 glass-subtle rounded-full p-1 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setScope('issued_all')}
            className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer transition-all ${
              scope === 'issued_all' ? 'primary-glass-btn' : 'text-[var(--text-secondary)]'
            }`}
          >
            All Tracked IP
          </button>
          <button
            type="button"
            onClick={() => setScope('this_month')}
            className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer transition-all ${
              scope === 'this_month' ? 'primary-glass-btn' : 'text-[var(--text-secondary)]'
            }`}
          >
            This Month
          </button>
        </div>
      </div>

      {/* Transparent Oversized Payout Hero */}
      <GlassCard variant="strong" className="p-6 md:p-8 relative overflow-hidden flex flex-col gap-6">
        <div
          className="absolute -top-24 -right-24 w-72 h-72 rounded-full pointer-events-none blur-3xl opacity-20 bg-emerald-400"
          aria-hidden="true"
        />
        <div
          className="absolute -bottom-24 -left-24 w-64 h-64 rounded-full pointer-events-none blur-3xl opacity-16 bg-[#0a84ff]"
          aria-hidden="true"
        />

        <div className="relative grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-0 lg:divide-x divide-[var(--divider)]">
          <div className="lg:pr-6">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />
              75% Advance (9 Mo)
            </p>
            <p className="text-[38px] md:text-[44px] font-bold tracking-[-0.04em] leading-none tabular-nums mt-1.5">
              {formatCurrency(Math.round(advance75))}
            </p>
            <p className="text-[11.5px] text-[var(--text-muted)] mt-1">
              On {formatCurrency(issuedIP)} issued IP
            </p>
          </div>

          <div className="lg:px-6">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-sky-400" />
              25% Backend (Mos 10–12)
            </p>
            <p className="text-[38px] md:text-[44px] font-bold tracking-[-0.04em] leading-none tabular-nums mt-1.5 text-sky-400">
              {formatCurrency(Math.round(backend25))}
            </p>
            <p className="text-[11.5px] text-[var(--text-muted)] mt-1">
              ~{formatCurrency(Math.round(monthlyBackendSlice))}/mo × 3 mos
            </p>
          </div>

          <div className="lg:px-6">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              Producer Bonus
            </p>
            <p className="text-[38px] md:text-[44px] font-bold tracking-[-0.04em] leading-none tabular-nums mt-1.5 text-amber-500 dark:text-amber-400">
              {formatCurrency(unlockedBonus)}
            </p>
            <p className="text-[11.5px] text-[var(--text-muted)] mt-1">
              {bonusInfo.unlocked
                ? `Unlocked at ${formatCurrency(bonusInfo.unlocked.volumeIP)} IP`
                : 'Starts at $20,000 IP ($650)'}
            </p>
          </div>

          <div className="lg:pl-6">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)] flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Total Est. Earnings
            </p>
            <p className="text-[38px] md:text-[44px] font-bold tracking-[-0.04em] leading-none tabular-nums mt-1.5 text-emerald-500 dark:text-emerald-400">
              {formatCurrency(Math.round(totalEstPay))}
            </p>
            <p className="text-[11.5px] text-[var(--text-muted)] mt-1">
              Incl. {formatCurrency(Math.round(overrideEst))} team overrides
            </p>
          </div>
        </div>

        {/* Pending Pipeline Callout */}
        <div className="relative border-t border-[var(--divider)] pt-4 flex flex-wrap items-center justify-between gap-3 text-[12.5px]">
          <span className="text-[var(--text-secondary)]">
            Pending Writing AP waiting to issue:{' '}
            <strong className="text-[var(--text-primary)] tabular-nums">
              {formatCurrency(pendingAP)}
            </strong>{' '}
            ({pendingClients.length} app{pendingClients.length === 1 ? '' : 's'}) → Est.{' '}
            <strong className="text-[var(--accent)] tabular-nums">
              {formatCurrency(Math.round(pendingAP * (compLevel / 100) * 0.75))}
            </strong>{' '}
            upcoming advance
          </span>
          <button
            type="button"
            onClick={onOpenRankings}
            className="text-[var(--accent)] font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            View Ranking Grid <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </GlassCard>

      {/* Next Bonus Progress Card */}
      <GlassCard className="p-5 md:p-6 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-500" />
              Next Monthly Producer Bonus Target
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Calendar-month Issued Paid Life volume on bonusable carriers.
            </p>
          </div>
          {bonusInfo.next ? (
            <span className="rounded-full px-3 py-1 bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-amber-300 text-[12px] font-bold tabular-nums">
              {formatCurrency(bonusInfo.remainingToNext)} more IP → {formatCurrency(bonusInfo.next.bonus)}
            </span>
          ) : (
            <span className="rounded-full px-3 py-1 bg-emerald-500/15 border border-emerald-500/35 text-emerald-500 text-[12px] font-bold">
              Max Bonus Tier Reached ($20,000)!
            </span>
          )}
        </div>
        <div className="h-3 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
          <div
            className="h-full rounded-full"
            style={{
              width: mounted ? `${Math.max(4, bonusInfo.progressPct)}%` : '0%',
              background: 'linear-gradient(90deg, #f59e0b 0%, #10b981 100%)',
              transition: 'width 700ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          />
        </div>
      </GlassCard>

      {/* Full Monthly Producer Bonus Ladder (Exact Blueprint Slide 09) */}
      <GlassCard className="p-5 md:p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[17px] font-bold flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-emerald-500" />
              Monthly Producer Bonus Schedule
            </h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              Exact tiers from your New Broker Blueprint (minimum bonus $650).
            </p>
          </div>
          <span className="text-[11px] font-semibold text-[var(--text-muted)] tabular-nums">
            Current IP: {formatCurrency(issuedIP)}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {MONTHLY_BONUS_TIERS.map((tier) => {
            const unlocked = issuedIP >= tier.volumeIP;
            const pct = Math.min(100, (issuedIP / tier.volumeIP) * 100);
            return (
              <div
                key={tier.volumeIP}
                className={`rounded-2xl p-4 border flex flex-col gap-2 transition-all ${
                  unlocked
                    ? 'bg-emerald-500/12 border-emerald-500/40 shadow-[0_0_24px_rgba(16,185,129,0.12)]'
                    : 'glass-subtle border-[var(--divider)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)] tabular-nums">
                    {formatCurrency(tier.volumeIP)} IP
                  </span>
                  {unlocked ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-emerald-500">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Unlocked
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-[var(--text-muted)]">
                      <Lock className="w-3 h-3" /> {Math.round(pct)}%
                    </span>
                  )}
                </div>
                <p
                  className={`text-3xl font-bold tracking-tight tabular-nums leading-none ${
                    unlocked ? 'text-emerald-500 dark:text-emerald-400' : 'text-[var(--text-primary)]'
                  }`}
                >
                  {formatCurrency(tier.bonus)}
                </p>
                <div className="h-1.5 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden mt-1">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: mounted ? `${Math.max(4, pct)}%` : '0%',
                      background: unlocked ? '#10b981' : '#0a84ff',
                      transition: 'width 600ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  />
                </div>
                {tier.note ? (
                  <p className="text-[10px] text-[var(--text-muted)]">{tier.note}</p>
                ) : null}
              </div>
            );
          })}
        </div>

        {/* Blueprint Bonus Eligibility Note */}
        <div className="rounded-2xl p-3.5 bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5 text-[11.5px] text-[var(--text-secondary)]">
          <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Bonus Terms (from Blueprint):</strong> Must be in good standing. Agency reserves
            the right to garnish lead debt, carrier debt, licensing fees, or outstanding balances from
            production bonuses. Volume is counted per calendar month on bonusable carriers only.
          </p>
        </div>
      </GlassCard>

      {/* Backend / Residual Payout Timeline */}
      <GlassCard className="p-5 flex flex-col gap-3">
        <h2 className="text-[15.5px] font-bold flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-[var(--accent)]" />
          How Your Payout Splits (5-Pillar Timeline)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="glass-subtle rounded-2xl p-4">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--accent)]">
              Upon Issue · Advance
            </p>
            <p className="text-2xl font-bold tabular-nums mt-1">{formatCurrency(Math.round(advance75))}</p>
            <p className="text-[11.5px] text-[var(--text-muted)] mt-1">
              75% (9 months) paid upfront on first cleared draft.
            </p>
          </div>
          <div className="glass-subtle rounded-2xl p-4">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-sky-400">
              Months 10, 11 &amp; 12 · Backends
            </p>
            <p className="text-2xl font-bold tabular-nums mt-1">
              {formatCurrency(Math.round(monthlyBackendSlice))}/mo
            </p>
            <p className="text-[11.5px] text-[var(--text-muted)] mt-1">
              Remaining 25% ({formatCurrency(Math.round(backend25))}) split evenly across mos 10–12.
            </p>
          </div>
          <div className="glass-subtle rounded-2xl p-4">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-500">
              Month 13+ · Residuals
            </p>
            <p className="text-2xl font-bold tabular-nums mt-1 flex items-center gap-1.5">
              3%–8% <TrendingUp className="w-4 h-4 text-emerald-500" />
            </p>
            <p className="text-[11.5px] text-[var(--text-muted)] mt-1">
              Ongoing monthly renewals on active permanent policies (term typically excluded).
            </p>
          </div>
        </div>
      </GlassCard>
    </div>
  );
}
