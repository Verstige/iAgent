import { APP_URL } from '../utils/appUrl';
import { useScrollResetOnChange } from '../hooks/useScrollReset';
import {
  AdminTierOverride,
  TierOverrideInlineCell,
  type AdminBillingCustomerSummary,
} from './AdminTierOverride';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardCopy,
  FileText,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import {
  CARRIER_APPROVAL_TIMELINES,
  ONBOARDING_PHASES,
  ONBOARDING_STEPS,
  TOTAL_REQUIRED_ONBOARDING_STEPS,
} from '../data/onboardingSteps';
import { api, type AdminUserRow } from '../services/api';
import type { AgentApplication, ApplicationStatus, LifecycleStage, TeamRole } from '../types';
import { formatCurrency } from '../utils/storage';
import { AdminAffiliatesPanel } from './AdminAffiliatesPanel';
import { AdminSecurityFlagsPanel } from './AdminSecurityFlagsPanel';
import { GlassCard, SegmentedControl } from './GlassUI';

const LIFECYCLE_STAGES: Array<{ id: LifecycleStage; label: string; color: string }> = [
  { id: 'applied', label: 'Applied', color: '#64748b' },
  { id: 'approved', label: 'Approved', color: '#0ea5e9' },
  { id: 'onboarding', label: 'Onboarding', color: '#f59e0b' },
  { id: 'contracting', label: 'Contracting', color: '#8b5cf6' },
  { id: 'active', label: 'Active Producer', color: '#10b981' },
  { id: 'paused', label: 'Paused', color: '#ef4444' },
];

const APP_STATUS_OPTIONS: Array<{ id: ApplicationStatus; label: string; cls: string }> = [
  { id: 'new', label: 'New', cls: 'pill-depends' },
  { id: 'reviewing', label: 'Reviewing', cls: 'pill-neutral' },
  { id: 'interview', label: 'Interview', cls: 'pill-neutral' },
  { id: 'approved', label: 'Approved', cls: 'pill-ok' },
  { id: 'converted', label: 'Account Created', cls: 'pill-ok' },
  { id: 'rejected', label: 'Rejected', cls: 'pill-decline' },
];

