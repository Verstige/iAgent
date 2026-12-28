import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  CheckCircle2,
  ClipboardCopy,
  DollarSign,
  FileText,
  GitBranch,
  Info,
  Layers,
  Lock,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  Trash2,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { CARRIERS, CARRIER_ORDER, PIPELINE_STAGES } from '../data/carriers';
import { api } from '../services/api';
import {
  DEFAULT_AGENCY_SETTINGS,
  type AgencySettingsConfig,
  type AgentApplication,
  type CrmClient,
  type TeamMember,
  type TeamRole,
} from '../types';
import { computeBusinessMetrics } from '../utils/assistantEngine';
import { formatCurrency, todayISO, uid } from '../utils/storage';
import { getClientAnnualAP, isClientIssued, isClientWriting } from '../utils/productionMetrics';
import { GlassCard, SegmentedControl } from './GlassUI';
import { OverridesModal } from './OverridesModal';
import { AgencySettingsModal } from './AgencySettingsModal';

function resizeBrandingLogo(file: File, maxSize = 360): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas unavailable'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function BusinessView({
  clients,
  team,
  activeUser,
  isCloud = false,
  onSwitchUser,
  onAddMember,
  onDeleteMember,
  onOpenClient,
  onSaveAgencyBranding,
  onToast,
}: {
  clients: CrmClient[];
  team: TeamMember[];
  activeUser: TeamMember;
  isCloud?: boolean;
  onSwitchUser: (userId: string) => void;
  onAddMember: (member: TeamMember) => void;
  onUpdateMember: (member: TeamMember) => void;
  onDeleteMember: (memberId: string) => void;
  onOpenClient: (clientId: string) => void;
  onSaveAgencyBranding?: (patch: {
    agencyName?: string;
    agencyLogo?: string;
    brandingLocked?: boolean;
  }) => Promise<void> | void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [scope, setScope] = useState<'team' | 'personal'>('team');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showOverridesModal, setShowOverridesModal] = useState(false);
  const [showAgencySettings, setShowAgencySettings] = useState(false);
  const [agencyConfig, setAgencyConfig] = useState<AgencySettingsConfig>(DEFAULT_AGENCY_SETTINGS);
  const [agencyCustomized, setAgencyCustomized] = useState(false);
  const [recruitedApps, setRecruitedApps] = useState<AgentApplication[]>([]);
  const [brandNameDraft, setBrandNameDraft] = useState<string | null>(null);
  const [savingBranding, setSavingBranding] = useState(false);
  const brandLogoRef = useRef<HTMLInputElement>(null);
  const brandingLockedByUpline = Boolean(activeUser.brandingLockedByUpline);
  const effectiveBrandNameDraft = brandNameDraft ?? (activeUser.agencyName || '');

  const canEditAgency = Boolean(
    activeUser.isLeader ||
      activeUser.isAdmin ||
      activeUser.role === 'owner' ||
      activeUser.role === 'leader'
  );

  useEffect(() => {
    if (!isCloud) return;
    let active = true;
    fetch('/api/agency-settings', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d?.config) return;
        setAgencyConfig(d.config);
        setAgencyCustomized(Boolean(d.isCustomized));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isCloud, activeUser.agencyName]);

  // Load applicants who picked this Leader (or anyone in their downline) under "Referred By"
  useEffect(() => {
    if (!isCloud) return;
    let active = true;
    api
      .getLeaderApplicants()
      .then((res) => {
        if (active) setRecruitedApps(res.applications || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isCloud, activeUser.id]);

  const metrics = useMemo(
    () => computeBusinessMetrics(activeUser.id, clients, team),
    [activeUser.id, clients, team]
  );

  const viewClients = scope === 'team' ? metrics.scopeClients : metrics.personalClients;

  // Carrier mix (by AP of policies with monthlyPremium > 0)
  const carrierMix = useMemo(() => {
    const totals = CARRIER_ORDER.map((cid) => {
      const matching = viewClients.filter((c) => c.policy?.carrierId === cid && (c.policy?.monthlyPremium || 0) > 0);
      const ap = matching.reduce((s, c) => s + (c.policy?.monthlyPremium || 0) * 12, 0);
      return { cid, carrier: CARRIERS[cid], count: matching.length, ap };
    }).filter((r) => r.ap > 0);
    const total = totals.reduce((s, r) => s + r.ap, 0);
    return { rows: totals.sort((a, b) => b.ap - a.ap), total };
  }, [viewClients]);

  // 6-month production bars from real createdAt/submittedDate timestamps
  const currentMonthKey = todayISO().slice(0, 7);
  const monthlyBars = useMemo(() => {
    const [yr, mo] = currentMonthKey.split('-').map(Number);
    const months: Array<{ key: string; label: string; personal: number; team: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(yr, mo - 1 - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleString('en-US', { month: 'short' });
      months.push({ key, label, personal: 0, team: 0 });
    }
    const map = new Map(months.map((m) => [m.key, m]));
    for (const c of metrics.scopeClients) {
      const ap = (c.policy?.monthlyPremium || 0) * 12;
      if (!ap) continue;
      const dateStr = c.policy?.submittedDate || c.policy?.effectiveDate || c.createdAt.slice(0, 10);
      const key = dateStr.slice(0, 7);
      const bucket = map.get(key);
      if (!bucket) continue;
      if ((c.ownerId || 'user-owner') === activeUser.id) bucket.personal += ap;
      else bucket.team += ap;
    }
    return months;
  }, [metrics.scopeClients, activeUser.id, currentMonthKey]);

  const maxMonthVal = Math.max(1000, ...monthlyBars.map((b) => b.personal + b.team));

  // Pipeline conversion funnel
  const funnel = useMemo(() => {
    const total = Math.max(1, viewClients.length);
    return PIPELINE_STAGES.map((st) => {
      const count = viewClients.filter((c) => c.stage === st.id).length;
      return { ...st, count, pct: Math.round((count / total) * 100) };
    });
  }, [viewClients]);

  // Team Leaderboard (visible downline + self)
  const leaderboard = useMemo(() => {
    const memberMap = new Map(team.map((m) => [m.id, m]));
    return team
      .filter((m) => metrics.scopeIds.has(m.id))
      .map((m) => {
        const mc = clients.filter((c) => (c.ownerId || activeUser.id) === m.id);
        const ap = mc.reduce((s, c) => s + getClientAnnualAP(c), 0);
        const issued = mc.filter(isClientIssued).length;
        const pending = mc.filter(isClientWriting).length;
        const written = mc.filter((c) => isClientIssued(c) || isClientWriting(c)).length;
        const closeRate = mc.length > 0 ? Math.round((written / mc.length) * 100) : 0;
        const upline = m.uplineId ? memberMap.get(m.uplineId) : undefined;
        const spreadFromActive =
          m.id === activeUser.id ? 0 : Math.max(0, activeUser.compLevel - m.compLevel);
        const overrideForActive = ap * (spreadFromActive / 100);
        return {
          member: m,
          upline,
          leads: mc.length,
          written,
          issued,
          pending,
          ap,
          closeRate,
          overrideForActive,
        };
      })
      .sort((a, b) => b.ap - a.ap);
  }, [team, clients, metrics.scopeIds, activeUser]);

  const copyInvite = async (member: TeamMember) => {
    const text = `Join my iAgent team (${member.name}) — Role: ${member.role.toUpperCase()}, Comp Level: ${member.compLevel}%, Invite Code: ${member.inviteCode}`;
    try {
      await navigator.clipboard.writeText(text);
      onToast('Invite Copied', member.inviteCode, 'success');
    } catch {
      onToast('Invite Code', member.inviteCode, 'info');
    }
  };

  // SVG Donut geometry
  const donutRadius = 56;
  const donutCirc = 2 * Math.PI * donutRadius;

  return (
    <div className="flex flex-col gap-5 animate-in">
      {/* Header & Active Account Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-[var(--accent)]" />
            Business &amp; Team Analytics
          </h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
            Track personal sales, downline team roll-ups, carrier mix, and estimated overrides in real time.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<'team' | 'personal'>
            size="sm"
            value={scope}
            onChange={setScope}
            options={[
              { value: 'team', label: `Team Roll-Up (${metrics.scopeIds.size})` },
              { value: 'personal', label: 'My Personal Book' },
            ]}
          />
          {canEditAgency ? (
            <button
              type="button"
              onClick={() => setShowAgencySettings(true)}
              className="glass-btn rounded-full px-4 py-2 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer border border-[var(--status-ok-border)] text-[var(--status-ok)]"
            >
              <SlidersHorizontal className="w-4 h-4" /> Customize Agency
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setShowOverridesModal(true)}
            className="glass-btn rounded-full px-4 py-2 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <GitBranch className="w-4 h-4 text-emerald-500" /> Overrides &amp; Analytics
          </button>
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="primary-glass-btn rounded-full px-4 py-2 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" /> Add Team Member
          </button>
        </div>
      </div>

      {/* Active Account Banner */}
      <GlassCard variant="subtle" className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
            <UserCheck className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[12.5px] font-bold flex flex-wrap items-center gap-1.5 truncate">
              Viewing as: {activeUser.name}{' '}
              {activeUser.isLeader || activeUser.role === 'owner' || activeUser.role === 'leader' ? (
                <span className="text-[12px] font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30">
                  ★ Leader
                </span>
              ) : null}
              <span className="font-semibold text-[var(--text-secondary)]">
                ({activeUser.role.toUpperCase()} · {activeUser.compLevel}% comp)
              </span>
            </p>
            <p className="text-[12px] text-[var(--text-muted)]">
              Every new client &amp; policy created under this account automatically tags {activeUser.name.split(' ')[0]} and rolls up to their upline.
            </p>
          </div>
        </div>
        <select
          className="glass-input sm:!w-[220px] !py-1.5 !text-[12.5px] font-semibold"
          value={activeUser.id}
          onChange={(e) => onSwitchUser(e.target.value)}
          aria-label="Switch active agent account"
        >
          {team.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} ({m.role} · {m.compLevel}%)
            </option>
          ))}
        </select>
      </GlassCard>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <GlassCard variant="strong" className="p-4">
          <p className="text-[12px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5 text-[var(--accent)]" /> Total Tracked AP
          </p>
          <p className="text-xl font-bold mt-1.5">{formatCurrency(metrics.totalAP)}</p>
          <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
            {metrics.writtenCount} written policies
          </p>
        </GlassCard>
        <GlassCard className="p-4">
          <p className="text-[12px] font-semibold text-[var(--text-muted)]">Personal AP</p>
          <p className="text-xl font-bold mt-1.5">{formatCurrency(metrics.personalAP)}</p>
          <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
            {metrics.personalClients.length} clients
          </p>
        </GlassCard>
        <GlassCard className="p-4">
          <p className="text-[12px] font-semibold text-[var(--text-muted)]">Downline AP</p>
          <p className="text-xl font-bold mt-1.5">{formatCurrency(metrics.downlineAP)}</p>
          <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
            {Math.max(0, metrics.scopeIds.size - 1)} team agent(s)
          </p>
        </GlassCard>
        <GlassCard className="p-4">
          <p className="text-[12px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
            <DollarSign className="w-3.5 h-3.5 text-emerald-500" /> Est. Comm + Ovr
          </p>
          <p className="text-xl font-bold mt-1.5 text-emerald-600 dark:text-emerald-400">
            {formatCurrency(metrics.totalEstEarnings)}
          </p>
          <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
            Ovr: {formatCurrency(metrics.overrideEst)}
          </p>
        </GlassCard>
        <GlassCard className="p-4">
          <p className="text-[12px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent)]" /> Issued AP
          </p>
          <p className="text-xl font-bold mt-1.5">{formatCurrency(metrics.issuedAP)}</p>
          <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
            {metrics.issuedCount} issued · {metrics.pendingCount} pending
          </p>
        </GlassCard>
        <GlassCard className="p-4">
          <p className="text-[12px] font-semibold text-[var(--text-muted)]">Write Rate &amp; Avg</p>
          <p className="text-xl font-bold mt-1.5">{metrics.closeRate}%</p>
          <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
            Avg: {formatCurrency(metrics.avgCaseSize)}
          </p>
        </GlassCard>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Monthly AP Bar Chart */}
        <GlassCard className="p-5 lg:col-span-7 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-bold">Monthly AP Production (6 Months)</h2>
              <p className="text-[12px] text-[var(--text-muted)]">
                Personal production stacked with downline team sales.
              </p>
            </div>
            <div className="flex items-center gap-3 text-[12px] font-semibold text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[var(--accent)]" /> Personal
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Downline Team
              </span>
            </div>
          </div>

          <div className="flex items-end justify-between gap-3 h-[210px] pt-6 px-2">
            {monthlyBars.map((b) => {
              const pH = (b.personal / maxMonthVal) * 150;
              const tH = (b.team / maxMonthVal) * 150;
              const sum = b.personal + b.team;
              return (
                <div key={b.key} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                  <span className="text-[12px] font-semibold text-[var(--text-muted)]">
                    {sum > 0 ? formatCurrency(sum).replace('$', '$') : '$0'}
                  </span>
                  <div className="w-full max-w-[52px] flex flex-col justify-end rounded-t-xl overflow-hidden bg-black/5 dark:bg-white/5 min-h-[6px]">
                    {b.team > 0 ? (
                      <div
                        className="w-full bg-emerald-500 transition-all duration-300"
                        style={{ height: `${Math.max(4, tH)}px` }}
                        title={`Team: ${formatCurrency(b.team)}`}
                      />
                    ) : null}
                    {b.personal > 0 ? (
                      <div
                        className="w-full bg-[var(--accent)] transition-all duration-300"
                        style={{ height: `${Math.max(4, pH)}px` }}
                        title={`Personal: ${formatCurrency(b.personal)}`}
                      />
                    ) : null}
                  </div>
                  <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
                    {b.label}
                  </span>
                </div>
              );
            })}
          </div>
        </GlassCard>

        {/* Carrier Mix Donut */}
        <GlassCard className="p-5 lg:col-span-5 flex flex-col gap-4">
          <div>
            <h2 className="text-[15px] font-bold">Carrier AP Mix</h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              Based on {scope === 'team' ? 'team roll-up' : 'personal'} quoted/submitted policies.
            </p>
          </div>
          {carrierMix.total === 0 ? (
            <div className="flex-1 flex items-center justify-center text-[13px] text-[var(--text-muted)] py-8">
              Enter quoted monthly premiums in CRM to see carrier mix.
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-5">
              <svg viewBox="0 0 150 150" className="w-[148px] h-[148px] shrink-0 -rotate-90">
                <circle
                  cx={75}
                  cy={75}
                  r={donutRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity={0.08}
                  strokeWidth={20}
                />
                {carrierMix.rows.reduce<{ offset: number; els: React.ReactNode[] }>(
                  (acc, row) => {
                    const frac = row.ap / carrierMix.total;
                    const dash = frac * donutCirc;
                    acc.els.push(
                      <circle
                        key={row.cid}
                        cx={75}
                        cy={75}
                        r={donutRadius}
                        fill="none"
                        stroke={row.carrier.accent}
                        strokeWidth={20}
                        strokeDasharray={`${dash} ${donutCirc - dash}`}
                        strokeDashoffset={-acc.offset}
                      />
                    );
                    acc.offset += dash;
                    return acc;
                  },
                  { offset: 0, els: [] }
                ).els}
              </svg>
              <div className="flex flex-col gap-2 w-full min-w-0">
                {carrierMix.rows.map((r) => (
                  <div key={r.cid} className="flex items-center justify-between gap-2 text-[12.5px]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ background: r.carrier.accent }}
                      />
                      <span className="font-semibold truncate">{r.carrier.shortName}</span>
                    </div>
                    <span className="font-bold shrink-0">
                      {formatCurrency(r.ap)}{' '}
                      <span className="text-[12px] font-medium text-[var(--text-muted)]">
                        ({Math.round((r.ap / carrierMix.total) * 100)}%)
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </GlassCard>
      </div>

      {/* Pipeline Funnel */}
      <GlassCard className="p-5">
        <h2 className="text-[15px] font-bold mb-3 flex items-center gap-2">
          <Layers className="w-4 h-4 text-[var(--accent)]" />
          Pipeline Conversion Funnel
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {funnel.map((st) => (
            <div key={st.id} className="glass-subtle rounded-2xl p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-bold truncate">{st.label}</span>
                <span className="text-[12px] font-bold" style={{ color: st.color }}>
                  {st.count}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${Math.max(st.count > 0 ? 10 : 0, st.pct)}%`, background: st.color }}
                />
              </div>
              <span className="text-[12px] text-[var(--text-muted)]">{st.pct}% of book</span>
            </div>
          ))}
        </div>
      </GlassCard>

      {/* Team Leaderboard & Auto-Tracked Sales */}
      <GlassCard className="p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold flex items-center gap-2">
              <Award className="w-5 h-5 text-amber-500" />
              Team Leaderboard &amp; Downline Roll-Up
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Sales entered under any team member’s account auto-sync into their upline’s roll-up.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" /> Add Agent
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--divider)] text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <th className="py-2.5 px-3">Rank &amp; Agent</th>
                <th className="py-2.5 px-3">Role / Upline</th>
                <th className="py-2.5 px-3">Tracked AP</th>
                <th className="py-2.5 px-3">Issued / Pending</th>
                <th className="py-2.5 px-3">Write Rate</th>
                <th className="py-2.5 px-3">Your Est. Ovr</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {leaderboard.map((row, idx) => {
                const isActive = row.member.id === activeUser.id;
                return (
                  <tr
                    key={row.member.id}
                    className={`border-b border-[var(--divider)] last:border-0 transition-colors ${
                      isActive ? 'bg-[var(--accent-soft)]/50' : 'hover:bg-white/25 dark:hover:bg-white/5'
                    }`}
                  >
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2.5">
                        <span className="w-6 h-6 rounded-full bg-black/10 dark:bg-white/10 text-[12px] font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-bold flex items-center gap-1.5">
                            {row.member.name}
                            {isActive ? (
                              <span className="text-[12px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)]">
                                You
                              </span>
                            ) : null}
                          </p>
                          <p className="text-[12px] text-[var(--text-muted)]">
                            NPN {row.member.npn || '—'} · {row.leads} clients
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-[12px]">
                      <span className="capitalize font-semibold">{row.member.role}</span>
                      {row.upline ? (
                        <p className="text-[12px] text-[var(--text-muted)]">
                          ↑ {row.upline.name.split(' ')[0]}
                        </p>
                      ) : (
                        <p className="text-[12px] text-[var(--text-muted)]">Top upline</p>
                      )}
                    </td>
                    <td className="py-3 px-3 text-[13.5px] font-bold">
                      {formatCurrency(row.ap)}
                    </td>
                    <td className="py-3 px-3 text-[12.5px]">
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        {row.issued} issued
                      </span>{' '}
                      <span className="text-[var(--text-muted)]">· {row.pending} pend</span>
                    </td>
                    <td className="py-3 px-3 text-[12.5px] font-semibold">{row.closeRate}%</td>
                    <td className="py-3 px-3 text-[12.5px] font-bold text-[var(--accent)]">
                      {row.member.id === activeUser.id ? '—' : formatCurrency(row.overrideForActive)}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {!isActive ? (
                          <button
                            type="button"
                            onClick={() => {
                              onSwitchUser(row.member.id);
                              onToast(
                                `Switched to ${row.member.name}`,
                                'New sales now auto-track under this account.',
                                'info'
                              );
                            }}
                            className="glass-btn rounded-full px-2.5 py-1 text-[12px] font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Switch To
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => copyInvite(row.member)}
                          className="glass-btn rounded-full p-1.5 cursor-pointer"
                          title={`Copy invite code ${row.member.inviteCode}`}
                        >
                          <ClipboardCopy className="w-3.5 h-3.5" />
                        </button>
                        {row.member.role !== 'owner' ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Remove ${row.member.name}? Their clients will stay assigned to you.`
                                )
                              ) {
                                onDeleteMember(row.member.id);
                              }
                            }}
                            className="p-1.5 text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                            title={`Remove ${row.member.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </GlassCard>

      {/* Recent Team Policy Activity */}
      <GlassCard className="p-5 flex flex-col gap-3">
        <h2 className="text-[15px] font-bold flex items-center gap-2">
          <Users className="w-4 h-4 text-[var(--accent)]" />
          Team Policies &amp; Written Sales ({viewClients.filter((c) => c.policy?.monthlyPremium).length})
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {viewClients
            .filter((c) => c.policy?.monthlyPremium)
            .map((c) => {
              const owner = team.find((m) => m.id === (c.ownerId || 'user-owner'));
              const carrier = c.policy?.carrierId ? CARRIERS[c.policy.carrierId] : undefined;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onOpenClient(c.id)}
                  className="glass-subtle rounded-2xl p-3.5 text-left flex items-center justify-between gap-3 hover:scale-[1.005] transition-transform cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-bold truncate">{c.name}</p>
                    <p className="text-[12px] text-[var(--text-secondary)] truncate">
                      {carrier?.shortName} · {c.policy?.productName || c.recommendedProduct} ·{' '}
                      <span className="font-semibold text-[var(--accent)]">
                        {owner?.name || 'Owner'}
                      </span>
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[13.5px] font-bold">
                      {formatCurrency((c.policy?.monthlyPremium || 0) * 12)} AP
                    </p>
                    <p className="text-[12px] uppercase font-semibold text-[var(--text-muted)]">
                      {c.policy?.status || c.stage}
                    </p>
                  </div>
                </button>
              );
            })}
        </div>
      </GlassCard>

      {/* Leader's Recruited Applicants & Lifecycle Tracker */}
      {isCloud ? (
        <GlassCard className="p-5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15.5px] font-bold flex items-center gap-2">
                <FileText className="w-4 h-4 text-[var(--accent)]" />
                My Recruited Applicants ({recruitedApps.length})
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Everyone who selected you (or your downline leaders) under <strong>Referred By</strong> on the New Agent Application.
              </p>
            </div>
            <button
              type="button"
              onClick={() => copyInvite(activeUser)}
              className="glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ClipboardCopy className="w-3.5 h-3.5" /> Copy Invite Code
            </button>
          </div>
          {recruitedApps.length === 0 ? (
            <div className="glass-subtle rounded-2xl p-5 text-center text-[13px] text-[var(--text-muted)]">
              No applicants have selected you yet. Share the landing page “Apply to Join” link—they’ll pick your name under Referred By.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {recruitedApps.map((app) => (
                <div key={app.id} className="glass-subtle rounded-2xl p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-bold truncate">{app.fullName}</p>
                    <p className="text-[12px] text-[var(--text-muted)] truncate">
                      {app.state} · {app.licensedStatus} · {app.email}
                    </p>
                    <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                      Applied {app.createdAt ? new Date(app.createdAt).toLocaleDateString() : '—'}
                      {app.referredBy ? ` · Ref: ${app.referredBy}` : ''}
                    </p>
                  </div>
                  <span
                    className={`text-[12px] font-bold uppercase px-2.5 py-1 rounded-full shrink-0 ${
                      app.status === 'converted' || app.status === 'approved'
                        ? 'pill-ok'
                        : app.status === 'rejected'
                        ? 'pill-decline'
                        : 'pill-depends'
                    }`}
                  >
                    {app.status === 'converted' ? 'Account Created' : app.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      ) : null}

      {/* Cloud Invite Code vs Local Mode Note */}
      {isCloud ? (
        <GlassCard variant="strong" className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-[12.5px]">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                Cloud Sync Active · Your Invite Code:{' '}
                <span className="text-[var(--accent)] tracking-wider">{activeUser.inviteCode}</span>
              </p>
              <p className="text-[var(--text-secondary)] text-[12px] mt-0.5">
                Share this code with new agents when they sign up on iAgent—their sales automatically roll up into your dashboard.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => copyInvite(activeUser)}
            className="primary-glass-btn rounded-full px-4 py-2 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <ClipboardCopy className="w-3.5 h-3.5" /> Copy Invite Code
          </button>
        </GlassCard>
      ) : (
        <GlassCard variant="subtle" className="p-4 flex items-start gap-2.5 text-[12px] text-[var(--text-secondary)]">
          <Info className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Interactive Demo Mode:</strong> Team accounts, sales roll-ups, and commission
            estimates are currently running locally in this browser. Sign up on the landing page to
            sync real accounts and invite your agents across devices!
          </p>
        </GlassCard>
      )}

      {/* Agency Branding & Downline Lock */}
      <GlassCard className="p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-[15.5px] font-bold flex items-center gap-2">
              {brandingLockedByUpline ? (
                <Lock className="w-4 h-4 text-[var(--accent)]" />
              ) : (
                <Layers className="w-4 h-4 text-[var(--accent)]" />
              )}
              Agency Branding
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
              {brandingLockedByUpline
                ? `Managed and locked by ${activeUser.brandingLockedByName || 'your upline agency'}. Updates from your top agency apply automatically.`
                : 'Manage the agency name and logo shown in the navigation bar and shared links.'}
            </p>
          </div>
          {brandingLockedByUpline ? (
            <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-semibold bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--divider)]">
              <Lock className="w-3 h-3" /> Locked by upline
            </span>
          ) : null}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="w-14 h-14 rounded-2xl overflow-hidden shrink-0 flex items-center justify-center bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--divider)]">
            {activeUser.agencyLogo ? (
              <img src={activeUser.agencyLogo} alt="Agency logo" className="w-full h-full object-cover" />
            ) : (
              <span className="text-xl font-bold">
                {(activeUser.agencyName || 'A').trim().slice(0, 1).toUpperCase()}
              </span>
            )}
          </div>
          <div className="flex-1 min-w-0 space-y-2">
            <label className="block text-[11.5px] font-bold uppercase text-[var(--text-muted)]">
              Agency Name
            </label>
            {brandingLockedByUpline ? (
              <p className="text-[15px] font-semibold text-[var(--text-primary)] truncate">
                {activeUser.agencyName || 'Independent Agency'}
              </p>
            ) : (
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  className="glass-input flex-1"
                  value={effectiveBrandNameDraft}
                  placeholder="Your agency name"
                  maxLength={80}
                  onChange={(e) => setBrandNameDraft(e.target.value)}
                />
                <button
                  type="button"
                  disabled={savingBranding || !onSaveAgencyBranding}
                  className="primary-glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold cursor-pointer shrink-0 disabled:opacity-50"
                  onClick={async () => {
                    if (!onSaveAgencyBranding) return;
                    setSavingBranding(true);
                    try {
                      await onSaveAgencyBranding({ agencyName: effectiveBrandNameDraft.trim() || 'Independent Agency' });
                      setBrandNameDraft(null);
                    } finally {
                      setSavingBranding(false);
                    }
                  }}
                >
                  Save Name
                </button>
              </div>
            )}
          </div>
        </div>

        {!brandingLockedByUpline ? (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--divider)]">
            <div className="flex items-center gap-2">
              <input
                ref={brandLogoRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file || !onSaveAgencyBranding) return;
                  setSavingBranding(true);
                  try {
                    const dataUrl = await resizeBrandingLogo(file, 360);
                    await onSaveAgencyBranding({ agencyLogo: dataUrl });
                  } catch {
                    onToast('Upload failed', 'Could not save that logo image.', 'danger');
                  } finally {
                    setSavingBranding(false);
                    e.target.value = '';
                  }
                }}
              />
              <button
                type="button"
                disabled={savingBranding || !onSaveAgencyBranding}
                className="glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
                onClick={() => brandLogoRef.current?.click()}
              >
                Upload Logo
              </button>
              {activeUser.agencyLogo ? (
                <button
                  type="button"
                  disabled={savingBranding || !onSaveAgencyBranding}
                  className="glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
                  onClick={async () => {
                    if (!onSaveAgencyBranding) return;
                    setSavingBranding(true);
                    try {
                      await onSaveAgencyBranding({ agencyLogo: '' });
                    } finally {
                      setSavingBranding(false);
                    }
                  }}
                >
                  Remove Logo
                </button>
              ) : null}
            </div>

            {canEditAgency ? (
              <label className="inline-flex items-center gap-2.5 text-[12.5px] font-medium text-[var(--text-primary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(activeUser.brandingLocked)}
                  disabled={savingBranding || !onSaveAgencyBranding}
                  onChange={async (e) => {
                    if (!onSaveAgencyBranding) return;
                    setSavingBranding(true);
                    try {
                      await onSaveAgencyBranding({ brandingLocked: e.target.checked });
                    } finally {
                      setSavingBranding(false);
                    }
                  }}
                  className="w-4 h-4 accent-[var(--accent)] rounded"
                />
                <span>Lock agency branding for downline</span>
              </label>
            ) : null}
          </div>
        ) : null}
      </GlassCard>

      {/* Team Goals Progress Strip */}
      <GlassCard variant="subtle" className="p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[13px] font-bold">
            <Target className="w-4 h-4 text-[var(--status-ok)]" />
            <span>{activeUser.agencyName || 'Agency'} Goals</span>
            {agencyCustomized ? (
              <span className="text-[12px] font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--status-ok-bg)] text-[var(--status-ok)] border border-[var(--status-ok-border)]">
                Custom
              </span>
            ) : null}
          </div>
          <span className="text-[12px] text-[var(--text-muted)]">
            Comp range: {agencyConfig.startingCompLevel}%–{agencyConfig.maxCompLevel}% · {agencyConfig.advancePercent}% ({agencyConfig.advanceMonths}-mo) advance
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            {
              label: 'Monthly Team AP Goal',
              current: metrics.issuedAP,
              target: agencyConfig.monthlyTeamApGoal || 50000,
            },
            {
              label: 'Annual Team AP Goal',
              current: metrics.totalAP,
              target: agencyConfig.annualTeamApGoal || 600000,
            },
            {
              label: 'Per-Agent Monthly Goal',
              current: Math.round(metrics.issuedAP / Math.max(1, metrics.scopeIds.size)),
              target: agencyConfig.monthlyAgentApGoal || 10000,
            },
          ].map((g) => {
            const pct = g.target > 0 ? Math.min(100, Math.round((g.current / g.target) * 100)) : 0;
            return (
              <div key={g.label} className="rounded-2xl bg-[var(--bg-fill)] border border-[var(--divider)] p-3">
                <div className="flex items-center justify-between text-[12px] text-[var(--text-muted)]">
                  <span>{g.label}</span>
                  <span className="font-bold text-[var(--status-ok)] tabular-nums">{pct}%</span>
                </div>
                <p className="text-[15px] font-bold tabular-nums mt-1">
                  {formatCurrency(g.current)}{' '}
                  <span className="text-[12px] font-medium text-[var(--text-muted)]">
                    / {formatCurrency(g.target)}
                  </span>
                </p>
                <div className="h-1.5 rounded-full bg-[var(--bg-fill-hover)] overflow-hidden mt-2">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
        {agencyConfig.customNote ? (
          <p className="text-[12px] text-[var(--status-ok)] bg-[var(--status-ok-bg)] border border-[var(--status-ok-border)] rounded-xl px-3 py-2">
            {agencyConfig.customNote}
          </p>
        ) : null}
      </GlassCard>

      {showAgencySettings ? (
        <AgencySettingsModal
          agencyName={activeUser.agencyName || 'Your Agency'}
          initialConfig={agencyConfig}
          onClose={() => setShowAgencySettings(false)}
          onSaved={(next, isCustom) => {
            setAgencyConfig(next);
            setAgencyCustomized(isCustom);
            onToast('Agency settings updated', 'New commissions and goals apply to your team.', 'success');
          }}
        />
      ) : null}

      {showOverridesModal ? (
        <OverridesModal
          activeUser={activeUser}
          rows={leaderboard.map((row) => ({
            member: row.member,
            ap: row.ap,
            issued: row.issued,
            spreadFromActive:
              row.member.id === activeUser.id
                ? 0
                : Math.max(0, activeUser.compLevel - row.member.compLevel),
            overrideForActive: row.overrideForActive,
          }))}
          totalTeamAP={leaderboard.reduce((s, r) => s + r.ap, 0)}
          overrideEst={metrics.overrideEst}
          onClose={() => setShowOverridesModal(false)}
        />
      ) : null}

      {showAddModal ? (
        <AddMemberModal
          team={team}
          defaultUplineId={activeUser.id}
          onClose={() => setShowAddModal(false)}
          onAdd={(m) => {
            onAddMember(m);
            setShowAddModal(false);
            onToast('Team Member Added', `${m.name} (${m.compLevel}% comp) · Invite ${m.inviteCode}`, 'success');
          }}
        />
      ) : null}
    </div>
  );
}

function AddMemberModal({
  team,
  defaultUplineId,
  onClose,
  onAdd,
}: {
  team: TeamMember[];
  defaultUplineId: string;
  onClose: () => void;
  onAdd: (member: TeamMember) => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [npn, setNpn] = useState('');
  const [role, setRole] = useState<TeamRole>('agent');
  const [compLevel, setCompLevel] = useState(80);
  const [uplineId, setUplineId] = useState(defaultUplineId);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const initials = name
      .trim()
      .split(/\s+/)
      .map((s) => s[0]?.toUpperCase() || '')
      .join('')
      .slice(0, 2);
    const code = `IAG-${initials || 'AG'}-${Math.floor(100 + Math.random() * 899)}`;
    onAdd({
      id: uid('team'),
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      npn: npn.trim(),
      role,
      compLevel: Number(compLevel) || 85,
      uplineId: uplineId || defaultUplineId,
      inviteCode: code,
      active: true,
      joinedAt: new Date().toISOString().slice(0, 10),
    });
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/35 dark:bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <form
        onSubmit={submit}
        className="relative z-10 w-full max-w-[460px] glass-elevated rounded-[28px] p-6 flex flex-col gap-4 animate-in"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[var(--accent)]" /> Add Team Member
          </h3>
          <button type="button" onClick={onClose} className="glass-btn rounded-full p-1.5 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">
              Agent Name *
            </label>
            <input
              required
              autoFocus
              className="glass-input"
              placeholder="e.g., Malik Henderson"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">
              Email
            </label>
            <input
              className="glass-input"
              placeholder="agent@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">
              Phone
            </label>
            <input
              className="glass-input"
              placeholder="(555) 555-0199"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">
              NPN
            </label>
            <input
              className="glass-input"
              placeholder="21994812"
              value={npn}
              onChange={(e) => setNpn(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">
              Comp Level (%)
            </label>
            <input
              type="number"
              min={50}
              max={145}
              className="glass-input"
              value={compLevel}
              onChange={(e) => setCompLevel(Number(e.target.value))}
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">
              Role
            </label>
            <select
              className="glass-input"
              value={role}
              onChange={(e) => setRole(e.target.value as TeamRole)}
            >
              <option value="agent">Agent / Producer</option>
              <option value="leader">Agency Leader</option>
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">
              Reports To (Upline)
            </label>
            <select
              className="glass-input"
              value={uplineId}
              onChange={(e) => setUplineId(e.target.value)}
            >
              {team.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.compLevel}%)
                </option>
              ))}
            </select>
          </div>
        </div>

        <p className="text-[12px] text-[var(--text-muted)]">
          An invite code is auto-generated. Sales entered under this user’s account roll up to the selected upline automatically.
        </p>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="glass-btn rounded-full px-4 py-2 text-[13px] font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="primary-glass-btn rounded-full px-5 py-2 text-[13px] font-semibold cursor-pointer"
          >
            Add Member
          </button>
        </div>
      </form>
    </div>
  );
}
