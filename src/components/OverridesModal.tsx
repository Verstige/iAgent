import { useEffect } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  GitBranch,
  Layers,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  evaluateBuilderRule,
  getCurrentRank,
  getNextRank,
} from '../data/compensationData';
import type { TeamMember } from '../types';
import { formatCurrency } from '../utils/storage';

export interface OverrideAgentRow {
  member: TeamMember;
  ap: number;
  issued: number;
  spreadFromActive: number;
  overrideForActive: number;
}

export function OverridesModal({
  activeUser,
  rows,
  totalTeamAP,
  overrideEst,
  onClose,
}: {
  activeUser: TeamMember;
  rows: OverrideAgentRow[];
  totalTeamAP: number;
  overrideEst: number;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const personalRow = rows.find((r) => r.member.id === activeUser.id);
  const personalIP = personalRow?.ap || 0;
  const downlineRows = rows.filter((r) => r.member.id !== activeUser.id);

  const avgSpread = totalTeamAP - personalIP > 0
    ? (overrideEst / Math.max(1, totalTeamAP - personalIP)) * 100
    : 0;
  const overrideAdvance = overrideEst * 0.75;
  const overrideBackend = overrideEst * 0.25;

  const builderAudit = evaluateBuilderRule({
    personalIP,
    directLegIPs: downlineRows.map((r) => ({ name: r.member.name, ip: r.ap })),
  });

  const currentRank = getCurrentRank(activeUser.compLevel || 80);
  const nextRank = getNextRank(activeUser.compLevel || 80);
  const nextBuilderTarget = nextRank?.builderIP || 0;
  const remainingBuilder = Math.max(0, nextBuilderTarget - builderAudit.qualifyingTotal);
  const legsNeeded = Math.max(0, (nextRank?.builderLegs || 0) - builderAudit.legsAt10k);

  return (
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Commission overrides and builder analytics"
    >
      <div
        className="absolute inset-0 bg-black/48 dark:bg-black/70 backdrop-blur-xl"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-[760px] max-h-[92vh] overflow-y-auto rounded-[32px] border border-white/25 dark:border-white/14 bg-white/82 dark:bg-[#080a10]/85 backdrop-blur-3xl shadow-[0_36px_100px_rgba(0,0,0,0.62)] p-5 sm:p-7 flex flex-col gap-5 animate-in">
        <div
          className="absolute -top-24 -right-24 w-72 h-72 rounded-full pointer-events-none blur-3xl opacity-20 bg-purple-500"
          aria-hidden="true"
        />

        {/* Header */}
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <p className="text-[12px] font-bold uppercase tracking-[0.2em] text-[var(--accent)] flex items-center gap-1.5">
              <GitBranch className="w-3.5 h-3.5" />
              Team Overrides &amp; Builder Analytics
            </p>
            <h2 className="text-2xl font-bold tracking-tight mt-0.5">
              {activeUser.name} · {activeUser.compLevel}% ({currentRank.title})
            </h2>
            <p className="text-[12.5px] text-[var(--text-secondary)]">
              Live spread calculations, 50% max leg audit &amp; exact next steps to grow your hierarchy.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-btn rounded-full p-2 cursor-pointer shrink-0"
            aria-label="Close overrides pop-up"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Transparent KPI Strip */}
        <div className="relative grid grid-cols-1 sm:grid-cols-3 border-t border-b border-[var(--divider)] py-4 gap-4 sm:gap-0 sm:divide-x divide-[var(--divider)]">
          <div className="sm:pr-5">
            <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Est. Team Overrides
            </p>
            <p className="text-[36px] font-bold tracking-[-0.04em] leading-none tabular-nums text-emerald-500 dark:text-emerald-400 mt-1">
              {formatCurrency(Math.round(overrideEst))}
            </p>
            <p className="text-[12px] text-[var(--text-muted)] mt-1">
              {avgSpread.toFixed(1)}% avg spread across {downlineRows.length} agent{downlineRows.length === 1 ? '' : 's'}
            </p>
          </div>
          <div className="sm:px-5">
            <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Override Advance (75%)
            </p>
            <p className="text-[36px] font-bold tracking-[-0.04em] leading-none tabular-nums mt-1">
              {formatCurrency(Math.round(overrideAdvance))}
            </p>
            <p className="text-[12px] text-[var(--text-muted)] mt-1">
              Paid on downline first draft
            </p>
          </div>
          <div className="sm:pl-5">
            <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Backend (25%)
            </p>
            <p className="text-[36px] font-bold tracking-[-0.04em] leading-none tabular-nums text-[var(--text-secondary)] mt-1">
              {formatCurrency(Math.round(overrideBackend))}
            </p>
            <p className="text-[12px] text-[var(--text-muted)] mt-1">
              Months 10, 11 &amp; 12 payout
            </p>
          </div>
        </div>

        {/* Agent Commission Levels & Spread Table */}
        <div className="relative overflow-x-auto rounded-2xl border border-[var(--divider)]">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--divider)] bg-black/[0.03] dark:bg-white/[0.03] text-[12px] uppercase tracking-wider text-[var(--text-muted)]">
                <th className="py-2.5 px-3">Agent</th>
                <th className="py-2.5 px-3">Comp Level</th>
                <th className="py-2.5 px-3">Tracked AP</th>
                <th className="py-2.5 px-3">Your Spread</th>
                <th className="py-2.5 px-3">Est. Override</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--divider)]">
              {rows.map((r) => {
                const isSelf = r.member.id === activeUser.id;
                const legAudit = builderAudit.legBreakdown.find((l) => l.name === r.member.name);
                return (
                  <tr key={r.member.id}>
                    <td className="py-2.5 px-3 font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        {r.member.name}
                        {isSelf ? (
                          <span className="text-[12px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                            You
                          </span>
                        ) : null}
                        {legAudit?.exceeds50 ? (
                          <span className="text-[12px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-500 inline-flex items-center gap-0.5">
                            <AlertTriangle className="w-2.5 h-2.5" /> &gt;50%
                          </span>
                        ) : null}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-bold tabular-nums text-[var(--accent)]">
                      {r.member.compLevel}%
                    </td>
                    <td className="py-2.5 px-3 tabular-nums">{formatCurrency(r.ap)}</td>
                    <td className="py-2.5 px-3 tabular-nums text-[var(--text-secondary)]">
                      {isSelf ? '—' : `${r.spreadFromActive}%`}
                    </td>
                    <td className="py-2.5 px-3 font-bold tabular-nums text-emerald-500 dark:text-emerald-400">
                      {isSelf ? '—' : formatCurrency(Math.round(r.overrideForActive))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Next Steps Builder Roadmap */}
        <div className="relative rounded-2xl p-4 bg-[var(--accent-soft)] border border-[var(--accent)]/25 flex flex-col gap-2">
          <p className="text-[12px] font-bold text-[var(--accent)] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            Next Steps to Reach {nextRank ? `${nextRank.level}% (${nextRank.title})` : 'Max Rank'}
          </p>
          <ul className="space-y-1.5 text-[12px] text-[var(--text-primary)]">
            <li className="flex items-start gap-2">
              <Layers className="w-3.5 h-3.5 text-[var(--accent)] shrink-0 mt-0.5" />
              <span>
                Qualifying Builder IP (50% rule &amp; $25k personal cap):{' '}
                <strong className="tabular-nums">{formatCurrency(builderAudit.qualifyingTotal)}</strong>
                {nextRank?.builderIP ? (
                  remainingBuilder > 0 ? (
                    <> — need <strong className="tabular-nums">{formatCurrency(remainingBuilder)}</strong> more team IP.</>
                  ) : (
                    <> — volume met! Hold 2 consecutive months.</>
                  )
                ) : null}
              </span>
            </li>
            {nextRank?.builderLegs ? (
              <li className="flex items-start gap-2">
                <Users className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                <span>
                  Legs at $10k+ IP: <strong className="tabular-nums">{builderAudit.legsAt10k}/{nextRank.builderLegs}</strong>
                  {legsNeeded > 0 ? ` — recruit or develop ${legsNeeded} more producing leg${legsNeeded === 1 ? '' : 's'}.` : ' — leg requirement satisfied!'}
                </span>
              </li>
            ) : (
              <li className="flex items-start gap-2">
                <ArrowRight className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                <span>
                  Share your invite code (<strong className="text-[var(--accent)]">{activeUser.inviteCode}</strong>) to add balanced legs so no single leg exceeds 50% of hierarchy volume.
                </span>
              </li>
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
