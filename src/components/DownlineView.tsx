import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Database,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  api,
  type DownlineOverviewPayload,
  type DownlineSnapshotPayload,
} from '../services/api';
import type { CrmClient, CrmTask, TeamMember } from '../types';
import { buildDemoDownlineOverview, buildDemoDownlineSnapshot } from '../utils/downlineDemo';
import { formatCurrency } from '../utils/storage';
import { DownlineSnapshotView } from './DownlineSnapshotView';
import { EmptyState, GlassCard, PageHeader, SectionHeader } from './GlassUI';

type FilterKey = 'all' | 'active' | 'onboarding' | 'direct' | 'has_team' | 'overdue';

const LIFECYCLE_META: Record<string, { label: string; cls: string }> = {
  active: { label: 'Active', cls: 'pill-ok' },
  contracting: { label: 'Contracting', cls: 'pill-depends' },
  onboarding: { label: 'Onboarding', cls: 'pill-depends' },
  approved: { label: 'Approved', cls: 'pill-ok' },
  applied: { label: 'Applied', cls: 'pill-neutral' },
  paused: { label: 'Paused', cls: 'pill-decline' },
};

function getInitials(name: string): string {
  return (name || 'AG')
    .trim()
    .split(/\s+/)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('')
    .slice(0, 2);
}