export function AdminView({
  inviteCode,
  isCloud,
  onToast,
}: {
  inviteCode: string;
  isCloud: boolean;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [subTab, setSubTab] = useState<'overview' | 'applications' | 'agents' | 'agencies' | 'subscriptions' | 'affiliates' | 'security'>('overview');
  useScrollResetOnChange(subTab);
  const [openSecurityFlags, setOpenSecurityFlags] = useState(0);
  const [applications, setApplications] = useState<AgentApplication[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [agenciesList, setAgenciesList] = useState<Array<{
    agencyKey: string;
    agencyName: string;
    agents: number;
    activeAgents: number;
    leaders: number;
    isCustomized: boolean;
    discordConnected: boolean;
    discordServerName: string;
    monthlyTeamApGoal: number;
    annualTeamApGoal: number;
    startingCompLevel: number;
    maxCompLevel: number;
  }>>([]);
  const [customers, setCustomers] = useState<AdminBillingCustomerSummary[]>([]);
  const [adjustingId, setAdjustingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [appFilter, setAppFilter] = useState<string>('all');
  const [leadersOnly, setLeadersOnly] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState<AdminUserRow | null>(null);
  const [selectedApp, setSelectedApp] = useState<AgentApplication | null>(null);

  const refreshCustomers = useCallback(async () => {
    if (!isCloud) return;
    const billRes = await fetch('/api/billing/admin/customers', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (billRes?.customers) setCustomers(billRes.customers);
  }, [isCloud]);

  const customerByUserId = useMemo(() => {
    const map = new Map<string, AdminBillingCustomerSummary>();
    for (const c of customers) {
      map.set(c.userId, c);
    }
    return map;
  }, [customers]);

  const activeOverrideCount = useMemo(
    () => customers.filter((c) => Boolean(c.tierOverride)).length,
    [customers]
  );

  const load = useCallback(async () => {
    if (!isCloud) return;
    setLoading(true);
    setError('');
    try {
      const [data, agRes, billRes, secRes] = await Promise.all([
        api.getAdminOverview(),
        fetch('/api/agency-settings/admin/list', { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/api/billing/admin/customers', { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/api/admin/ai-security-flags?status=open&limit=1', { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      setApplications(data.applications);
      setUsers(data.users);
      if (agRes?.agencies) setAgenciesList(agRes.agencies);
      if (billRes?.customers) setCustomers(billRes.customers);
      if (typeof secRes?.summary?.open === 'number') setOpenSecurityFlags(secRes.summary.open);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load admin overview.');
    } finally {
      setLoading(false);
    }
  }, [isCloud]);

  useEffect(() => {
    if (!isCloud) return;
    let active = true;
    Promise.all([
      api.getAdminOverview(),
      fetch('/api/agency-settings/admin/list', { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/billing/admin/customers', { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/admin/ai-security-flags?status=open&limit=1', { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ])
      .then(([data, agRes, billRes, secRes]) => {
        if (!active) return;
        setApplications(data.applications);
        setUsers(data.users);
        if (agRes?.agencies) setAgenciesList(agRes.agencies);
        if (billRes?.customers) setCustomers(billRes.customers);
        if (typeof secRes?.summary?.open === 'number') setOpenSecurityFlags(secRes.summary.open);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Could not load admin overview.');
      });
    return () => {
      active = false;
    };
  }, [isCloud]);

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applications.filter((a) => {
      if (appFilter !== 'all' && a.status !== appFilter) return false;
      if (!q) return true;
      return (
        a.fullName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.state.toLowerCase().includes(q) ||
        a.phone.toLowerCase().includes(q)
      );
    });
  }, [applications, search, appFilter]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (leadersOnly && !u.isLeader) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.npn.toLowerCase().includes(q) ||
        (u.licenseState || '').toLowerCase().includes(q)
      );
    });
  }, [users, search, leadersOnly]);

  const leaderCount = users.filter((u) => u.isLeader).length;

  const totalAgencyAP = users.reduce((s, u) => s + (u.stats?.totalAP || 0), 0);
  const inOnboardingCount = users.filter((u) => !u.onboardingCompleted).length;
  const activeCount = users.filter((u) => u.onboardingCompleted && u.active).length;
  const newAppsCount = applications.filter((a) => a.status === 'new').length;

  const updateApp = async (appId: string, patch: { status?: ApplicationStatus; adminNotes?: string }) => {
    try {
      const { application } = await api.updateApplication(appId, patch);
      setApplications((prev) => prev.map((a) => (a.id === appId ? application : a)));
      if (selectedApp?.id === appId) setSelectedApp(application);
      onToast('Application Updated', undefined, 'success');
    } catch (err) {
      onToast('Update Failed', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const deleteApp = async (appId: string) => {
    if (!window.confirm('Delete this application permanently?')) return;
    try {
      await api.deleteApplication(appId);
      setApplications((prev) => prev.filter((a) => a.id !== appId));
      setSelectedApp(null);
      onToast('Application Deleted', undefined, 'info');
    } catch (err) {
      onToast('Delete Failed', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const updateAgent = async (userId: string, patch: Parameters<typeof api.updateAdminUser>[1]) => {
    try {
      const { user } = await api.updateAdminUser(userId, patch);
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, ...user, stats: u.stats } : u))
      );
      if (selectedAgent?.id === userId) {
        setSelectedAgent((prev) => (prev ? { ...prev, ...user, stats: prev.stats } : null));
      }
      onToast('Agent Updated', `${user.name} saved.`, 'success');
    } catch (err) {
      onToast('Update Failed', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const copyInviteUrl = async () => {
    const url = `${APP_URL}/?invite=${inviteCode}`;
    try {
      await navigator.clipboard.writeText(url);
      onToast('Invite Link Copied', url, 'success');
    } catch {
      onToast('Invite Code', inviteCode, 'info');
    }
  };

  if (!isCloud) {
    return (
      <GlassCard className="p-8 text-center flex flex-col items-center gap-3">
        <Shield className="w-8 h-8 text-[var(--accent)]" />
        <h2 className="text-xl font-bold">Admin Console Requires Cloud Login</h2>
        <p className="text-[13.5px] text-[var(--text-secondary)] max-w-md">
          Log in on the Railway app with your Admin account to review submitted applications, track
          every agent’s onboarding lifecycle, and unlock portals.
        </p>
      </GlassCard>
    );
  }

  return (
    <div className="flex flex-col gap-5 animate-in">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-[var(--accent)]" />
            Admin Console &amp; Agent Lifecycle
          </h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
            Review new agent applications, track onboarding checklists, and manage every user account.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={copyInviteUrl}
            className="glass-btn rounded-full px-3.5 py-2 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ClipboardCopy className="w-3.5 h-3.5" /> Copy Invite Link
          </button>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="primary-glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {error ? (
        <GlassCard className="p-4 border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger)] text-[13px] font-medium">
          {error}
        </GlassCard>
      ) : null}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <GlassCard variant="strong" className="p-4">
          <p className="text-[12px] font-semibold text-[var(--text-muted)]">Applications</p>
          <p className="text-2xl font-bold mt-1">{applications.length}</p>
          <p className="text-[12px] text-[var(--status-warn)] font-semibold mt-0.5">{newAppsCount} new</p>
        </GlassCard>
        <GlassCard className="p-4">
          <p className="text-[12px] font-semibold text-[var(--text-muted)]">Total Accounts</p>
          <p className="text-2xl font-bold mt-1">{users.length}</p>
          <p className="text-[12px] text-[var(--accent)] font-semibold mt-0.5">{leaderCount} leader(s)</p>
        </GlassCard>
        <GlassCard className="p-4">
          <p className="text-[12px] font-semibold text-[var(--text-muted)]">In Onboarding</p>
          <p className="text-2xl font-bold mt-1 text-[var(--status-warn)]">{inOnboardingCount}</p>
        </GlassCard>
        <GlassCard className="p-4">
          <p className="text-[12px] font-semibold text-[var(--text-muted)]">Active Producers</p>
          <p className="text-2xl font-bold mt-1 text-[var(--status-ok)]">{activeCount}</p>
        </GlassCard>
        <GlassCard className="p-4 col-span-2 lg:col-span-1">
          <p className="text-[12px] font-semibold text-[var(--text-muted)]">Total Agency AP</p>
          <p className="text-2xl font-bold mt-1">{formatCurrency(totalAgencyAP)}</p>
        </GlassCard>
      </div>

      <SegmentedControl<'overview' | 'applications' | 'agents' | 'agencies' | 'subscriptions' | 'affiliates' | 'security'>
        value={subTab}
        onChange={setSubTab}
        options={[
          { value: 'overview', label: 'Lifecycle Overview' },
          { value: 'applications', label: 'Applications', badge: newAppsCount },
          { value: 'agents', label: 'All Accounts', badge: users.length },
          { value: 'agencies', label: 'Agencies', badge: agenciesList.length },
          { value: 'subscriptions', label: 'Subscriptions', badge: customers.length },
          { value: 'affiliates', label: 'Affiliates' },
          { value: 'security', label: 'Security Flags', badge: openSecurityFlags },
        ]}
      />

      {subTab === 'overview' ? (
        <div className="flex flex-col gap-5">
          <GlassCard className="p-5">
            <h2 className="text-[15px] font-bold mb-3">Full Agent Lifecycle Pipeline</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {LIFECYCLE_STAGES.map((st) => {
                const count =
                  st.id === 'applied'
                    ? applications.filter((a) => ['new', 'reviewing', 'interview'].includes(a.status)).length
                    : st.id === 'approved'
                    ? applications.filter((a) => a.status === 'approved').length
                    : users.filter((u) => (u.lifecycleStage || 'onboarding') === st.id).length;
                return (
                  <div key={st.id} className="glass-subtle rounded-2xl p-3.5 flex flex-col gap-1">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: st.color }} />
                    <p className="text-2xl font-bold mt-1">{count}</p>
                    <p className="text-[12px] font-semibold text-[var(--text-secondary)]">
                      {st.label}
                    </p>
                  </div>
                );
              })}
            </div>
          </GlassCard>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <GlassCard className="p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-bold flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[var(--accent)]" /> Latest Applications
                </h2>
                <button
                  type="button"
                  onClick={() => setSubTab('applications')}
                  className="text-[12px] font-semibold text-[var(--accent)] cursor-pointer"
                >
                  View all →
                </button>
              </div>
              {applications.length === 0 ? (
                <p className="text-[13px] text-[var(--text-muted)] py-4">
                  No applications submitted yet. Share the landing page “Apply to Join” form.
                </p>
              ) : (
                applications.slice(0, 5).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      setSelectedApp(a);
                      setSubTab('applications');
                    }}
                    className="glass-subtle rounded-2xl p-3 flex items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-bold truncate">{a.fullName}</p>
                      <p className="text-[12px] text-[var(--text-muted)] truncate">
                        {a.state} · {a.licensedStatus} · {a.email}
                      </p>
                    </div>
                    <span
                      className={`text-[12px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${
                        APP_STATUS_OPTIONS.find((s) => s.id === a.status)?.cls || 'pill-neutral'
                      }`}
                    >
                      {a.status}
                    </span>
                  </button>
                ))
              )}
            </GlassCard>

            <GlassCard className="p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-bold flex items-center gap-2">
                  <Users className="w-4 h-4 text-[var(--accent)]" /> Agents In Onboarding
                </h2>
                <button
                  type="button"
                  onClick={() => setSubTab('agents')}
                  className="text-[12px] font-semibold text-[var(--accent)] cursor-pointer"
                >
                  Manage all →
                </button>
              </div>
              {users.slice(0, 6).map((u) => {
                const done = (u.onboardingProgress?.checkedIds || []).filter((id) =>
                  ONBOARDING_STEPS.some((s) => s.id === id)
                ).length;
                const pct = u.onboardingCompleted
                  ? 100
                  : Math.round((done / TOTAL_REQUIRED_ONBOARDING_STEPS) * 100);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setSelectedAgent(u)}
                    className="glass-subtle rounded-2xl p-3 flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-bold truncate">
                        {u.name}{' '}
                        {u.isAdmin ? (
                          <span className="text-[12px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] ml-1">
                            Admin
                          </span>
                        ) : null}
                      </p>
                      <div className="w-full h-1.5 rounded-full bg-black/10 dark:bg-white/10 mt-1.5 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${pct}%`,
                            background: u.onboardingCompleted ? '#10b981' : 'var(--accent)',
                          }}
                        />
                      </div>
                    </div>
                    <span className="text-[12px] font-bold shrink-0">
                      {u.onboardingCompleted ? '100%' : `${done}/${TOTAL_REQUIRED_ONBOARDING_STEPS}`}
                    </span>
                  </button>
                );
              })}
            </GlassCard>
          </div>
        </div>
      ) : null}

      {subTab === 'applications' ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                className="glass-input pl-9"
                placeholder="Search applicant name, email, phone, or state..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              className="glass-input sm:w-[190px]"
              value={appFilter}
              onChange={(e) => setAppFilter(e.target.value)}
            >
              <option value="all">All Statuses</option>
              {APP_STATUS_OPTIONS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <GlassCard className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--divider)] text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="py-3 px-4">Applicant</th>
                    <th className="py-3 px-3">State &amp; License</th>
                    <th className="py-3 px-3">Availability</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3">Submitted</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredApps.map((app) => (
                    <tr
                      key={app.id}
                      onClick={() => setSelectedApp(app)}
                      className="border-b border-[var(--divider)] last:border-0 hover:bg-white/25 dark:hover:bg-white/5 cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <p className="text-[13.5px] font-bold">{app.fullName}</p>
                        <p className="text-[12px] text-[var(--text-muted)]">
                          {app.email} · {app.phone}
                        </p>
                        {app.referredBy ? (
                          <p className="text-[12px] text-[var(--accent)] font-semibold mt-0.5">
                            Referred by: {app.referredBy}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-3 px-3 text-[12.5px]">
                        <span className="font-semibold">{app.state}</span> ·{' '}
                        <span className="capitalize text-[var(--text-secondary)]">
                          {app.licensedStatus}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-[12px] capitalize">
                        {app.availability.replace('_', ' ')}
                      </td>
                      <td className="py-3 px-3" onClick={(e) => e.stopPropagation()}>
                        <select
                          className="glass-input !w-auto !py-1 !px-2 !text-[12px] font-semibold !rounded-full"
                          value={app.status}
                          onChange={(e) =>
                            updateApp(app.id, { status: e.target.value as ApplicationStatus })
                          }
                        >
                          {APP_STATUS_OPTIONS.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-3 text-[12px] text-[var(--text-muted)]">
                        {app.createdAt ? new Date(app.createdAt).toLocaleDateString() : '—'}
                      </td>
                      <td className="py-3 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => deleteApp(app.id)}
                          className="p-1.5 text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                          title="Delete application"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredApps.length === 0 ? (
                <div className="p-8 text-center text-[13px] text-[var(--text-muted)]">
                  No applications match your filter.
                </div>
              ) : null}
            </div>
          </GlassCard>
        </div>
      ) : null}

      {subTab === 'agencies' ? (
        <GlassCard className="p-4 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-[15px] font-bold">All Agencies on Platform</h2>
              <p className="text-xs text-[var(--text-muted)]">
                Every agency under your platform with member counts, custom comp/goals, and Discord server status.
              </p>
            </div>
            <span className="text-xs font-semibold text-[var(--status-ok)]">
              {agenciesList.filter((a) => a.discordConnected).length} / {agenciesList.length} Discord Connected
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--divider)] text-[12px] uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-2 px-3">Agency</th>
                  <th className="py-2 px-3">Agents</th>
                  <th className="py-2 px-3">Leaders</th>
                  <th className="py-2 px-3">Comp Range</th>
                  <th className="py-2 px-3">Monthly Goal</th>
                  <th className="py-2 px-3">Discord</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--divider)]">
                {agenciesList.map((a) => (
                  <tr key={a.agencyKey} className="hover:bg-[var(--bg-fill)]">
                    <td className="py-2.5 px-3 font-semibold">
                      {a.agencyName}
                      {a.isCustomized ? (
                        <span className="ml-2 text-[12px] uppercase font-bold px-1.5 py-0.5 rounded-full bg-[var(--status-ok-bg)] text-[var(--status-ok)]">
                          Custom
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums">{a.agents}</td>
                    <td className="py-2.5 px-3 tabular-nums">{a.leaders}</td>
                    <td className="py-2.5 px-3 tabular-nums">
                      {a.startingCompLevel}%–{a.maxCompLevel}%
                    </td>
                    <td className="py-2.5 px-3 tabular-nums">{formatCurrency(a.monthlyTeamApGoal)}</td>
                    <td className="py-2.5 px-3">
                      {a.discordConnected ? (
                        <span className="px-2 py-0.5 rounded-full bg-[var(--status-ok-bg)] text-[var(--status-ok)] text-[12px] font-bold">
                          Connected{a.discordServerName ? ` · ${a.discordServerName}` : ''}
                        </span>
                      ) : (
                        <span className="text-[12px] text-[var(--text-muted)]">Not connected</span>
                      )}
                    </td>
                  </tr>
                ))}
                {agenciesList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[var(--text-muted)]">
                      No agencies found yet.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </GlassCard>
      ) : null}

      {subTab === 'subscriptions' ? (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <GlassCard className="p-4">
              <p className="text-[12px] font-semibold text-[var(--text-muted)]">Est. Monthly Revenue</p>
              <p className="text-2xl font-bold text-[var(--status-ok)] mt-1 tabular-nums">
                {formatCurrency(
                  customers
                    .filter((c) => c.isPaid && c.status === 'active')
                    .reduce((sum, c) => sum + (Number(c.monthlyPrice) || 0), 0)
                )}
              </p>
            </GlassCard>
            <GlassCard className="p-4">
              <p className="text-[12px] font-semibold text-[var(--text-muted)]">Paid Subscribers</p>
              <p className="text-2xl font-bold mt-1 tabular-nums">
                {customers.filter((c) => c.isPaid && c.status === 'active').length}
              </p>
            </GlassCard>
            <GlassCard className="p-4">
              <p className="text-[12px] font-semibold text-[var(--text-muted)]">Active Overrides</p>
              <p className="text-2xl font-bold text-[var(--status-warn)] mt-1 tabular-nums">
                {activeOverrideCount}
              </p>
            </GlassCard>
            <GlassCard className="p-4">
              <p className="text-[12px] font-semibold text-[var(--text-muted)]">Total Credits Remaining</p>
              <p className="text-2xl font-bold mt-1 tabular-nums">
                {customers.reduce((sum, c) => sum + (Number(c.remaining) || 0), 0).toLocaleString()}
              </p>
            </GlassCard>
          </div>

          <p className="sm:hidden text-[11.5px] text-[var(--text-muted)] px-1">
            Swipe table horizontally to view Tier Override, credits, and quick grants.
          </p>

          <GlassCard className="p-3 sm:p-4 overflow-hidden">
            <div className="overflow-x-auto overscroll-x-contain">
              <table className="w-full min-w-[960px] text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="border-b border-[var(--divider)] text-[12px] uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="py-2 px-3">Customer</th>
                    <th className="py-2 px-3">Agency</th>
                    <th className="py-2 px-3">Tier Override</th>
                    <th className="py-2 px-3">Paid Plan</th>
                    <th className="py-2 px-3">Used / Remaining</th>
                    <th className="py-2 px-3">Quick Credit Grant</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--divider)]">
                  {customers.map((c) => {
                    const matchedUser = users.find((u) => u.id === c.userId) || null;
                    return (
                    <tr
                      key={c.userId}
                      onClick={() => {
                        if (matchedUser) setSelectedAgent(matchedUser);
                      }}
                      className={`hover:bg-white/[0.03] ${matchedUser ? 'cursor-pointer' : ''}`}
                    >
                      <td className="py-2.5 px-3">
                        <p className="font-semibold whitespace-nowrap">{c.name}</p>
                        <p className="text-[12px] text-[var(--text-muted)] whitespace-nowrap">{c.email}</p>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">{c.agencyName || '—'}</td>
                      <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                        <TierOverrideInlineCell
                          userId={c.userId}
                          userName={c.name}
                          customer={c}
                          onSaved={refreshCustomers}
                          onToast={onToast}
                        />
                      </td>
                      <td className="py-2.5 px-3 font-semibold whitespace-nowrap">
                        {c.paidPlanName || c.planName}
                        {c.isPaid && c.monthlyPrice > 0 ? (
                          <span className="text-[12px] text-[var(--text-muted)] ml-1">
                            (${c.monthlyPrice}/mo)
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                        {c.creditsUsed} / <strong>{c.remaining}</strong>
                      </td>
                      <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-1.5">
                          {[250, 1000].map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              disabled={adjustingId === c.userId}
                              onClick={async () => {
                                setAdjustingId(c.userId);
                                try {
                                  const r = await fetch('/api/billing/admin/adjust', {
                                    method: 'POST',
                                    credentials: 'include',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ userId: c.userId, addCredits: amt }),
                                  });
                                  if (!r.ok) {
                                    const d = await r.json().catch(() => ({}));
                                    throw new Error(d.error || 'Failed to add credits.');
                                  }
                                  onToast('Credits added', `+${amt} credits granted to ${c.name}.`, 'success');
                                  await load();
                                } catch (err) {
                                  onToast('Credit grant failed', err instanceof Error ? err.message : 'Error', 'danger');
                                } finally {
                                  setAdjustingId(null);
                                }
                              }}
                              className="glass-btn rounded-full px-2.5 py-1 text-[12px] font-semibold cursor-pointer"
                            >
                              +{amt}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                  {customers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-[var(--text-muted)]">
                        No subscriber records yet.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>
      ) : null}

      {subTab === 'affiliates' ? (
        <AdminAffiliatesPanel onToast={onToast} />
      ) : null}

      {subTab === 'security' ? (
        <AdminSecurityFlagsPanel
          onToast={onToast}
          onSummaryChange={(s) => setOpenSecurityFlags(s.open)}
        />
      ) : null}

      {subTab === 'agents' ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                className="glass-input pl-9"
                placeholder="Search agent name, email, NPN, or state..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <button
              type="button"
              onClick={() => setLeadersOnly((v) => !v)}
              className={`rounded-full px-4 py-2 text-[12.5px] font-semibold cursor-pointer shrink-0 transition-all ${
                leadersOnly ? 'primary-glass-btn' : 'glass-btn'
              }`}
            >
              ★ Leaders Only ({leaderCount})
            </button>
          </div>

          <GlassCard variant="subtle" className="p-3.5 text-[12px] text-[var(--text-secondary)]">
            <strong>Leader Selection Room:</strong> Toggle <strong>Leader</strong> on any account to
            grant access to the <strong>Business</strong> analytics hierarchy tab, show a{' '}
            <span className="font-semibold text-[var(--accent)]">LEADER</span> badge on their profile,
            and list them in the <strong>Referred By</strong> dropdown on the public New Agent Application.
          </GlassCard>

          <p className="sm:hidden text-[11.5px] text-[var(--text-muted)] px-1">
            Swipe table horizontally to view Tier Override, Leader Access, Lifecycle, and Onboarding.
          </p>

          <GlassCard className="overflow-hidden">
            <div className="overflow-x-auto overscroll-x-contain">
              <table className="w-full min-w-[960px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--divider)] text-[11.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="py-3 pl-4 pr-2">Agent Account</th>
                    <th className="py-3 px-2">Tier Override</th>
                    <th className="py-3 px-2 whitespace-nowrap">Leader</th>
                    <th className="py-3 px-2">Lifecycle</th>
                    <th className="py-3 px-2">Onboarding</th>
                    <th className="py-3 px-2 whitespace-nowrap">Comp %</th>
                    <th className="py-3 px-2 whitespace-nowrap">Clients / AP</th>
                    <th className="py-3 pl-2 pr-4 text-right whitespace-nowrap">Manage</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((u) => {
                    const done = (u.onboardingProgress?.checkedIds || []).filter((id) =>
                      ONBOARDING_STEPS.some((s) => s.id === id)
                    ).length;
                    const pct = u.onboardingCompleted
                      ? 100
                      : Math.round((done / TOTAL_REQUIRED_ONBOARDING_STEPS) * 100);
                    return (
                      <tr
                        key={u.id}
                        onClick={() => setSelectedAgent(u)}
                        className="border-b border-[var(--divider)] last:border-0 hover:bg-white/25 dark:hover:bg-white/5 cursor-pointer"
                      >
                        <td className="py-3 pl-4 pr-2">
                          <p className="text-[13.5px] font-bold flex flex-wrap items-center gap-1.5">
                            {u.name}
                            {u.isLeader ? (
                              <span className="text-[12px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30">
                                Leader
                              </span>
                            ) : null}
                            {u.isAdmin ? (
                              <span className="text-[12px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)]">
                                Admin
                              </span>
                            ) : null}
                            {!u.active ? (
                              <span className="pill-decline text-[12px] font-bold uppercase px-1.5 py-0.5 rounded-full">
                                Paused
                              </span>
                            ) : null}
                          </p>
                          <p className="text-[12px] text-[var(--text-muted)]">
                            {u.email} · NPN {u.npn || '—'} · {u.licenseState || 'No state'}
                          </p>
                        </td>
                        <td className="py-3 px-2" onClick={(e) => e.stopPropagation()}>
                          <TierOverrideInlineCell
                            userId={u.id}
                            userName={u.name}
                            customer={customerByUserId.get(u.id) || null}
                            onSaved={refreshCustomers}
                            onToast={onToast}
                          />
                        </td>
                        <td className="py-3 px-2 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() =>
                              updateAgent(u.id, {
                                isLeader: !u.isLeader,
                                role: u.role === 'owner' ? 'owner' : !u.isLeader ? 'leader' : 'agent',
                              })
                            }
                            className={`rounded-full px-2.5 py-1 text-[11.5px] font-semibold cursor-pointer transition-all border whitespace-nowrap ${
                              u.isLeader
                                ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                                : 'glass-subtle border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {u.isLeader ? '★ Leader' : '☆ Leader'}
                          </button>
                        </td>
                        <td className="py-3 px-2 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <select
                            className="glass-input !w-auto !py-1 !px-2 !text-[12px] font-semibold !rounded-full"
                            value={u.lifecycleStage || 'onboarding'}
                            onChange={(e) =>
                              updateAgent(u.id, { lifecycleStage: e.target.value as LifecycleStage })
                            }
                          >
                            {LIFECYCLE_STAGES.map((st) => (
                              <option key={st.id} value={st.id}>
                                {st.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-2 min-w-[110px]">
                          <div className="flex items-center justify-between text-[12px] font-semibold">
                            <span>{u.onboardingCompleted ? 'Complete' : `${done}/${TOTAL_REQUIRED_ONBOARDING_STEPS}`}</span>
                            <span>{pct}%</span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-black/10 dark:bg-white/10 mt-1 overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${pct}%`,
                                background: u.onboardingCompleted ? '#10b981' : 'var(--accent)',
                              }}
                            />
                          </div>
                        </td>
                        <td className="py-3 px-2 text-[12.5px] font-bold whitespace-nowrap">{u.compLevel}%</td>
                        <td className="py-3 px-2 text-[12px] whitespace-nowrap">
                          <span className="font-bold">{formatCurrency(u.stats?.totalAP || 0)}</span>
                          <p className="text-[11.5px] text-[var(--text-muted)]">
                            {u.stats?.clientCount || 0} clients · {u.stats?.issuedCount || 0} issued
                          </p>
                        </td>
                        <td className="py-3 pl-2 pr-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          {!u.onboardingCompleted ? (
                            <button
                              type="button"
                              onClick={() =>
                                updateAgent(u.id, {
                                  onboardingCompleted: true,
                                  lifecycleStage: 'active',
                                })
                              }
                              className="glass-btn rounded-full px-2.5 py-1 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Unlock className="w-3 h-3 text-emerald-500" /> Unlock
                            </button>
                          ) : (
                            <span className="text-[12px] text-emerald-500 font-semibold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Live
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>
      ) : null}

      {/* Application Detail Drawer */}
      {selectedApp ? (
        <div className="fixed inset-0 z-[90] flex justify-end">
          <div className="absolute inset-0 bg-black/55 backdrop-blur-sm" onClick={() => setSelectedApp(null)} />
          <div className="relative z-10 w-full max-w-[500px] h-full glass-elevated border-l border-[var(--glass-border)] p-6 overflow-y-auto flex flex-col gap-4 animate-in">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold">{selectedApp.fullName}</h2>
                <p className="text-[12.5px] text-[var(--text-secondary)]">
                  {selectedApp.email} · {selectedApp.phone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedApp(null)}
                className="glass-btn rounded-full p-2 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-[12.5px]">
              {[
                ['State', selectedApp.state],
                ['License Status', selectedApp.licensedStatus],
                ['NPN', selectedApp.npn || '—'],
                ['Availability', selectedApp.availability.replace('_', ' ')],
                ['Referred By', selectedApp.referredBy || '—'],
                ['Income Goal', selectedApp.monthlyIncomeGoal || '—'],
              ].map(([k, v]) => (
                <div key={k} className="glass-subtle rounded-xl p-2.5">
                  <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">{k}</p>
                  <p className="font-semibold capitalize mt-0.5">{v}</p>
                </div>
              ))}
            </div>

            <div className="glass-subtle rounded-2xl p-3.5 text-[12.5px] space-y-2">
              <div>
                <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Prior Experience</p>
                <p className="mt-0.5">{selectedApp.experience || 'None provided'}</p>
              </div>
              <div>
                <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Why Insurance?</p>
                <p className="mt-0.5">{selectedApp.whyInsurance || 'None provided'}</p>
              </div>
            </div>

            <div>
              <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Application Status
              </label>
              <select
                className="glass-input"
                value={selectedApp.status}
                onChange={(e) =>
                  updateApp(selectedApp.id, { status: e.target.value as ApplicationStatus })
                }
              >
                {APP_STATUS_OPTIONS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Admin Notes
              </label>
              <textarea
                rows={4}
                className="glass-input resize-none"
                value={selectedApp.adminNotes}
                onChange={(e) => setSelectedApp({ ...selectedApp, adminNotes: e.target.value })}
                placeholder="Interview notes, next follow-up date..."
              />
              <button
                type="button"
                onClick={() => updateApp(selectedApp.id, { adminNotes: selectedApp.adminNotes })}
                className="primary-glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold mt-2 cursor-pointer"
              >
                Save Notes
              </button>
            </div>

            <button
              type="button"
              onClick={copyInviteUrl}
              className="glass-btn rounded-full px-4 py-2.5 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ClipboardCopy className="w-4 h-4" /> Copy Agency Invite Link for Applicant
            </button>
          </div>
        </div>
      ) : null}

      {/* Agent Lifecycle Drawer */}
      {selectedAgent ? (
        <div className="fixed inset-0 z-[90] flex justify-end">
          <div className="absolute inset-0 bg-black/55 backdrop-blur-sm" onClick={() => setSelectedAgent(null)} />
          <div className="relative z-10 w-full max-w-[540px] h-full glass-elevated border-l border-[var(--glass-border)] p-4 sm:p-6 overflow-y-auto flex flex-col gap-4 animate-in">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold">{selectedAgent.name}</h2>
                <p className="text-[12.5px] text-[var(--text-secondary)]">
                  {selectedAgent.email} · NPN {selectedAgent.npn || '—'} · Invite {selectedAgent.inviteCode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAgent(null)}
                className="glass-btn rounded-full p-2 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <AdminTierOverride
              key={selectedAgent.id}
              userId={selectedAgent.id}
              userName={selectedAgent.name}
              customer={customerByUserId.get(selectedAgent.id) || null}
              onSaved={refreshCustomers}
              onToast={onToast}
            />

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Lifecycle Stage
                </label>
                <select
                  className="glass-input !py-1.5 !text-[12px]"
                  value={selectedAgent.lifecycleStage || 'onboarding'}
                  onChange={(e) =>
                    updateAgent(selectedAgent.id, { lifecycleStage: e.target.value as LifecycleStage })
                  }
                >
                  {LIFECYCLE_STAGES.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Role
                </label>
                <select
                  className="glass-input !py-1.5 !text-[12px]"
                  value={selectedAgent.role}
                  onChange={(e) =>
                    updateAgent(selectedAgent.id, { role: e.target.value as TeamRole })
                  }
                >
                  <option value="agent">Agent</option>
                  <option value="leader">Leader</option>
                  <option value="owner">Owner</option>
                </select>
              </div>
              <div>
                <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Comp %
                </label>
                <input
                  type="number"
                  className="glass-input !py-1.5 !text-[12px]"
                  value={selectedAgent.compLevel}
                  onChange={(e) =>
                    updateAgent(selectedAgent.id, { compLevel: Number(e.target.value) || 85 })
                  }
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  updateAgent(selectedAgent.id, {
                    onboardingCompleted: !selectedAgent.onboardingCompleted,
                    lifecycleStage: !selectedAgent.onboardingCompleted ? 'active' : 'onboarding',
                  })
                }
                className="glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer"
              >
                {selectedAgent.onboardingCompleted ? 'Re-Lock Onboarding' : 'Unlock Portal Manually'}
              </button>
              <button
                type="button"
                onClick={() => updateAgent(selectedAgent.id, { active: !selectedAgent.active })}
                className="glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer"
              >
                {selectedAgent.active ? 'Deactivate Account' : 'Reactivate Account'}
              </button>
              <button
                type="button"
                onClick={() =>
                  updateAgent(selectedAgent.id, {
                    isLeader: !selectedAgent.isLeader,
                    role:
                      selectedAgent.role === 'owner'
                        ? 'owner'
                        : !selectedAgent.isLeader
                        ? 'leader'
                        : 'agent',
                  })
                }
                className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer ${
                  selectedAgent.isLeader ? 'primary-glass-btn' : 'glass-btn'
                }`}
              >
                {selectedAgent.isLeader ? '★ Leader Role Active' : '☆ Mark as Leader'}
              </button>
              <button
                type="button"
                onClick={() => updateAgent(selectedAgent.id, { isAdmin: !selectedAgent.isAdmin })}
                className="glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer"
              >
                {selectedAgent.isAdmin ? 'Remove Admin' : 'Make Admin'}
              </button>
            </div>

            {/* Writing Numbers */}
            <div className="glass-subtle rounded-2xl p-3.5">
              <p className="text-[12px] font-bold uppercase text-[var(--text-muted)] mb-2">
                Carrier Writing Numbers
              </p>
              <div className="grid grid-cols-2 gap-2 text-[12px]">
                {CARRIER_APPROVAL_TIMELINES.map((c) => (
                  <div key={c.key} className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-secondary)]">{c.name}:</span>
                    <span className="font-bold truncate">
                      {selectedAgent.writingNumbers?.[c.key] || '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Step-by-step Checklist Status */}
            <div className="flex flex-col gap-2">
              <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">
                Onboarding Checklist Audit
              </p>
              {ONBOARDING_PHASES.map((ph) => {
                const steps = ONBOARDING_STEPS.filter((s) => s.phase === ph.phase);
                return (
                  <div key={ph.phase} className="glass-subtle rounded-2xl p-3">
                    <p className="text-[12.5px] font-bold mb-1.5">
                      Phase {ph.phase}: {ph.shortTitle}
                    </p>
                    <div className="space-y-1">
                      {steps.map((s) => {
                        const done = (selectedAgent.onboardingProgress?.checkedIds || []).includes(s.id);
                        return (
                          <div key={s.id} className="flex items-center gap-2 text-[12px]">
                            <span
                              className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                                done ? 'bg-emerald-500 text-white' : 'bg-black/10 dark:bg-white/10'
                              }`}
                            >
                              {done ? <Check className="w-2.5 h-2.5" /> : null}
                            </span>
                            <span className={done ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}>
                              {s.title}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
