import { useMemo, useState } from 'react';
import { useScrollResetOnChange } from '../hooks/useScrollReset';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Clock,
  Database,
  FileCheck2,
  Info,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react';
import { CARRIERS, PIPELINE_STAGES } from '../data/carriers';
import type { DownlineSnapshotPayload } from '../services/api';
import type { CarrierId } from '../types';
import { formatCurrency } from '../utils/storage';
import { EmptyState, GlassCard, ListGroup, SectionHeader, SegmentedControl } from './GlassUI';
import { DownlineClientsSection } from './DownlineClientsSection';

type SnapshotTab = 'overview' | 'customers' | 'performance' | 'policies' | 'team' | 'schedule' | 'analysis';

const STAGE_LABEL_MAP = new Map(PIPELINE_STAGES.map((s) => [s.id, { label: s.label, color: s.color }]));

const POLICY_STATUS_META: Record<string, { label: string; cls: string }> = {
  issued: { label: 'Issued & Paid', cls: 'pill-ok' },
  approved: { label: 'Approved', cls: 'pill-ok' },
  pending_uw: { label: 'Pending UW', cls: 'pill-depends' },
  submitted: { label: 'Submitted', cls: 'pill-neutral' },
  quoting: { label: 'Quoting', cls: 'pill-neutral' },
  declined: { label: 'Declined', cls: 'pill-decline' },
  lapsed: { label: 'Lapsed', cls: 'pill-decline' },
};

const LIFECYCLE_META: Record<string, { label: string; cls: string }> = {
  active: { label: 'Active', cls: 'pill-ok' },
  contracting: { label: 'Contracting', cls: 'pill-depends' },
  onboarding: { label: 'Onboarding', cls: 'pill-depends' },
  approved: { label: 'Approved', cls: 'pill-ok' },
  applied: { label: 'Applied', cls: 'pill-neutral' },
  paused: { label: 'Paused', cls: 'pill-decline' },
};

function getCarrierName(id: string): string {
  const entry = CARRIERS[id as CarrierId];
  return entry ? entry.shortName : id && id !== 'unknown' ? id.replace(/_/g, ' ') : 'Unspecified';
}

function getCarrierColor(id: string): string {
  const entry = CARRIERS[id as CarrierId];
  return entry ? entry.accent : 'var(--accent)';
}

function getInitials(name: string): string {
  return (name || 'AG')
    .trim()
    .split(/\s+/)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('')
    .slice(0, 2);
}

