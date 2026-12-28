import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Lock } from 'lucide-react';
import {
  getBonusProgress,
  getCurrentRank,
  MONTHLY_BONUS_TIERS,
} from '../data/compensationData';
import type { CrmClient, TeamMember } from '../types';
import { formatCurrency, todayISO } from '../utils/storage';
import { computeUserProduction } from '../utils/productionMetrics';
import { GlassCard, ListGroup, PageHeader, SectionHeader, SegmentedControl } from './GlassUI';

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

  const currentMonth = todayISO().slice(0, 7);

  const prod = useMemo(
    () =>
      computeUserProduction(activeUser.id, clients, {
        scopeToPersonal: true,
        currentMonthOnly: scope === 'this_month' ? currentMonth : undefined,
      }),
    [activeUser.id, clients, scope, currentMonth]
  );

  const issuedIP = prod.issuedPaidAP;
  const pendingAP = prod.writingAP;
  const pendingCount = prod.writingCount;

  const compLevel = Math.max(80, Math.min(145, activeUser.compLevel || 80));
  const rank = getCurrentRank(compLevel);

  const grossPersonalComm = issuedIP * (compLevel / 100);
  const advance75 = grossPersonalComm * 0.75;
  const backend25 = grossPersonalComm * 0.25;
  const monthlyBackendSlice = backend25 / 3;

  const bonusInfo = getBonusProgress(issuedIP);
  const unlockedBonus = bonusInfo.unlocked?.bonus || 0;
  const totalEstPay = grossPersonalComm + unlockedBonus + overrideEst;

  return (
    <div className="flex flex-col gap-8 animate-in">
      <PageHeader
        eyebrow={`Compensation · ${compLevel}% ${rank.title}`}
        title="Payments & bonuses"
        subtitle="Automatically calculated from your issued paid policies and team overrides."
        actions={
          <SegmentedControl
            options={[
              { value: 'issued_all', label: 'All tracked IP' },
              { value: 'this_month', label: 'This month' },
            ]}
            value={scope}
            onChange={setScope}
          />
        }
      />

      {/* Focal Earnings Summary */}
      <GlassCard variant="strong" className="p-6 sm:p-8 flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-[13px] font-medium text-[var(--text-muted)]">
              Total estimated earnings
            </p>
            <p className="text-[40px] sm:text-[52px] font-bold tracking-[-0.035em] leading-none tabular-nums text-[var(--text-primary)] mt-1.5">
              {formatCurrency(Math.round(totalEstPay))}
            </p>
            <p className="text-[13px] text-[var(--text-muted)] mt-2 tabular-nums">
              Includes {formatCurrency(Math.round(overrideEst))} team overrides
              {unlockedBonus > 0 ? ` and ${formatCurrency(unlockedBonus)} bonus` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenRankings}
            className="text-[13px] font-medium text-[var(--accent)] hover:opacity-75 inline-flex items-center gap-1 min-h-[44px] sm:min-h-0 cursor-pointer self-start sm:self-end transition-opacity"
          >
            Ranking guide <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 border-t border-[var(--divider)] pt-6 gap-6 sm:gap-0 sm:divide-x divide-[var(--divider)]">
          <div className="sm:pr-6">
            <p className="text-[12.5px] font-medium text-[var(--text-muted)]">
              75% advance (9 months)
            </p>
            <p className="text-[28px] font-bold tracking-[-0.025em] tabular-nums mt-1 text-[var(--text-primary)]">
              {formatCurrency(Math.round(advance75))}
            </p>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5 tabular-nums">
              On {formatCurrency(issuedIP)} issued IP
            </p>
          </div>
          <div className="sm:px-6">
            <p className="text-[12.5px] font-medium text-[var(--text-muted)]">
              25% backend (months 10–12)
            </p>
            <p className="text-[28px] font-bold tracking-[-0.025em] tabular-nums mt-1 text-[var(--text-primary)]">
              {formatCurrency(Math.round(backend25))}
            </p>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5 tabular-nums">
              ~{formatCurrency(Math.round(monthlyBackendSlice))}/mo over 3 months
            </p>
          </div>
          <div className="sm:pl-6">
            <p className="text-[12.5px] font-medium text-[var(--text-muted)]">
              Producer bonus
            </p>
            <p className="text-[28px] font-bold tracking-[-0.025em] tabular-nums mt-1 text-[var(--status-ok)]">
              {formatCurrency(unlockedBonus)}
            </p>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5 tabular-nums">
              {bonusInfo.unlocked
                ? `Unlocked at ${formatCurrency(bonusInfo.unlocked.volumeIP)} IP`
                : 'Starts at $20,000 IP ($650)'}
            </p>
          </div>
        </div>

        <div className="border-t border-[var(--divider)] pt-4 text-[13px] text-[var(--text-secondary)]">
          Pending writing AP:{' '}
          <strong className="font-semibold text-[var(--text-primary)] tabular-nums">
            {formatCurrency(pendingAP)}
          </strong>{' '}
          ({pendingCount} app{pendingCount === 1 ? '' : 's'}) · Estimated upcoming advance:{' '}
          <strong className="font-semibold text-[var(--text-primary)] tabular-nums">
            {formatCurrency(Math.round(pendingAP * (compLevel / 100) * 0.75))}
          </strong>
        </div>
      </GlassCard>

      {/* Next Bonus Target */}
      <section className="flex flex-col gap-3">
        <SectionHeader
          title="Next monthly bonus"
          subtitle="Calendar-month issued paid life volume on bonusable carriers."
          action={
            bonusInfo.next ? (
              <span className="text-[13px] font-medium text-[var(--text-secondary)] tabular-nums">
                {formatCurrency(bonusInfo.remainingToNext)} to {formatCurrency(bonusInfo.next.bonus)}
              </span>
            ) : (
              <span className="pill-ok rounded-full px-2.5 py-0.5 text-[12px] font-medium">
                Max tier reached
              </span>
            )
          }
        />
        <GlassCard className="p-5">
          <div className="h-2 rounded-full bg-[var(--bg-fill-hover)] overflow-hidden">
            <div
              className="h-full rounded-full"
              style={{
                width: mounted ? `${Math.max(2, bonusInfo.progressPct)}%` : '0%',
                background: 'var(--accent)',
                transition: 'width 650ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[12px] text-[var(--text-muted)] mt-2.5 tabular-nums">
            <span>Current: {formatCurrency(issuedIP)} IP</span>
            <span>
              {bonusInfo.next
                ? `Target: ${formatCurrency(bonusInfo.next.volumeIP)} IP`
                : 'Top tier unlocked'}
            </span>
          </div>
        </GlassCard>
      </section>

      {/* Monthly Bonus Schedule — clean grouped list */}
      <section className="flex flex-col gap-3">
        <SectionHeader
          title="Bonus schedule"
          subtitle="Standard monthly producer tiers (minimum bonus $650)."
        />
        <ListGroup>
          {MONTHLY_BONUS_TIERS.map((tier) => {
            const unlocked = issuedIP >= tier.volumeIP;
            const pct = Math.min(100, (issuedIP / tier.volumeIP) * 100);
            return (
              <div
                key={tier.volumeIP}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  {unlocked ? (
                    <CheckCircle2 className="w-5 h-5 text-[var(--status-ok)] shrink-0" />
                  ) : (
                    <Lock className="w-4 h-4 text-[var(--text-muted)] opacity-60 shrink-0 ml-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-[var(--text-primary)] tabular-nums">
                      {formatCurrency(tier.bonus)} bonus
                    </p>
                    <p className="text-[12.5px] text-[var(--text-muted)] tabular-nums">
                      At {formatCurrency(tier.volumeIP)} issued paid IP
                      {tier.note ? ` · ${tier.note}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 sm:w-[200px] shrink-0">
                  <div className="flex-1 h-1.5 rounded-full bg-[var(--bg-fill-hover)] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: mounted ? `${Math.max(2, pct)}%` : '0%',
                        background: unlocked ? 'var(--status-ok)' : 'var(--accent)',
                        transition: 'width 550ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    />
                  </div>
                  <span
                    className={`text-[12px] font-medium tabular-nums w-10 text-right ${
                      unlocked ? 'text-[var(--status-ok)]' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {unlocked ? 'Done' : `${Math.round(pct)}%`}
                  </span>
                </div>
              </div>
            );
          })}
        </ListGroup>

        <div className="rounded-[16px] bg-[var(--bg-fill)] px-4 py-3.5 flex items-start gap-2.5 text-[12.5px] text-[var(--text-secondary)]">
          <AlertCircle className="w-4 h-4 text-[var(--text-muted)] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong className="font-semibold text-[var(--text-primary)]">Eligibility:</strong>{' '}
            Agents must remain in good standing. Outstanding lead debt, carrier debt, or licensing
            balances may be garnished from production bonuses.
          </p>
        </div>
      </section>

      {/* Payout Timeline */}
      <section className="flex flex-col gap-3">
        <SectionHeader title="How payouts split" />
        <ListGroup className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--divider)]">
          <div className="p-5 border-t-0">
            <p className="text-[12.5px] font-medium text-[var(--text-muted)]">
              Upon issue · Advance
            </p>
            <p className="text-[24px] font-bold tracking-tight tabular-nums mt-1 text-[var(--text-primary)]">
              {formatCurrency(Math.round(advance75))}
            </p>
            <p className="text-[12.5px] text-[var(--text-muted)] mt-1">
              75% (9 months) paid upfront on first cleared draft.
            </p>
          </div>
          <div className="p-5 border-t-0">
            <p className="text-[12.5px] font-medium text-[var(--text-muted)]">
              Months 10–12 · Backends
            </p>
            <p className="text-[24px] font-bold tracking-tight tabular-nums mt-1 text-[var(--text-primary)]">
              {formatCurrency(Math.round(monthlyBackendSlice))}/mo
            </p>
            <p className="text-[12.5px] text-[var(--text-muted)] mt-1">
              Remaining 25% ({formatCurrency(Math.round(backend25))}) split evenly.
            </p>
          </div>
          <div className="p-5 border-t-0">
            <p className="text-[12.5px] font-medium text-[var(--text-muted)]">
              Month 13+ · Residuals
            </p>
            <p className="text-[24px] font-bold tracking-tight tabular-nums mt-1 text-[var(--text-primary)]">
              3%–8%
            </p>
            <p className="text-[12.5px] text-[var(--text-muted)] mt-1">
              Ongoing renewals on active permanent policies.
            </p>
          </div>
        </ListGroup>
      </section>
    </div>
  );
}
