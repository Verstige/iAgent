import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Building2,
  CheckCircle2,
  GitBranch,
  Layers,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import {
  COMP_RULES,
  COMPENSATION_GRID,
  evaluateBuilderRule,
  FIVE_PILLARS,
  getCurrentRank,
  getNextRank,
  OVERRIDE_BLUEPRINT_EXAMPLES,
} from '../data/compensationData';
import {
  DEFAULT_AGENCY_SETTINGS,
  type AgencySettingsConfig,
  type TeamMember,
} from '../types';
import { formatCurrency } from '../utils/storage';
import { GlassCard } from './GlassUI';
import { AgencySettingsModal } from './AgencySettingsModal';

export function RankingsView({
  activeUser,
  issuedPaidAP,
}: {
  activeUser: TeamMember;
  issuedPaidAP: number;
}) {
  const [track, setTrack] = useState<'all' | 'producer' | 'builder'>('all');
  const [boardTab, setBoardTab] = useState<'producers' | 'agencies'>('producers');
  const [producers, setProducers] = useState<Array<{ id: string; name: string; agencyName: string; policies: number; monthly: number; ap: number }>>([]);
  const [agencies, setAgencies] = useState<Array<{ agencyName: string; agents: number; policies: number; monthly: number; ap: number }>>([]);
  const [boardNotice, setBoardNotice] = useState<string | null>(null);
  const [showAgencySettings, setShowAgencySettings] = useState(false);
  const [agencyConfig, setAgencyConfig] = useState<AgencySettingsConfig>(DEFAULT_AGENCY_SETTINGS);
  const isOwner = activeUser.role === 'owner' || String(activeUser.email || '').toLowerCase() === 'julylan.johnson@gmail.com';
  const canEditAgency = Boolean(
    activeUser.isLeader ||
      activeUser.isAdmin ||
      activeUser.role === 'owner' ||
      activeUser.role === 'leader' ||
      isOwner
  );

  useEffect(() => {
    let active = true;
    fetch('/api/agency-settings', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d?.config) return;
        setAgencyConfig(d.config);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeUser.agencyName]);

  useEffect(() => {
    let active = true;
    fetch('/api/leaderboard', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d) return;
        setProducers(Array.isArray(d.producers) ? d.producers : []);
        setAgencies(Array.isArray(d.agencies) ? d.agencies : []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Interactive 50% Max Leg Rule Calculator
  const [simPersonal, setSimPersonal] = useState(20000);
  const [simLeg1, setSimLeg1] = useState(45000);
  const [simLeg2, setSimLeg2] = useState(15000);
  const [simLeg3, setSimLeg3] = useState(10000);

  const compLevel = Math.max(80, Math.min(145, activeUser.compLevel || 80));
  const currentRank = getCurrentRank(compLevel);
  const nextRank = getNextRank(compLevel);

  const activeGrid =
    agencyConfig.customGrid && agencyConfig.customGrid.length > 0
      ? agencyConfig.customGrid
      : COMPENSATION_GRID;

  const filteredGrid = useMemo(() => {
    if (track === 'producer') return activeGrid.filter((r) => r.track !== 'builder_only');
    if (track === 'builder') return activeGrid.filter((r) => r.builderIP);
    return activeGrid;
  }, [track, activeGrid]);

  const builderSim = useMemo(
    () =>
      evaluateBuilderRule({
        personalIP: simPersonal,
        directLegIPs: [
          { name: 'Leg A', ip: simLeg1 },
          { name: 'Leg B', ip: simLeg2 },
          { name: 'Leg C', ip: simLeg3 },
        ],
      }),
    [simPersonal, simLeg1, simLeg2, simLeg3]
  );

  return (
    <div className="flex flex-col gap-6 animate-in">
      {/* Live Multi-Agency Leaderboard */}
      <GlassCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-lg font-bold">
              <Trophy className="w-5 h-5 text-[var(--status-ok)]" />
              Live Multi-Agency Leaderboard
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Tracks all producers alongside their agency name and live agency roll-ups.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full border border-[var(--divider)] bg-[var(--bg-fill)] p-0.5">
              <button
                type="button"
                onClick={() => setBoardTab('producers')}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                  boardTab === 'producers' ? 'bg-emerald-500 text-slate-950' : 'opacity-75 hover:opacity-100'
                }`}
              >
                <Users className="w-3.5 h-3.5" /> Producers
              </button>
              <button
                type="button"
                onClick={() => setBoardTab('agencies')}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                  boardTab === 'agencies' ? 'bg-emerald-500 text-slate-950' : 'opacity-75 hover:opacity-100'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" /> Agencies
              </button>
            </div>
            {canEditAgency && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const r = await fetch('/api/discord/post-leaderboard', {
                        method: 'POST',
                        credentials: 'include',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ producers }),
                      });
                      setBoardNotice(r.ok ? 'Posted leaderboard to Discord!' : 'Discord post failed.');
                    } catch {
                      setBoardNotice('Discord post failed.');
                    }
                    window.setTimeout(() => setBoardNotice(null), 4000);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                >
                  <Send className="w-3 h-3" /> Post to Discord
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const r = await fetch('/api/discord/post-huddle', {
                        method: 'POST',
                        credentials: 'include',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({}),
                      });
                      setBoardNotice(r.ok ? 'Posted Morning Huddle reminder!' : 'Huddle post failed.');
                    } catch {
                      setBoardNotice('Huddle post failed.');
                    }
                    window.setTimeout(() => setBoardNotice(null), 4000);
                  }}
                  className="rounded-full border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--status-ok)] hover:opacity-90 cursor-pointer"
                >
                  Huddle Reminder
                </button>
              </>
            )}
          </div>
        </div>

        {boardNotice && (
          <div className="rounded-xl border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-3 py-2 text-xs font-semibold text-[var(--status-ok)]">
            {boardNotice}
          </div>
        )}

        {boardTab === 'producers' ? (
          producers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-black/15 p-6 text-center text-xs opacity-65 dark:border-white/15">
              Connect to cloud to load live multi-agency producer rankings.
            </div>
          ) : (
            <div className="space-y-2">
              {producers.map((p, idx) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--divider)] bg-[var(--bg-fill)] px-4 py-3 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-7 text-center text-sm font-extrabold">
                      {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold">{p.name}</span>
                        <span className="rounded-full border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--status-ok)]">
                          {p.agencyName}
                        </span>
                      </div>
                      <div className="text-[12px] opacity-65">
                        {p.policies} {p.policies === 1 ? 'policy' : 'policies'} · {formatCurrency(p.monthly)}/mo
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-base font-extrabold text-[var(--status-ok)]">
                      {formatCurrency(p.ap)}
                    </div>
                    <div className="text-[12px] uppercase opacity-60">Annualized AP</div>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : agencies.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-black/15 p-6 text-center text-xs opacity-65 dark:border-white/15">
            No agencies loaded yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {agencies.map((a, idx) => (
              <div
                key={a.agencyName}
                className="rounded-2xl border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm">{a.agencyName}</span>
                  <span className="text-xs font-extrabold text-[var(--status-ok)]">#{idx + 1}</span>
                </div>
                <div className="text-2xl font-extrabold text-[var(--status-ok)]">{formatCurrency(a.ap)}</div>
                <div className="text-[12px] opacity-70">
                  {a.agents} agents · {a.policies} policies · {formatCurrency(a.monthly)}/mo
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
      {/* Hero Banner */}
      <GlassCard variant="strong" className="p-6 md:p-8 relative overflow-hidden flex flex-col gap-5">
        <div
          className="absolute -top-24 -right-24 w-72 h-72 rounded-full pointer-events-none blur-3xl opacity-22 bg-[var(--accent)]"
          aria-hidden="true"
        />

        <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[12px] font-bold uppercase tracking-[0.2em] text-[var(--accent)] flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5" />
              Official Agency Compensation &amp; Promotion Grid
            </p>
            <h1 className="text-2xl md:text-4xl font-bold tracking-tight">
              Rankings &amp; Building Structure
            </h1>
            <p className="text-[13.5px] text-[var(--text-secondary)] max-w-2xl">
              Full 80% → 145% progression straight from your New Broker Blueprint — understand
              Producer vs. Builder qualifications, the 50% Max Leg Rule, and the 5 Pillars of Income.
            </p>
          </div>

          <div className="flex flex-col items-end gap-2 shrink-0">
            {canEditAgency ? (
              <button
                type="button"
                onClick={() => setShowAgencySettings(true)}
                className="glass-btn rounded-full px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border border-[var(--status-ok-border)] text-[var(--status-ok)]"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" /> Customize Comp &amp; Goals
              </button>
            ) : null}
            <div className="glass-subtle rounded-[24px] px-5 py-4 text-center shrink-0 min-w-[175px]">
            <p className="text-[12px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
              Your Current Rank
            </p>
            <p className="text-4xl font-bold tabular-nums text-[var(--accent)] leading-none mt-1">
              {compLevel}%
            </p>
            <p className="text-[12px] font-semibold mt-1">{currentRank.title}</p>
            {nextRank ? (
              <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                Next: {nextRank.level}% ({formatCurrency(Math.max(0, (nextRank.producerIP || nextRank.builderIP || 0) - issuedPaidAP))} IP away)
              </p>
            ) : null}
            </div>
          </div>
        </div>
      </GlassCard>

      {/* Full Compensation Grid (80% → 145%) */}
      <GlassCard className="p-5 md:p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-bold flex items-center gap-2">
              <Layers className="w-4 h-4 text-[var(--accent)]" />
              Compensation Grid ({agencyConfig.startingCompLevel}% – {agencyConfig.maxCompLevel}%)
            </h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              {agencyConfig.advancePercent}% ({agencyConfig.advanceMonths}-mo) advance · Hit required volume for 2 consecutive months to promote.
              {agencyConfig.customNote ? ` · ${agencyConfig.customNote}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1 glass-subtle rounded-full p-1">
            {[
              { id: 'all' as const, label: 'All Levels' },
              { id: 'producer' as const, label: 'Producer (80–120%)' },
              { id: 'builder' as const, label: 'Builder (85–145%)' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTrack(t.id)}
                className={`rounded-full px-3 py-1 text-[12px] font-semibold cursor-pointer transition-all ${
                  track === t.id ? 'primary-glass-btn' : 'text-[var(--text-secondary)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-[var(--divider)] text-[12px] uppercase tracking-wider text-[var(--text-muted)]">
                <th className="py-2.5 px-3">Contract %</th>
                <th className="py-2.5 px-3">Rank Title</th>
                <th className="py-2.5 px-3">Producer Track (Personal IP)</th>
                <th className="py-2.5 px-3">Builder Track (Total Hierarchy IP)</th>
                <th className="py-2.5 px-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--divider)]">
              {filteredGrid.map((tier) => {
                const isCurrent = compLevel === tier.level;
                const isAchieved = compLevel > tier.level;
                const isNext = nextRank?.level === tier.level;
                return (
                  <tr
                    key={tier.level}
                    className={
                      isCurrent
                        ? 'bg-[var(--accent-soft)]'
                        : isNext
                        ? 'bg-emerald-500/[0.06]'
                        : 'hover:bg-white/[0.03]'
                    }
                  >
                    <td className="py-3 px-3 font-bold text-[15px] tabular-nums text-[var(--accent)]">
                      {tier.level}%
                    </td>
                    <td className="py-3 px-3 font-semibold">{tier.title}</td>
                    <td className="py-3 px-3 tabular-nums text-[var(--text-secondary)]">
                      {tier.level === 80
                        ? 'Starting contract'
                        : tier.producerIP
                        ? `${formatCurrency(tier.producerIP)} Personal IP`
                        : 'Builder only'}
                    </td>
                    <td className="py-3 px-3 tabular-nums">
                      {tier.builderIP ? (
                        <div className="flex flex-col">
                          <span className="font-semibold">
                            {formatCurrency(tier.builderIP)} Hierarchy IP
                          </span>
                          {tier.builderLegs ? (
                            <span className="text-[12px] text-[var(--status-warn)] font-semibold">
                              Requires {tier.builderLegs} legs @ {formatCurrency(tier.legMinIP || 10000)} each
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {isCurrent ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[12px] font-bold uppercase">
                          Current
                        </span>
                      ) : isAchieved ? (
                        <span className="inline-flex items-center gap-1 text-[var(--status-ok)] text-[12px] font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Unlocked
                        </span>
                      ) : isNext ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-[var(--status-ok-bg)] text-[var(--status-ok)] border border-[var(--status-ok-border)] text-[12px] font-bold uppercase">
                          Next Goal
                        </span>
                      ) : (
                        <span className="text-[12px] text-[var(--text-muted)]">Locked</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </GlassCard>

      {/* Interactive 50% Max Leg Rule & Builder Structure Visualizer */}
      <GlassCard className="p-5 md:p-6 flex flex-col gap-5">
        <div>
          <h2 className="text-[17px] font-bold flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-[var(--status-ok)]" />
            Building Structure &amp; 50% Max Leg Rule Calculator
          </h2>
          <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
            Personal production counts up to <strong>$25,000</strong> toward Builder promotion. If
            any single direct leg exceeds <strong>50%</strong> of total hierarchy IP, only{' '}
            <strong>50%</strong> of that leg’s IP receives credit.
          </p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Personal IP (Cap $25k)', val: simPersonal, set: setSimPersonal },
            { label: 'Leg A IP', val: simLeg1, set: setSimLeg1 },
            { label: 'Leg B IP', val: simLeg2, set: setSimLeg2 },
            { label: 'Leg C IP', val: simLeg3, set: setSimLeg3 },
          ].map((inp) => (
            <div key={inp.label}>
              <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                {inp.label}
              </label>
              <input
                type="number"
                min={0}
                step={2500}
                className="glass-input !py-2 !text-[13.5px] font-bold tabular-nums"
                value={inp.val}
                onChange={(e) => inp.set(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-[var(--divider)] pt-4">
          <div className="md:col-span-2 flex flex-col gap-2.5">
            {builderSim.legBreakdown.map((leg) => (
              <div key={leg.name} className="glass-subtle rounded-2xl p-3.5 flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                  <span className="font-bold flex items-center gap-1.5">
                    {leg.name}
                    {leg.qualifies10kLeg ? (
                      <span className="text-[12px] font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--status-ok-bg)] text-[var(--status-ok)]">
                        $10k Leg ✓
                      </span>
                    ) : null}
                    {leg.exceeds50 ? (
                      <span className="text-[12px] font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--status-warn-bg)] text-[var(--status-warn)] inline-flex items-center gap-1">
                        <AlertTriangle className="w-2.5 h-2.5" /> &gt;50% Rule Applied
                      </span>
                    ) : null}
                  </span>
                  <span className="tabular-nums text-[var(--text-secondary)]">
                    Raw {formatCurrency(leg.ip)} ({leg.sharePct.toFixed(0)}%) → Credited{' '}
                    <strong className="text-[var(--text-primary)]">{formatCurrency(leg.creditedIP)}</strong>
                  </span>
                </div>
                <div className="h-2 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, leg.sharePct)}%`,
                      background: leg.exceeds50 ? '#f59e0b' : 'var(--accent)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="glass-subtle rounded-2xl p-4 flex flex-col justify-between gap-3">
            <div>
              <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Qualifying Builder IP
              </p>
              <p className="text-4xl font-bold tabular-nums text-emerald-500 dark:text-emerald-400 mt-1">
                {formatCurrency(builderSim.qualifyingTotal)}
              </p>
              <p className="text-[12px] text-[var(--text-muted)] mt-1">
                Raw total: {formatCurrency(builderSim.rawHierarchyTotal)} · Personal counted:{' '}
                {formatCurrency(builderSim.cappedPersonal)}
              </p>
            </div>
            <div className="pt-2 border-t border-[var(--divider)] text-[12px]">
              <p className="font-semibold">
                Qualified $10k+ Legs:{' '}
                <span className="text-[var(--accent)] tabular-nums">{builderSim.legsAt10k}</span>
              </p>
            </div>
          </div>
        </div>
      </GlassCard>

      {/* 5 Pillars of Income + Override Blueprint Examples */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <GlassCard className="p-5 lg:col-span-7 flex flex-col gap-3.5">
          <h2 className="text-[16px] font-bold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--accent)]" />
            The 5 Pillars of Income
          </h2>
          <div className="flex flex-col gap-2.5">
            {FIVE_PILLARS.map((p) => (
              <div key={p.num} className="glass-subtle rounded-2xl p-3.5 flex items-start gap-3">
                <span
                  className="w-7 h-7 rounded-xl text-white text-[12px] font-bold flex items-center justify-center shrink-0 mt-0.5"
                  style={{ background: p.color }}
                >
                  {p.num}
                </span>
                <div>
                  <p className="text-[13.5px] font-bold">{p.title}</p>
                  <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                    {p.summary}
                  </p>
                  <p className="text-[12px] text-[var(--text-muted)] mt-1">{p.example}</p>
                </div>
              </div>
            ))}
          </div>
        </GlassCard>

        <GlassCard className="p-5 lg:col-span-5 flex flex-col gap-4">
          <h2 className="text-[16px] font-bold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--status-ok)]" />
            Promotion Rules &amp; Examples
          </h2>
          <div className="flex flex-col gap-2">
            {COMP_RULES.map((r) => (
              <div key={r.title} className="glass-subtle rounded-2xl px-3.5 py-2.5">
                <p className="text-[12.5px] font-bold">{r.title}</p>
                <p className="text-[12px] text-[var(--text-muted)] mt-0.5">{r.detail}</p>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-[var(--divider)] space-y-2.5">
            <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-purple-400" /> Override Scale Examples
            </p>
            {OVERRIDE_BLUEPRINT_EXAMPLES.map((ex) => (
              <div key={ex.label} className="glass-subtle rounded-2xl p-3 space-y-1 text-[12px]">
                <p className="font-bold text-[12.5px]">
                  {ex.label} (You at {ex.youLevel}%)
                </p>
                <p className="text-[var(--text-secondary)]">
                  {formatCurrency(ex.totalIP)} IP · {ex.avgSpreadLabel}
                </p>
                <p className="font-bold text-[var(--status-ok)] tabular-nums">
                  {formatCurrency(ex.estCommission)} Override → {formatCurrency(ex.advance)} Adv /{' '}
                  {formatCurrency(ex.backend)} Backend
                </p>
                <p className="text-[12px] text-[var(--text-muted)]">{ex.note}</p>
              </div>
            ))}
          </div>
        </GlassCard>
      </div>
      {showAgencySettings ? (
        <AgencySettingsModal
          agencyName={activeUser.agencyName || 'Your Agency'}
          initialConfig={agencyConfig}
          onClose={() => setShowAgencySettings(false)}
          onSaved={(next) => setAgencyConfig(next)}
        />
      ) : null}
    </div>
  );
}