function formatDateShort(raw?: string | null): string {
  if (!raw) return '—';
  const m = String(raw).match(/^(\d{4})-(\d{2})-(\d{2})/);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function DownlineSnapshotView({
  snapshot,
  loading,
  isCloud = false,
  onBack,
  onRefresh,
  onSelectSubMember,
}: {
  snapshot: DownlineSnapshotPayload;
  loading?: boolean;
  isCloud?: boolean;
  onBack: () => void;
  onRefresh: () => void;
  onSelectSubMember?: (memberId: string) => void;
}) {
  const [section, setSection] = useState<SnapshotTab>('overview');
  useScrollResetOnChange(section);
  const [periodMode, setPeriodMode] = useState<'weekly' | 'monthly'>('weekly');
  const [showDataNotes, setShowDataNotes] = useState(false);

  const { profile, clients, analysis, performance, issuedAndPolicies, passportStatus, downline, tasks, appointments } =
    snapshot;

  const lifeMeta = LIFECYCLE_META[passportStatus.lifecycleStage] || {
    label: passportStatus.lifecycleStage,
    cls: 'pill-neutral',
  };

  const chartBuckets = periodMode === 'weekly' ? performance.weekly : performance.monthly;
  const maxChartAP = useMemo(
    () => Math.max(1000, ...chartBuckets.map((b) => b.issuedAP + b.writingAP)),
    [chartBuckets]
  );

  const activePolicyStatuses = useMemo(
    () =>
      Object.entries(clients.policyStatusCounts).map(([key, count]) => ({
        key,
        count,
        meta: POLICY_STATUS_META[key] || { label: key, cls: 'pill-neutral' },
      })),
    [clients.policyStatusCounts]
  );

  const currentPeriod = periodMode === 'weekly' ? performance.currentWeek : performance.currentMonth;
  const previousPeriod = periodMode === 'weekly' ? performance.previousWeek : performance.previousMonth;

  return (
    <div className="flex flex-col gap-6 animate-in">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="glass-btn rounded-full px-3.5 h-9 text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Downline
        </button>
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-[var(--text-muted)] hidden sm:inline">
            Updated {new Date(snapshot.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="glass-btn rounded-full px-3.5 h-9 text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Hero Profile + Passport & Dashboard Status */}
      <GlassCard variant="strong" className="p-5 sm:p-7 flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-[58px] h-[58px] sm:w-[66px] sm:h-[66px] rounded-[18px] overflow-hidden bg-[var(--bg-fill)] border border-[var(--glass-border-outer)] flex items-center justify-center shrink-0">
              {profile.avatarData ? (
                <img src={profile.avatarData} alt={profile.name} className="w-full h-full object-cover" />
              ) : (
                <span className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
                  {getInitials(profile.name)}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[21px] sm:text-[24px] font-bold tracking-tight text-[var(--text-primary)]">
                  {profile.name}
                </h1>
                <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-medium ${lifeMeta.cls}`}>
                  {lifeMeta.label}
                </span>
                <span className="rounded-full px-2.5 py-0.5 text-[12px] font-medium pill-neutral capitalize">
                  {profile.role}
                </span>
                <span className="rounded-full px-2.5 py-0.5 text-[12px] font-medium bg-[var(--bg-fill)] text-[var(--text-secondary)]">
                  {profile.depth === 0 ? 'Your profile' : profile.depth === 1 ? 'Direct' : `Level ${profile.depth}`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-[12.5px] text-[var(--text-muted)]">
                <span>{profile.agencyName}</span>
                {profile.uplineName ? <span>Reports to {profile.uplineName}</span> : null}
                {profile.email ? <span className="truncate">{profile.email}</span> : null}
                {profile.phone ? <span className="tabular-nums">{profile.phone}</span> : null}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-[12px] text-[var(--text-secondary)]">
                <span>
                  NPN:{' '}
                  <strong className="font-semibold tabular-nums">{passportStatus.npn || 'Pending'}</strong>
                </span>
                <span>
                  State: <strong className="font-semibold">{passportStatus.licenseState || '—'}</strong>
                </span>
                <span className="capitalize">
                  License: <strong className="font-semibold">{passportStatus.licensedStatus}</strong>
                </span>
                {profile.joinedAt ? <span>Joined {formatDateShort(profile.joinedAt)}</span> : null}
              </div>
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium bg-[var(--bg-fill)] text-[var(--text-secondary)] self-start shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--status-ok)]" />
            Comp level hidden
          </div>
        </div>

        {/* Passport & Dashboard Status Strip */}
        <div className="border-t border-[var(--divider)] pt-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
              Passport &amp; Dashboard Status
            </p>
            <span className="text-[12px] text-[var(--text-muted)]">
              {passportStatus.onboardingCompleted ? 'Onboarding complete' : 'Onboarding in progress'} ·{' '}
              {passportStatus.approvedCarriersCount} approved carrier{passportStatus.approvedCarriersCount === 1 ? '' : 's'} ·{' '}
              {passportStatus.writingNumbersCount} writing #
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activePolicyStatuses.map(({ key, count, meta }) => (
              <span
                key={key}
                className={`rounded-full px-2.5 py-1 text-[12px] font-medium tabular-nums ${
                  count > 0 ? meta.cls : 'bg-[var(--bg-fill)] text-[var(--text-muted)] opacity-60'
                }`}
              >
                {meta.label}: {count}
              </span>
            ))}
          </div>
          <p className="text-[12px] text-[var(--text-muted)] leading-snug">
            {passportStatus.labelNote}
          </p>
        </div>

        {/* 5-Metric Snapshot Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 border-t border-[var(--divider)] pt-5 gap-4 sm:gap-5">
          <div>
            <p className="text-[12px] font-medium text-[var(--text-muted)]">CRM Clients</p>
            <p className="text-[26px] sm:text-[30px] font-bold tracking-[-0.03em] leading-tight tabular-nums text-[var(--text-primary)] mt-1">
              {clients.totalCount}
            </p>
            <p className="text-[12px] text-[var(--text-muted)] tabular-nums mt-0.5">
              {clients.activeLeadsCount} active leads
            </p>
          </div>
          <div>
            <p className="text-[12px] font-medium text-[var(--text-muted)]">Issued &amp; Paid AP</p>
            <p className="text-[26px] sm:text-[30px] font-bold tracking-[-0.03em] leading-tight tabular-nums text-[var(--status-ok)] mt-1">
              {formatCurrency(clients.issuedAP)}
            </p>
            <p className="text-[12px] text-[var(--text-muted)] tabular-nums mt-0.5">
              {clients.issuedCount} issued · {formatCurrency(clients.issuedMonthly)}/mo
            </p>
          </div>
          <div>
            <p className="text-[12px] font-medium text-[var(--text-muted)]">Pending / Writing</p>
            <p className="text-[26px] sm:text-[30px] font-bold tracking-[-0.03em] leading-tight tabular-nums text-[var(--text-primary)] mt-1">
              {formatCurrency(clients.writingAP)}
            </p>
            <p className="text-[12px] text-[var(--text-muted)] tabular-nums mt-0.5">
              {clients.writingCount} pending app{clients.writingCount === 1 ? '' : 's'}
            </p>
          </div>
          <div>
            <p className="text-[12px] font-medium text-[var(--text-muted)]">Users Under Them</p>
            <p className="text-[26px] sm:text-[30px] font-bold tracking-[-0.03em] leading-tight tabular-nums text-[var(--text-primary)] mt-1">
              {downline.totalCount}
            </p>
            <p className="text-[12px] text-[var(--text-muted)] tabular-nums mt-0.5">
              {downline.directCount} direct · {downline.activeCount} active
            </p>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <p className="text-[12px] font-medium text-[var(--text-muted)]">Tasks &amp; Bookings</p>
            <p className="text-[26px] sm:text-[30px] font-bold tracking-[-0.03em] leading-tight tabular-nums text-[var(--text-primary)] mt-1">
              {tasks.openCount}
              <span className="text-[15px] font-medium text-[var(--text-muted)]"> / {appointments.upcomingBookingsCount}</span>
            </p>
            <p
              className={`text-[12px] tabular-nums mt-0.5 ${
                tasks.overdueCount > 0 ? 'text-[var(--status-danger)] font-medium' : 'text-[var(--text-muted)]'
              }`}
            >
              {tasks.overdueCount} overdue · {appointments.upcomingBookingsCount} booked
            </p>
          </div>
        </div>
      </GlassCard>

      {/* Section Switcher */}
      <SegmentedControl<SnapshotTab>
        size="sm"
        value={section}
        onChange={setSection}
        options={[
          { value: 'overview', label: 'Overview' },
          { value: 'customers', label: 'Customers', badge: clients.totalCount },
          { value: 'performance', label: 'Weekly & Monthly' },
          { value: 'policies', label: 'Issued & Policies', badge: issuedAndPolicies.totals.issuedCount },
          { value: 'team', label: 'Their Downline', badge: downline.totalCount },
          { value: 'schedule', label: 'Tasks & Appts', badge: tasks.openCount + appointments.upcomingBookingsCount },
          { value: 'analysis', label: 'Analysis' },
        ]}
      />

      {/* OVERVIEW TAB */}
      {section === 'overview' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Performance preview */}
          <GlassCard className="p-5 lg:col-span-7 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[15.5px] font-semibold">Performance Trend</h2>
                <p className="text-[12.5px] text-[var(--text-muted)]">
                  Issued &amp; writing AP categorized {periodMode === 'weekly' ? 'weekly' : 'monthly'}.
                </p>
              </div>
              <SegmentedControl<'weekly' | 'monthly'>
                size="sm"
                value={periodMode}
                onChange={setPeriodMode}
                options={[
                  { value: 'weekly', label: 'Weekly' },
                  { value: 'monthly', label: 'Monthly' },
                ]}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-[14px] bg-[var(--bg-fill)] p-3.5">
                <p className="text-[12px] text-[var(--text-muted)]">
                  {periodMode === 'weekly' ? 'This Week' : 'This Month'} ({currentPeriod?.label})
                </p>
                <p className="text-[20px] font-bold tabular-nums text-[var(--status-ok)] mt-1">
                  {formatCurrency(currentPeriod?.issuedAP || 0)}
                </p>
                <p className="text-[12px] text-[var(--text-muted)] tabular-nums">
                  {currentPeriod?.issuedCount || 0} issued · {currentPeriod?.newClients || 0} new clients
                </p>
              </div>
              <div className="rounded-[14px] bg-[var(--bg-fill)] p-3.5">
                <p className="text-[12px] text-[var(--text-muted)]">
                  {periodMode === 'weekly' ? 'Last Week' : 'Last Month'} ({previousPeriod?.label})
                </p>
                <p className="text-[20px] font-bold tabular-nums text-[var(--text-primary)] mt-1">
                  {formatCurrency(previousPeriod?.issuedAP || 0)}
                </p>
                <p className="text-[12px] text-[var(--text-muted)] tabular-nums">
                  {previousPeriod?.issuedCount || 0} issued · {previousPeriod?.newClients || 0} new clients
                </p>
              </div>
            </div>

            <div className="flex items-end justify-between gap-2 h-[168px] pt-4 px-1 overflow-x-auto">
              {chartBuckets.map((b) => {
                const issuedH = (b.issuedAP / maxChartAP) * 116;
                const writeH = (b.writingAP / maxChartAP) * 116;
                const total = b.issuedAP + b.writingAP;
                return (
                  <div key={b.key} className="flex-1 min-w-[44px] flex flex-col items-center gap-1.5 h-full justify-end">
                    <span className="text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
                      {total > 0 ? `$${total >= 1000 ? `${(total / 1000).toFixed(1)}k` : total}` : '$0'}
                    </span>
                    <div className="w-full max-w-[40px] flex flex-col justify-end rounded-t-[10px] overflow-hidden bg-[var(--bg-fill)] min-h-[4px]">
                      {b.writingAP > 0 ? (
                        <div
                          className="w-full bg-amber-500/70 transition-all duration-300"
                          style={{ height: `${Math.max(4, writeH)}px` }}
                          title={`Writing: ${formatCurrency(b.writingAP)}`}
                        />
                      ) : null}
                      {b.issuedAP > 0 ? (
                        <div
                          className="w-full bg-[var(--status-ok)] transition-all duration-300"
                          style={{ height: `${Math.max(4, issuedH)}px` }}
                          title={`Issued: ${formatCurrency(b.issuedAP)}`}
                        />
                      ) : null}
                    </div>
                    <span className="text-[11px] text-[var(--text-secondary)] truncate max-w-full text-center">
                      {periodMode === 'weekly' ? b.label.split('–')[0] : b.label.split(' ')[0]}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-4 text-[12px] text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[var(--status-ok)]" /> Issued &amp; Paid AP
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-500/70" /> Writing / Pending AP
              </span>
            </div>
          </GlassCard>

          {/* Analysis quick panel */}
          <GlassCard className="p-5 lg:col-span-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[15.5px] font-semibold">Quick Analysis</h2>
              <button
                type="button"
                onClick={() => setSection('analysis')}
                className="text-[12.5px] font-medium text-[var(--accent)] hover:opacity-75 cursor-pointer"
              >
                Full breakdown
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-[14px] bg-[var(--bg-fill)] p-3">
                <p className="text-[11.5px] text-[var(--text-muted)]">Write Rate</p>
                <p className="text-[20px] font-bold tabular-nums mt-0.5">{analysis.writeRatePct}%</p>
              </div>
              <div className="rounded-[14px] bg-[var(--bg-fill)] p-3">
                <p className="text-[11.5px] text-[var(--text-muted)]">Issue Rate</p>
                <p className="text-[20px] font-bold tabular-nums mt-0.5 text-[var(--status-ok)]">
                  {analysis.issueRatePct}%
                </p>
              </div>
              <div className="rounded-[14px] bg-[var(--bg-fill)] p-3">
                <p className="text-[11.5px] text-[var(--text-muted)]">Avg Case</p>
                <p className="text-[17px] font-bold tabular-nums mt-1">{formatCurrency(analysis.avgCaseSizeAP)}</p>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-[12px] font-medium text-[var(--text-muted)]">Top carriers by AP</p>
              {analysis.carrierMix.length === 0 ? (
                <p className="text-[13px] text-[var(--text-muted)] py-3">
                  No carrier policy volume recorded yet.
                </p>
              ) : (
                analysis.carrierMix.slice(0, 4).map((c) => (
                  <div key={c.carrierId} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[12.5px]">
                      <span className="font-medium truncate">{getCarrierName(c.carrierId)}</span>
                      <span className="tabular-nums text-[var(--text-secondary)]">
                        {formatCurrency(c.ap)} · {c.sharePct}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--bg-fill)] overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(4, c.sharePct)}%`,
                          background: getCarrierColor(c.carrierId),
                        }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </GlassCard>

          {/* Compact Tasks + Appointments preview */}
          <GlassCard className="p-5 lg:col-span-6 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[15.5px] font-semibold flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-[var(--text-secondary)]" />
                Current Tasks ({tasks.openCount} open)
              </h2>
              <button
                type="button"
                onClick={() => setSection('schedule')}
                className="text-[12.5px] font-medium text-[var(--accent)] hover:opacity-75 cursor-pointer"
              >
                View all
              </button>
            </div>
            {tasks.items.filter((t) => !t.completed).length === 0 ? (
              <p className="text-[13px] text-[var(--text-muted)] py-4">No open tasks right now.</p>
            ) : (
              <ListGroup>
                {tasks.items
                  .filter((t) => !t.completed)
                  .slice(0, 4)
                  .map((t) => (
                    <div key={t.id} className="list-row px-4 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-medium truncate">{t.title}</p>
                        <p className="text-[12px] text-[var(--text-muted)] truncate">
                          {t.linkedClientName ? `${t.linkedClientName} · ` : ''}
                          {t.category.replace(/_/g, ' ')}
                        </p>
                      </div>
                      <span className="text-[12px] font-medium tabular-nums text-[var(--text-secondary)] shrink-0">
                        {formatDateShort(t.dueDate)}
                      </span>
                    </div>
                  ))}
              </ListGroup>
            )}
          </GlassCard>

          <GlassCard className="p-5 lg:col-span-6 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[15.5px] font-semibold flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[var(--text-secondary)]" />
                Scheduled Appointments ({appointments.upcomingBookingsCount})
              </h2>
              <button
                type="button"
                onClick={() => setSection('schedule')}
                className="text-[12.5px] font-medium text-[var(--accent)] hover:opacity-75 cursor-pointer"
              >
                Details
              </button>
            </div>
            {appointments.bookings.length === 0 && appointments.callTasks.length === 0 ? (
              <p className="text-[13px] text-[var(--text-muted)] py-4">
                No public bookings or call tasks scheduled.
                {appointments.googleCalendarConnected
                  ? ' Google Calendar is connected (events remain private to the user).'
                  : ''}
              </p>
            ) : (
              <ListGroup>
                {appointments.bookings.slice(0, 3).map((b) => (
                  <div key={b.id} className="list-row px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-medium truncate">{b.clientName}</p>
                      <p className="text-[12px] text-[var(--text-muted)]">Public booking · {b.status}</p>
                    </div>
                    <span className="text-[12px] font-medium tabular-nums text-[var(--text-secondary)] shrink-0">
                      {formatDateShort(b.bookingDate)} {b.bookingTime}
                    </span>
                  </div>
                ))}
                {appointments.callTasks.slice(0, Math.max(0, 3 - appointments.bookings.length)).map((t) => (
                  <div key={t.id} className="list-row px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-medium truncate">{t.title}</p>
                      <p className="text-[12px] text-[var(--text-muted)]">Call task</p>
                    </div>
                    <span className="text-[12px] font-medium tabular-nums text-[var(--text-secondary)] shrink-0">
                      {formatDateShort(t.dueDate)}
                    </span>
                  </div>
                ))}
              </ListGroup>
            )}
          </GlassCard>

          {/* Searchable CRM customer list preview */}
          <div className="lg:col-span-12">
            <DownlineClientsSection
              key={`${profile.id}-preview`}
              memberId={profile.id}
              memberName={profile.name}
              totalCount={clients.totalCount}
              stageCounts={clients.stageCounts}
              policyStatusCounts={clients.policyStatusCounts}
              initialClients={clients.recentClients}
              isCloud={isCloud}
              compact
              onViewAll={() => setSection('customers')}
            />
          </div>
        </div>
      ) : null}

      {/* CUSTOMERS TAB */}
      {section === 'customers' ? (
        <DownlineClientsSection
          key={`${profile.id}-full`}
          memberId={profile.id}
          memberName={profile.name}
          totalCount={clients.totalCount}
          stageCounts={clients.stageCounts}
          policyStatusCounts={clients.policyStatusCounts}
          initialClients={clients.recentClients}
          isCloud={isCloud}
        />
      ) : null}

      {/* WEEKLY & MONTHLY PERFORMANCE TAB */}
      {section === 'performance' ? (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SectionHeader
              title="Weekly & Monthly Performance"
              subtitle="Rolling production grouped by calendar week (Mon–Sun) and calendar month."
            />
            <SegmentedControl<'weekly' | 'monthly'>
              size="sm"
              value={periodMode}
              onChange={setPeriodMode}
              options={[
                { value: 'weekly', label: 'Last 8 Weeks' },
                { value: 'monthly', label: 'Last 6 Months' },
              ]}
            />
          </div>

          {performance.missingIssuedPaidDatesCount > 0 ? (
            <div className="rounded-[16px] border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-4 py-3 flex items-start gap-2.5 text-[12.5px] text-[var(--status-warn)]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {performance.missingIssuedPaidDatesCount} issued polic
                {performance.missingIssuedPaidDatesCount === 1 ? 'y is' : 'ies are'} missing a confirmed{' '}
                <strong>issuedPaidDate</strong> and fell back to effective/submitted/updated date.
              </span>
            </div>
          ) : null}

          <GlassCard className="p-5 overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[560px]">
              <thead>
                <tr className="border-b border-[var(--divider)] text-[12px] font-semibold text-[var(--text-muted)]">
                  <th className="py-2.5 pr-3">{periodMode === 'weekly' ? 'Week' : 'Month'}</th>
                  <th className="py-2.5 px-3 text-right">New Clients</th>
                  <th className="py-2.5 px-3 text-right">Written Apps</th>
                  <th className="py-2.5 px-3 text-right">Writing AP</th>
                  <th className="py-2.5 px-3 text-right">Issued Policies</th>
                  <th className="py-2.5 pl-3 text-right">Issued &amp; Paid AP</th>
                </tr>
              </thead>
              <tbody>
                {[...chartBuckets].reverse().map((b) => (
                  <tr key={b.key} className="border-b border-[var(--divider)] last:border-0 text-[13.5px]">
                    <td className="py-3 pr-3 font-medium">{b.label}</td>
                    <td className="py-3 px-3 text-right tabular-nums">{b.newClients}</td>
                    <td className="py-3 px-3 text-right tabular-nums">{b.writtenCount}</td>
                    <td className="py-3 px-3 text-right tabular-nums text-[var(--text-secondary)]">
                      {formatCurrency(b.writingAP)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums font-medium">{b.issuedCount}</td>
                    <td className="py-3 pl-3 text-right tabular-nums font-semibold text-[var(--status-ok)]">
                      {formatCurrency(b.issuedAP)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </GlassCard>
        </div>
      ) : null}

      {/* ISSUED & POLICIES TAB */}
      {section === 'policies' ? (
        <div className="flex flex-col gap-5">
          <div className="rounded-[16px] border border-[var(--divider)] bg-[var(--bg-fill)] px-4 py-3 flex items-start gap-2.5 text-[12.5px] text-[var(--text-secondary)]">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-[var(--text-muted)]" />
            <span>
              <strong>Policy &amp; Payment Data Scope:</strong> iAgent tracks policy records (status, monthly premium,
              draft day, effective/paid dates). Actual carrier payout deposits, advances, and chargebacks are not stored
              in the database.
            </span>
          </div>

          <SectionHeader
            title={`Issued & Paid Policies (${issuedAndPolicies.issuedPolicies.length})`}
            subtitle={`${formatCurrency(issuedAndPolicies.totals.issuedAP)} annualized · ${formatCurrency(issuedAndPolicies.totals.issuedMonthly)}/mo · ${issuedAndPolicies.totals.confirmedPaidDateCount} with confirmed paid date`}
          />

          {issuedAndPolicies.issuedPolicies.length === 0 ? (
            <EmptyState
              icon={<FileCheck2 className="w-7 h-7" />}
              title="No issued policies yet"
              description="Policies marked as issued in this user’s CRM will appear here with premium, carrier, and paid date status."
            />
          ) : (
            <ListGroup>
              {issuedAndPolicies.issuedPolicies.map((p) => (
                <div
                  key={`${p.clientId}-${p.policyNumber}`}
                  className="list-row px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[14px] font-semibold">{p.clientName}</p>
                      <span className="rounded-full px-2 py-0.5 text-[11.5px] font-medium pill-ok">
                        Issued
                      </span>
                      {p.policyNumber ? (
                        <span className="text-[12px] text-[var(--text-muted)] tabular-nums">
                          #{p.policyNumber}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
                      {getCarrierName(p.carrierId)}
                      {p.productName ? ` · ${p.productName}` : ''}
                      {p.draftDay ? ` · Draft day ${p.draftDay}` : ''}
                    </p>
                    <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                      {p.issuedPaidDate
                        ? `Paid ${formatDateShort(p.issuedPaidDate)}`
                        : `Paid date not set (ref: ${p.dateSource})`}
                      {p.effectiveDate ? ` · Effective ${formatDateShort(p.effectiveDate)}` : ''}
                    </p>
                  </div>
                  <div className="sm:text-right shrink-0">
                    <p className="text-[16px] font-bold tabular-nums text-[var(--status-ok)]">
                      {formatCurrency(p.annualizedAP)} AP
                    </p>
                    <p className="text-[12px] text-[var(--text-muted)] tabular-nums">
                      {formatCurrency(p.monthlyPremium)}/mo
                    </p>
                  </div>
                </div>
              ))}
            </ListGroup>
          )}

          <SectionHeader
            title={`Pipeline & Other Policy Statuses (${issuedAndPolicies.pipelinePolicies.length})`}
            subtitle="Pending, approved, quoting, declined, and lapsed policy records."
          />

          {issuedAndPolicies.pipelinePolicies.length === 0 ? (
            <EmptyState
              title="No other policy records"
              description="Submitted, pending UW, approved, quoting, declined, or lapsed policies will show here."
            />
          ) : (
            <ListGroup>
              {issuedAndPolicies.pipelinePolicies.map((p) => {
                const meta = POLICY_STATUS_META[p.status] || { label: p.status, cls: 'pill-neutral' };
                return (
                  <div
                    key={`${p.clientId}-${p.status}`}
                    className="list-row px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[14px] font-semibold">{p.clientName}</p>
                        <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-medium ${meta.cls}`}>
                          {meta.label}
                        </span>
                      </div>
                      <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
                        {getCarrierName(p.carrierId)}
                        {p.productName ? ` · ${p.productName}` : ''}
                        {p.submittedDate ? ` · Submitted ${formatDateShort(p.submittedDate)}` : ''}
                      </p>
                    </div>
                    <div className="sm:text-right shrink-0">
                      <p className="text-[15px] font-semibold tabular-nums">
                        {formatCurrency(p.annualizedAP)} AP
                      </p>
                      <p className="text-[12px] text-[var(--text-muted)] tabular-nums">
                        {formatCurrency(p.monthlyPremium)}/mo
                      </p>
                    </div>
                  </div>
                );
              })}
            </ListGroup>
          )}
        </div>
      ) : null}

      {/* THEIR DOWNLINE TAB */}
      {section === 'team' ? (
        <div className="flex flex-col gap-4">
          <SectionHeader
            title={`Users Under ${profile.name} (${downline.totalCount})`}
            subtitle={`${downline.directCount} direct · ${downline.indirectCount} indirect · ${downline.activeCount} active · ${downline.onboardingCount} onboarding`}
          />
          {downline.members.length === 0 ? (
            <EmptyState
              icon={<Users className="w-7 h-7" />}
              title="No users under this profile yet"
              description={`${profile.name} currently has 0 downline agents inside your agency.`}
            />
          ) : (
            <ListGroup>
              {downline.members.map((sm) => {
                const smLife = LIFECYCLE_META[sm.lifecycleStage] || {
                  label: sm.lifecycleStage,
                  cls: 'pill-neutral',
                };
                return (
                  <button
                    key={sm.id}
                    type="button"
                    onClick={() => onSelectSubMember?.(sm.id)}
                    className="list-row w-full text-left px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-fill)] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[14px] font-semibold truncate">{sm.name}</p>
                        <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-medium ${smLife.cls}`}>
                          {smLife.label}
                        </span>
                        <span className="rounded-full px-2 py-0.5 text-[11.5px] bg-[var(--bg-fill)] text-[var(--text-secondary)]">
                          {sm.depth === 1 ? 'Direct' : `Level ${sm.depth}`}
                        </span>
                      </div>
                      <p className="text-[12px] text-[var(--text-muted)] mt-0.5 capitalize">
                        {sm.role} · {sm.licensedStatus}
                        {sm.uplineName ? ` · ↑ ${sm.uplineName}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <p className="text-[14px] font-semibold tabular-nums text-[var(--status-ok)]">
                          {formatCurrency(sm.issuedAP)} AP
                        </p>
                        <p className="text-[12px] text-[var(--text-muted)] tabular-nums">
                          {sm.clientCount} clients · {sm.issuedCount} issued
                        </p>
                      </div>
                      {onSelectSubMember ? (
                        <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </ListGroup>
          )}
        </div>
      ) : null}

      {/* TASKS & APPOINTMENTS TAB */}
      {section === 'schedule' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="flex flex-col gap-3">
            <SectionHeader
              title={`Tasks (${tasks.openCount} open)`}
              subtitle={`${tasks.overdueCount} overdue · ${tasks.dueTodayCount} today · ${tasks.upcomingCount} upcoming · ${tasks.completedCount} done`}
            />
            {tasks.items.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="w-7 h-7" />}
                title="No tasks recorded"
                description="Tasks created by this user will appear here."
              />
            ) : (
              <ListGroup>
                {tasks.items.map((t) => (
                  <div key={t.id} className="list-row px-4 py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p
                        className={`text-[13.5px] font-medium ${
                          t.completed ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {t.title}
                      </p>
                      <p className="text-[12px] text-[var(--text-muted)] mt-0.5 capitalize">
                        {t.category.replace(/_/g, ' ')} · {t.priority}
                        {t.linkedClientName ? ` · ${t.linkedClientName}` : ''}
                      </p>
                    </div>
                    <span className="text-[12px] font-medium tabular-nums text-[var(--text-secondary)] shrink-0">
                      {t.dueDate ? formatDateShort(t.dueDate) : 'No date'}
                      {t.dueTime ? ` · ${t.dueTime}` : ''}
                    </span>
                  </div>
                ))}
              </ListGroup>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <SectionHeader
              title={`Appointments (${appointments.bookingsCount} booked)`}
              subtitle={`${appointments.upcomingBookingsCount} upcoming bookings · ${appointments.callTasksCount} call tasks`}
            />
            <div className="rounded-[16px] border border-[var(--divider)] bg-[var(--bg-fill)] px-4 py-3 flex items-start gap-2.5 text-[12.5px] text-[var(--text-secondary)]">
              <Clock className="w-4 h-4 shrink-0 mt-0.5 text-[var(--text-muted)]" />
              <div>
                <p className="font-medium text-[var(--text-primary)]">
                  Google Calendar: {appointments.googleCalendarConnected ? 'Connected (private)' : 'Not connected'}
                </p>
                <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                  {appointments.externalCalendarNote}
                </p>
              </div>
            </div>

            {appointments.bookings.length === 0 && appointments.callTasks.length === 0 ? (
              <EmptyState
                icon={<Calendar className="w-7 h-7" />}
                title="No scheduled appointments"
                description="Public booking requests and scheduled call tasks will appear here."
              />
            ) : (
              <ListGroup>
                {appointments.bookings.map((b) => (
                  <div key={b.id} className="list-row px-4 py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold">{b.clientName}</p>
                      <p className="text-[12px] text-[var(--text-muted)]">
                        Public booking · <span className="capitalize">{b.status}</span>
                      </p>
                      {b.notes ? (
                        <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 line-clamp-2">{b.notes}</p>
                      ) : null}
                    </div>
                    <span className="text-[12px] font-medium tabular-nums text-[var(--text-secondary)] shrink-0">
                      {formatDateShort(b.bookingDate)} {b.bookingTime}
                    </span>
                  </div>
                ))}
                {appointments.callTasks.map((t) => (
                  <div key={t.id} className="list-row px-4 py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-medium">{t.title}</p>
                      <p className="text-[12px] text-[var(--text-muted)]">
                        Call task{t.linkedClientName ? ` · ${t.linkedClientName}` : ''}
                      </p>
                    </div>
                    <span className="text-[12px] font-medium tabular-nums text-[var(--text-secondary)] shrink-0">
                      {t.dueDate ? formatDateShort(t.dueDate) : 'No date'}
                    </span>
                  </div>
                ))}
              </ListGroup>
            )}
          </div>
        </div>
      ) : null}

      {/* ANALYSIS TAB */}
      {section === 'analysis' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <GlassCard className="p-5 lg:col-span-12">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <p className="text-[12px] text-[var(--text-muted)] flex items-center gap-1">
                  <TrendingUp className="w-3.5 h-3.5" /> Write Rate
                </p>
                <p className="text-[28px] font-bold tabular-nums mt-1">{analysis.writeRatePct}%</p>
                <p className="text-[12px] text-[var(--text-muted)]">Written or issued / clients</p>
              </div>
              <div>
                <p className="text-[12px] text-[var(--text-muted)]">Issue Rate</p>
                <p className="text-[28px] font-bold tabular-nums text-[var(--status-ok)] mt-1">
                  {analysis.issueRatePct}%
                </p>
                <p className="text-[12px] text-[var(--text-muted)]">Issued / total clients</p>
              </div>
              <div>
                <p className="text-[12px] text-[var(--text-muted)]">Avg Case Size</p>
                <p className="text-[28px] font-bold tabular-nums mt-1">
                  {formatCurrency(analysis.avgCaseSizeAP)}
                </p>
                <p className="text-[12px] text-[var(--text-muted)]">Annualized AP per case</p>
              </div>
              <div>
                <p className="text-[12px] text-[var(--text-muted)]">Total Tracked AP</p>
                <p className="text-[28px] font-bold tabular-nums mt-1">
                  {formatCurrency(clients.totalTrackedAP)}
                </p>
                <p className="text-[12px] text-[var(--text-muted)]">All policies combined</p>
              </div>
            </div>
          </GlassCard>

          <GlassCard className="p-5 lg:col-span-6 flex flex-col gap-3">
            <h3 className="text-[15px] font-semibold">Pipeline Stage Funnel</h3>
            <div className="flex flex-col gap-2.5">
              {analysis.stageFunnel.map((s) => {
                const meta = STAGE_LABEL_MAP.get(s.stage as never) || {
                  label: s.stage.replace(/_/g, ' '),
                  color: 'var(--accent)',
                };
                return (
                  <div key={s.stage} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[12.5px]">
                      <span className="font-medium">{meta.label}</span>
                      <span className="tabular-nums text-[var(--text-secondary)]">
                        {s.count} ({s.pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--bg-fill)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${s.count > 0 ? Math.max(5, s.pct) : 0}%`, background: meta.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </GlassCard>

          <GlassCard className="p-5 lg:col-span-6 flex flex-col gap-5">
            <div className="flex flex-col gap-2.5">
              <h3 className="text-[15px] font-semibold">Carrier Mix (AP)</h3>
              {analysis.carrierMix.length === 0 ? (
                <p className="text-[13px] text-[var(--text-muted)]">No carrier policies yet.</p>
              ) : (
                analysis.carrierMix.map((c) => (
                  <div key={c.carrierId} className="flex items-center justify-between gap-3 text-[13px]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ background: getCarrierColor(c.carrierId) }}
                      />
                      <span className="font-medium truncate">{getCarrierName(c.carrierId)}</span>
                    </div>
                    <span className="tabular-nums font-medium shrink-0">
                      {formatCurrency(c.ap)} ({c.sharePct}% · {c.count})
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="border-t border-[var(--divider)] pt-4 flex flex-col gap-2">
              <h3 className="text-[15px] font-semibold">Lead Sources</h3>
              {analysis.sourceMix.length === 0 ? (
                <p className="text-[13px] text-[var(--text-muted)]">No lead sources recorded yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {analysis.sourceMix.map((src) => (
                    <span
                      key={src.source}
                      className="rounded-full px-3 py-1 text-[12px] font-medium bg-[var(--bg-fill)] text-[var(--text-secondary)] tabular-nums"
                    >
                      {src.source}: {src.count}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </GlassCard>
        </div>
      ) : null}

      {/* Data Sources & Honest Gaps Footer */}
      <GlassCard variant="subtle" className="p-4 sm:p-5">
        <button
          type="button"
          onClick={() => setShowDataNotes((v) => !v)}
          className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[var(--text-secondary)]">
            <Database className="w-4 h-4" />
            Data sources &amp; known gaps ({snapshot.dataGaps.length})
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
              {Object.entries(snapshot.dataSources).map(([k, v]) => (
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
              {snapshot.dataGaps.map((g) => (
                <div key={g.key} className="rounded-[12px] bg-[var(--bg-fill)] p-3">
                  <p className="font-medium text-[var(--text-primary)]">{g.title}</p>
                  <p className="text-[var(--text-muted)] mt-0.5 leading-snug">{g.detail}</p>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </GlassCard>
    </div>
  );
}