export function DownlineView({
  activeUser,
  team,
  clients,
  tasks,
  isCloud,
  onToast,
}: {
  activeUser: TeamMember;
  team: TeamMember[];
  clients: CrmClient[];
  tasks: CrmTask[];
  isCloud: boolean;
  onToast?: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [cloudOverview, setCloudOverview] = useState<DownlineOverviewPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cloudSnapshot, setCloudSnapshot] = useState<DownlineSnapshotPayload | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [showDataNotes, setShowDataNotes] = useState(false);

  const demoOverview = useMemo(
    () => (isCloud ? null : buildDemoDownlineOverview(activeUser, team, clients, tasks)),
    [isCloud, activeUser, team, clients, tasks]
  );

  const overview = isCloud ? cloudOverview : demoOverview;

  const demoSnapshot = useMemo(
    () =>
      !isCloud && selectedId
        ? buildDemoDownlineSnapshot(selectedId, activeUser, team, clients, tasks)
        : null,
    [isCloud, selectedId, activeUser, team, clients, tasks]
  );

  const snapshot = isCloud ? cloudSnapshot : demoSnapshot;

  const loadOverview = useCallback(async () => {
    if (!isCloud) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.getDownline();
      setCloudOverview(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not load downline overview.';
      setError(msg);
      onToast?.('Downline Error', msg, 'danger');
    } finally {
      setLoading(false);
    }
  }, [isCloud, onToast]);

  const loadSnapshot = useCallback(
    async (memberId: string) => {
      setSelectedId(memberId);
      setError(null);
      if (!isCloud) {
        const snap = buildDemoDownlineSnapshot(memberId, activeUser, team, clients, tasks);
        if (!snap) {
          setError('Not authorized to view this user.');
          setSelectedId(null);
        }
        return;
      }
      setSnapshotLoading(true);
      try {
        const data = await api.getDownlineSnapshot(memberId);
        setCloudSnapshot(data);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not load individual snapshot.';
        setError(msg);
        onToast?.('Snapshot Error', msg, 'danger');
        setSelectedId(null);
      } finally {
        setSnapshotLoading(false);
      }
    },
    [isCloud, activeUser, team, clients, tasks, onToast]
  );

  useEffect(() => {
    if (!isCloud) return;
    let active = true;
    const id = window.setTimeout(() => {
      if (active) void loadOverview();
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(id);
    };
  }, [isCloud, loadOverview]);

  const filteredMembers = useMemo(() => {
    const members = overview?.members || [];
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (filter === 'active' && !m.active) return false;
      if (filter === 'onboarding' && m.onboardingCompleted) return false;
      if (filter === 'direct' && m.depth !== 1) return false;
      if (filter === 'has_team' && m.ownDownlineCount === 0) return false;
      if (filter === 'overdue' && m.overdueTasksCount === 0) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.npn.toLowerCase().includes(q) ||
        m.licenseState.toLowerCase().includes(q) ||
        (m.uplineName || '').toLowerCase().includes(q)
      );
    });
  }, [overview, search, filter]);

  if (selectedId && snapshot) {
    return (
      <DownlineSnapshotView
        snapshot={snapshot}
        loading={snapshotLoading}
        isCloud={isCloud}
        onBack={() => {
          setSelectedId(null);
          setCloudSnapshot(null);
        }}
        onRefresh={() => void loadSnapshot(selectedId)}
        onSelectSubMember={(subId) => void loadSnapshot(subId)}
      />
    );
  }

  if (selectedId && snapshotLoading) {
    return (
      <div className="flex flex-col gap-5 animate-in">
        <GlassCard className="p-10 text-center text-[14px] text-[var(--text-muted)]">
          Loading individual performance snapshot…
        </GlassCard>
      </div>
    );
  }

  const summary = overview?.summary;

  return (
    <div className="flex flex-col gap-7 animate-in">
      <PageHeader
        eyebrow={`${overview?.agencyName || activeUser.agencyName || 'Agency'} · Leader Access`}
        title="Downline Snapshots"
        subtitle="Full performance view for every user under you inside your agency. Compensation levels are excluded."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadSnapshot(activeUser.id)}
              className="glass-btn rounded-full px-3.5 h-9 text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5" />
              My Snapshot
            </button>
            <button
              type="button"
              onClick={() => void loadOverview()}
              disabled={loading}
              className="primary-glass-btn rounded-full px-4 h-9 text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </>
        }
      />

      {error ? (
        <div className="rounded-[16px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-[13px] text-[var(--status-danger)]">
          {error}
        </div>
      ) : null}

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <GlassCard variant="strong" className="p-4 sm:p-5">
          <p className="text-[12.5px] font-medium text-[var(--text-muted)]">Downline Users</p>
          <p className="text-[30px] font-bold tracking-[-0.03em] leading-tight tabular-nums mt-1">
            {summary?.totalDownline ?? '—'}
          </p>
          <p className="text-[12px] text-[var(--text-muted)] mt-1 tabular-nums">
            {summary ? `${summary.directCount} direct · ${summary.indirectCount} indirect` : 'Loading…'}
          </p>
        </GlassCard>

        <GlassCard className="p-4 sm:p-5">
          <p className="text-[12.5px] font-medium text-[var(--text-muted)]">CRM Clients</p>
          <p className="text-[30px] font-bold tracking-[-0.03em] leading-tight tabular-nums mt-1">
            {summary?.totalClients ?? '—'}
          </p>
          <p className="text-[12px] text-[var(--text-muted)] mt-1 tabular-nums">
            {summary ? `${summary.onboardingCount} onboarding` : 'Loading…'}
          </p>
        </GlassCard>

        <GlassCard className="p-4 sm:p-5">
          <p className="text-[12.5px] font-medium text-[var(--text-muted)]">Issued &amp; Paid AP</p>
          <p className="text-[28px] sm:text-[30px] font-bold tracking-[-0.03em] leading-tight tabular-nums text-[var(--status-ok)] mt-1">
            {summary ? formatCurrency(summary.totalIssuedAP) : '—'}
          </p>
          <p className="text-[12px] text-[var(--text-muted)] mt-1 tabular-nums">
            {summary
              ? `${summary.totalIssuedPolicies} issued · ${formatCurrency(summary.totalWritingAP)} pending`
              : 'Loading…'}
          </p>
        </GlassCard>

        <GlassCard className="p-4 sm:p-5">
          <p className="text-[12.5px] font-medium text-[var(--text-muted)]">Tasks &amp; Bookings</p>
          <p className="text-[30px] font-bold tracking-[-0.03em] leading-tight tabular-nums mt-1">
            {summary ? `${summary.totalOpenTasks}` : '—'}
            <span className="text-[16px] font-medium text-[var(--text-muted)]">
              {summary ? ` / ${summary.totalUpcomingBookings}` : ''}
            </span>
          </p>
          <p
            className={`text-[12px] mt-1 tabular-nums ${
              (summary?.totalOverdueTasks || 0) > 0
                ? 'text-[var(--status-danger)] font-medium'
                : 'text-[var(--text-muted)]'
            }`}
          >
            {summary
              ? `${summary.totalOverdueTasks} overdue · ${summary.totalUpcomingBookings} bookings`
              : 'Loading…'}
          </p>
        </GlassCard>
      </div>

      {/* Search & Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            className="glass-input !pl-10"
            placeholder="Search by name, NPN, state, email, or upline…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search downline users"
          />
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'active', label: 'Active' },
              { id: 'onboarding', label: 'Onboarding' },
              { id: 'direct', label: 'Direct' },
              { id: 'has_team', label: 'Has team' },
              { id: 'overdue', label: 'Overdue tasks' },
            ] as Array<{ id: FilterKey; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`rounded-full px-3 py-1.5 text-[12.5px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                filter === f.id
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'bg-[var(--bg-fill)] text-[var(--text-secondary)] hover:bg-[var(--bg-fill-hover)]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Downline Directory */}
      <div className="flex flex-col gap-3">
        <SectionHeader
          title={`Individual Profiles (${filteredMembers.length})`}
          subtitle="Tap any user to open their full snapshot — CRM clients, analysis, weekly/monthly performance, policies, passport status, downline, tasks & appointments."
          action={
            <span className="hidden sm:inline-flex items-center gap-1 text-[12px] text-[var(--text-muted)]">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--status-ok)]" />
              Same-agency scoped
            </span>
          }
        />

        {loading && !overview ? (
          <GlassCard className="p-10 text-center text-[14px] text-[var(--text-muted)]">
            Loading your downline…
          </GlassCard>
        ) : filteredMembers.length === 0 ? (
          <EmptyState
            icon={<Users className="w-8 h-8" />}
            title={
              overview?.members.length === 0
                ? 'No downline users yet'
                : 'No users match this filter'
            }
            description={
              overview?.members.length === 0
                ? 'Share your invite code with new agents to build your downline inside this agency.'
                : 'Try clearing your search or choosing another filter.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredMembers.map((m) => {
              const lifeMeta = LIFECYCLE_META[m.lifecycleStage] || {
                label: m.lifecycleStage,
                cls: 'pill-neutral',
              };
              return (
                <GlassCard
                  key={m.id}
                  onClick={() => void loadSnapshot(m.id)}
                  className="p-5 flex flex-col gap-4 group"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-12 h-12 rounded-[14px] overflow-hidden bg-[var(--bg-fill)] border border-[var(--glass-border-outer)] flex items-center justify-center shrink-0">
                        {m.avatarData ? (
                          <img src={m.avatarData} alt={m.name} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-[16px] font-semibold text-[var(--text-primary)]">
                            {getInitials(m.name)}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="text-[15.5px] font-semibold tracking-tight truncate">
                            {m.name}
                          </h3>
                          <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-medium ${lifeMeta.cls}`}>
                            {lifeMeta.label}
                          </span>
                        </div>
                        <p className="text-[12px] text-[var(--text-muted)] mt-0.5 truncate capitalize">
                          {m.role} · {m.depth === 1 ? 'Direct' : `Level ${m.depth}`}
                          {m.uplineName && m.depth > 1 ? ` · ↑ ${m.uplineName.split(' ')[0]}` : ''}
                          {m.licenseState ? ` · ${m.licenseState}` : ''}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[var(--text-muted)] group-hover:translate-x-0.5 transition-transform shrink-0 mt-1" />
                  </div>

                  {/* 4-metric mini grid */}
                  <div className="grid grid-cols-4 gap-2 pt-3 border-t border-[var(--divider)]">
                    <div>
                      <p className="text-[11px] text-[var(--text-muted)]">Clients</p>
                      <p className="text-[17px] font-bold tabular-nums mt-0.5">{m.clientCount}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[var(--text-muted)]">Issued AP</p>
                      <p className="text-[15px] sm:text-[16px] font-bold tabular-nums text-[var(--status-ok)] mt-0.5 truncate">
                        {formatCurrency(m.issuedAP)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[var(--text-muted)]">Downline</p>
                      <p className="text-[17px] font-bold tabular-nums mt-0.5">{m.ownDownlineCount}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[var(--text-muted)]">Tasks</p>
                      <p
                        className={`text-[17px] font-bold tabular-nums mt-0.5 ${
                          m.overdueTasksCount > 0 ? 'text-[var(--status-danger)]' : ''
                        }`}
                      >
                        {m.openTasksCount}
                      </p>
                    </div>
                  </div>

                  {/* Quiet footer */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-muted)]">
                    <span className="tabular-nums">
                      Wk: <strong className="text-[var(--text-secondary)]">{formatCurrency(m.weeklyIssuedAP)}</strong> ·
                      Mo: <strong className="text-[var(--text-secondary)]">{formatCurrency(m.monthlyIssuedAP)}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Calendar className="w-3.5 h-3.5" />
                      {m.upcomingBookingsCount} booked
                      {m.googleCalendarConnected ? ' · GCal' : ''}
                    </span>
                  </div>
                </GlassCard>
              );
            })}
          </div>
        )}
      </div>

      {/* Honest Data Sources & Gaps disclosure */}
      {overview ? (
        <GlassCard variant="subtle" className="p-4 sm:p-5">
          <button
            type="button"
            onClick={() => setShowDataNotes((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[var(--text-secondary)]">
              <Database className="w-4 h-4" />
              Data sources &amp; known gaps ({overview.dataGaps.length})
            </span>
            {showDataNotes ? (
              <ChevronUp className="w-4 h-4 text-[var(--text-muted)]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[var(--text-muted)]" />
            )}
          </button>
          {showDataNotes ? (
            <div className="mt-4 pt-4 border-t border-[var(--divider)] grid grid-cols-1 md:grid-cols-2 gap-4 text-[12.5px]">
              <div className="flex flex-col gap-2">
                <p className="font-semibold text-[var(--text-primary)]">Data Sources</p>
                {Object.entries(overview.dataSources).map(([k, v]) => (
                  <div key={k}>
                    <span className="font-medium text-[var(--text-primary)] capitalize">
                      {k.replace(/([A-Z])/g, ' $1')}:
                    </span>{' '}
                    <span className="text-[var(--text-muted)]">{v}</span>
                  </div>
                ))}
              </div>
              <div className="flex flex-col gap-2.5">
                <p className="font-semibold text-[var(--text-primary)]">Honest Gaps &amp; Privacy</p>
                {overview.dataGaps.map((g) => (
                  <div key={g.key} className="rounded-[12px] bg-[var(--bg-fill)] p-3">
                    <p className="font-medium text-[var(--text-primary)]">{g.title}</p>
                    <p className="text-[var(--text-muted)] mt-0.5 leading-snug">{g.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </GlassCard>
      ) : null}
    </div>
  );
}
