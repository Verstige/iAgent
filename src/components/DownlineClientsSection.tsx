import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  ChevronRight,
  Clock,
  FileCheck2,
  Loader2,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { CARRIERS, PIPELINE_STAGES } from '../data/carriers';
import type { DownlinePolicyStatusCounts } from '../services/api';
import {
  fetchDownlineClients,
  type DownlineClientSortDir,
  type DownlineClientSortKey,
  type DownlineCustomerRow,
} from '../services/downlineClientsApi';
import type { CarrierId } from '../types';
import { formatCurrency } from '../utils/storage';
import { EmptyState, GlassCard, ListGroup } from './GlassUI';

const STAGE_LABEL_MAP = new Map<string, { label: string; color: string }>(
  PIPELINE_STAGES.map((s) => [s.id, { label: s.label, color: s.color }])
);

const STAGE_SORT_RANK = new Map<string, number>(PIPELINE_STAGES.map((s, i) => [s.id, i]));

const POLICY_STATUS_META: Record<string, { label: string; cls: string }> = {
  issued: { label: 'Issued & Paid', cls: 'pill-ok' },
  approved: { label: 'Approved', cls: 'pill-ok' },
  pending_uw: { label: 'Pending UW', cls: 'pill-depends' },
  submitted: { label: 'Submitted', cls: 'pill-neutral' },
  quoting: { label: 'Quoting', cls: 'pill-neutral' },
  declined: { label: 'Declined', cls: 'pill-decline' },
  lapsed: { label: 'Lapsed', cls: 'pill-decline' },
};

const ACTIVITY_TYPE_LABEL: Record<string, string> = {
  call: 'Call logged',
  ai_call: 'AI call logged',
  sms: 'SMS logged',
  email: 'Email logged',
  walkthrough: 'Walkthrough',
  stage: 'Stage changed',
  policy: 'Policy update',
  task: 'Task activity',
  note: 'Note added',
  updated: 'Updated',
};

const SORT_OPTIONS: Array<{ value: DownlineClientSortKey; label: string; defaultDir: DownlineClientSortDir }> = [
  { value: 'last_activity', label: 'Last Activity', defaultDir: 'desc' },
  { value: 'name', label: 'Name', defaultDir: 'asc' },
  { value: 'stage', label: 'Stage', defaultDir: 'asc' },
  { value: 'ap', label: 'Annual AP', defaultDir: 'desc' },
  { value: 'next_appt', label: 'Next Appt', defaultDir: 'asc' },
  { value: 'issued_date', label: 'Policy Date', defaultDir: 'desc' },
];

type QuickFilter =
  | 'all'
  | 'issued_only'
  | 'pending_uw'
  | 'submitted'
  | 'quoted'
  | 'new_lead'
  | 'follow_up'
  | 'declined_lapsed';

function getCarrierName(id: string): string {
  const entry = CARRIERS[id as CarrierId];
  return entry ? entry.shortName : id && id !== 'unknown' ? id.replace(/_/g, ' ') : '';
}

function getCarrierColor(id: string): string {
  const entry = CARRIERS[id as CarrierId];
  return entry ? entry.accent : 'var(--accent)';
}

function getInitials(name: string): string {
  return (name || 'CL')
    .trim()
    .split(/\s+/)
    .filter((p) => /[a-zA-Z0-9]/.test(p))
    .map((p) => p.match(/[a-zA-Z0-9]/)?.[0]?.toUpperCase() || '')
    .join('')
    .slice(0, 2) || 'CL';
}

function formatDateShort(raw?: string | null): string {
  if (!raw) return '—';
  const m = String(raw).match(/^(\d{4})-(\d{2})-(\d{2})/);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatRelative(raw?: string | null): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return formatDateShort(raw);
  const diffMs = Date.now() - d.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'Yesterday';
  if (diffDay < 7) return `${diffDay}d ago`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatCompactCoverage(val: number): string {
  if (!val || val <= 0) return '';
  if (val >= 1000) {
    const k = val / 1000;
    return `$${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return formatCurrency(val);
}

function mapQuickFilterToQuery(filter: QuickFilter): { stage?: string; policyStatus?: string } {
  if (filter === 'all') return {};
  if (filter === 'issued_only') return { policyStatus: 'issued_only' };
  if (filter === 'declined_lapsed') return { policyStatus: 'declined_lapsed' };
  if (filter === 'pending_uw' || filter === 'submitted') return { policyStatus: filter };
  return { stage: filter };
}

function filterAndSortLocal(
  rows: DownlineCustomerRow[],
  q: string,
  filter: QuickFilter,
  sort: DownlineClientSortKey,
  dir: DownlineClientSortDir
): DownlineCustomerRow[] {
  const needle = q.trim().toLowerCase();
  const { stage, policyStatus } = mapQuickFilterToQuery(filter);
  const mult = dir === 'asc' ? 1 : -1;

  const filtered = rows.filter((item) => {
    if (stage && item.stage !== stage) return false;
    if (policyStatus === 'issued_only') {
      if (item.policyStatus !== 'issued' && item.stage !== 'issued') return false;
    } else if (policyStatus === 'declined_lapsed') {
      if (item.policyStatus !== 'declined' && item.policyStatus !== 'lapsed') return false;
    } else if (policyStatus && item.policyStatus !== policyStatus) {
      return false;
    }
    if (!needle) return true;
    return (
      item.name.toLowerCase().includes(needle) ||
      item.state.toLowerCase().includes(needle) ||
      item.source.toLowerCase().includes(needle) ||
      item.carrierId.toLowerCase().includes(needle) ||
      item.productName.toLowerCase().includes(needle) ||
      (item.policyNumber || '').toLowerCase().includes(needle) ||
      item.stage.toLowerCase().includes(needle) ||
      (item.policyStatus || '').toLowerCase().includes(needle)
    );
  });

  filtered.sort((a, b) => {
    let cmp = 0;
    if (sort === 'name') cmp = a.name.localeCompare(b.name);
    else if (sort === 'stage') cmp = (STAGE_SORT_RANK.get(a.stage) ?? -1) - (STAGE_SORT_RANK.get(b.stage) ?? -1);
    else if (sort === 'ap') cmp = a.annualizedAP - b.annualizedAP || a.monthlyPremium - b.monthlyPremium;
    else if (sort === 'issued_date') {
      const aD = a.issuedPaidDate || a.effectiveDate || a.submittedDate || '';
      const bD = b.issuedPaidDate || b.effectiveDate || b.submittedDate || '';
      if (!aD && bD) return 1;
      if (aD && !bD) return -1;
      cmp = aD.localeCompare(bD);
    } else if (sort === 'next_appt') {
      const aD = a.nextAppointmentAt || '';
      const bD = b.nextAppointmentAt || '';
      if (!aD && bD) return 1;
      if (aD && !bD) return -1;
      cmp = `${aD} ${a.nextAppointmentTime || ''}`.localeCompare(`${bD} ${b.nextAppointmentTime || ''}`);
    } else {
      cmp = String(a.lastActivityAt || a.updatedAt || '').localeCompare(String(b.lastActivityAt || b.updatedAt || ''));
    }
    if (cmp !== 0) return cmp * mult;
    return a.name.localeCompare(b.name);
  });

  return filtered;
}

function StageBadge({ stage }: { stage: string }) {
  const meta = STAGE_LABEL_MAP.get(stage) || { label: stage.replace(/_/g, ' '), color: 'var(--accent)' };
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium bg-[var(--bg-fill)] text-[var(--text-primary)] whitespace-nowrap">
      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: meta.color }} />
      {meta.label}
    </span>
  );
}

function PolicyBadge({ status }: { status: string | null }) {
  if (!status) {
    return (
      <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-medium bg-[var(--bg-fill)] text-[var(--text-muted)] whitespace-nowrap">
        No policy yet
      </span>
    );
  }
  const meta = POLICY_STATUS_META[status] || { label: status.replace(/_/g, ' '), cls: 'pill-neutral' };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-medium whitespace-nowrap ${meta.cls}`}>
      {meta.label}
    </span>
  );
}

function AppointmentCell({ row }: { row: DownlineCustomerRow }) {
  if (row.nextAppointmentAt) {
    const isOverdue = row.nextAppointmentStatus === 'overdue';
    const isToday = row.nextAppointmentStatus === 'today';
    const kindLabel =
      row.nextAppointmentKind === 'booking'
        ? 'Booking'
        : row.nextAppointmentKind === 'call_task'
        ? 'Call task'
        : 'Task';
    return (
      <div className="flex flex-col">
        <span
          className={`inline-flex flex-wrap items-center gap-x-1.5 text-[12px] font-medium tabular-nums ${
            isOverdue
              ? 'text-[var(--status-danger)]'
              : isToday
              ? 'text-[var(--status-ok)]'
              : 'text-[var(--text-primary)]'
          }`}
        >
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <Calendar className="w-3.5 h-3.5 shrink-0" />
            {formatDateShort(row.nextAppointmentAt)}
          </span>
          {row.nextAppointmentTime ? (
            <span className="whitespace-nowrap opacity-80">{row.nextAppointmentTime}</span>
          ) : null}
        </span>
        <span className="text-[11px] text-[var(--text-muted)] mt-0.5">
          {kindLabel}
          {isOverdue ? ' · overdue' : isToday ? ' · today' : ''}
          {row.nextAppointmentSource === 'booking_name_match' ? ' · name match' : ''}
        </span>
      </div>
    );
  }
  if (row.lastAppointmentAt) {
    return (
      <div className="flex flex-col">
        <span className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)] tabular-nums">
          <Calendar className="w-3.5 h-3.5 shrink-0 opacity-70" />
          {formatDateShort(row.lastAppointmentAt)}
        </span>
        <span className="text-[11px] text-[var(--text-muted)] mt-0.5">Last appt</span>
      </div>
    );
  }
  return <span className="text-[12px] text-[var(--text-muted)]">None scheduled</span>;
}

export function DownlineClientsSection({
  memberId,
  memberName,
  totalCount,
  stageCounts,
  policyStatusCounts,
  initialClients,
  isCloud = false,
  compact = false,
  onViewAll,
}: {
  memberId: string;
  memberName: string;
  totalCount: number;
  stageCounts: Record<string, number>;
  policyStatusCounts: DownlinePolicyStatusCounts;
  initialClients: DownlineCustomerRow[];
  isCloud?: boolean;
  compact?: boolean;
  onViewAll?: () => void;
}) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filter, setFilter] = useState<QuickFilter>('all');
  const [sort, setSort] = useState<DownlineClientSortKey>('last_activity');
  const [dir, setDir] = useState<DownlineClientSortDir>('desc');

  const [cloudItems, setCloudItems] = useState<DownlineCustomerRow[]>([]);
  const [cloudFilteredCount, setCloudFilteredCount] = useState(totalCount);
  const [cloudTotalCount, setCloudTotalCount] = useState(totalCount);
  const [cloudHasMore, setCloudHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pageSize = compact ? 6 : 50;

  // Debounce search input for cloud queries
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedSearch(search), isCloud ? 220 : 0);
    return () => window.clearTimeout(id);
  }, [search, isCloud]);

  const loadCloud = useCallback(
    async (offset: number, append: boolean) => {
      if (!isCloud) return;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const fq = mapQuickFilterToQuery(filter);
        const res = await fetchDownlineClients(memberId, {
          q: debouncedSearch,
          stage: fq.stage,
          policyStatus: fq.policyStatus,
          sort,
          dir,
          limit: pageSize,
          offset,
        });
        setCloudTotalCount(res.totalCount);
        setCloudFilteredCount(res.filteredCount);
        setCloudHasMore(res.hasMore);
        setCloudItems((prev) => (append ? [...prev, ...res.items] : res.items));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load customers.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [isCloud, memberId, debouncedSearch, filter, sort, dir, pageSize]
  );

  useEffect(() => {
    if (!isCloud) return;
    let active = true;
    const id = window.setTimeout(() => {
      if (active) void loadCloud(0, false);
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(id);
    };
  }, [isCloud, loadCloud]);

  const localAll = useMemo(
    () => (isCloud ? [] : filterAndSortLocal(initialClients, debouncedSearch, filter, sort, dir)),
    [isCloud, initialClients, debouncedSearch, filter, sort, dir]
  );

  const items = isCloud ? cloudItems : localAll.slice(0, pageSize);
  const effectiveTotal = isCloud ? cloudTotalCount : initialClients.length;
  const effectiveFiltered = isCloud ? cloudFilteredCount : localAll.length;
  const hasMore = isCloud ? cloudHasMore : localAll.length > items.length;

  const filterPills: Array<{ id: QuickFilter; label: string; count: number }> = useMemo(
    () => [
      { id: 'all', label: 'All', count: totalCount },
      { id: 'issued_only', label: 'Issued', count: policyStatusCounts.issued || stageCounts.issued || 0 },
      { id: 'pending_uw', label: 'Pending UW', count: policyStatusCounts.pending_uw || 0 },
      { id: 'submitted', label: 'Submitted', count: policyStatusCounts.submitted || 0 },
      { id: 'quoted', label: 'Quoted', count: stageCounts.quoted || 0 },
      { id: 'new_lead', label: 'New Lead', count: stageCounts.new_lead || 0 },
      { id: 'follow_up', label: 'Follow-Up', count: stageCounts.follow_up || 0 },
      {
        id: 'declined_lapsed',
        label: 'Declined / Lapsed',
        count: (policyStatusCounts.declined || 0) + (policyStatusCounts.lapsed || 0),
      },
    ],
    [totalCount, policyStatusCounts, stageCounts]
  );

  const handleSortChange = (nextSort: DownlineClientSortKey) => {
    if (nextSort === sort) {
      setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
      return;
    }
    const meta = SORT_OPTIONS.find((o) => o.value === nextSort);
    setSort(nextSort);
    setDir(meta?.defaultDir || 'desc');
  };

  const toggleSortDir = () => setDir((d) => (d === 'asc' ? 'desc' : 'asc'));

  const renderSortIcon = (key: DownlineClientSortKey) => {
    if (sort !== key) return <ArrowUpDown className="w-3 h-3 opacity-45" />;
    return dir === 'asc' ? <ArrowUp className="w-3 h-3 text-[var(--accent)]" /> : <ArrowDown className="w-3 h-3 text-[var(--accent)]" />;
  };

  const showClear = Boolean(search.trim() || filter !== 'all');

  return (
    <GlassCard className={`p-5 sm:p-6 flex flex-col gap-4 ${compact ? '' : 'animate-in'}`}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[16px] sm:text-[17px] font-semibold tracking-tight flex items-center gap-2 text-[var(--text-primary)]">
              <Users className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
              CRM Customers
            </h2>
            <span className="rounded-full px-2.5 py-0.5 text-[12px] font-medium bg-[var(--bg-fill)] text-[var(--text-secondary)] tabular-nums">
              {showClear ? `${effectiveFiltered} of ${effectiveTotal}` : effectiveTotal}
            </span>
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--text-muted)]" /> : null}
          </div>
          <p className="text-[12.5px] text-[var(--text-muted)] mt-1 leading-snug">
            {compact
              ? `Recent customers in ${memberName}’s CRM — stage, policy status, last activity & next appointment.`
              : `Searchable, sortable customer list for ${memberName} inside your agency.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium bg-[var(--bg-fill)] text-[var(--text-secondary)]">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--status-ok)]" />
            Privacy-safe view
          </span>
          {compact && onViewAll && effectiveTotal > 0 ? (
            <button
              type="button"
              onClick={onViewAll}
              className="glass-btn rounded-full px-3 h-8 text-[12.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              View all
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Search + Sort Bar */}
      <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            className="glass-input !pl-10 !pr-9"
            placeholder="Search name, carrier, product, state, policy #…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={`Search ${memberName}'s customers`}
          />
          {search ? (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-fill)] absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <select
            className="glass-input !h-[42px] !py-0 text-[13px] min-w-[148px]"
            value={sort}
            onChange={(e) => handleSortChange(e.target.value as DownlineClientSortKey)}
            aria-label="Sort customers by"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                Sort: {opt.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={toggleSortDir}
            className="glass-btn rounded-[12px] h-[42px] w-[42px] flex items-center justify-center shrink-0 cursor-pointer"
            title={dir === 'asc' ? 'Ascending (click to flip)' : 'Descending (click to flip)'}
            aria-label={`Toggle sort direction, currently ${dir === 'asc' ? 'ascending' : 'descending'}`}
          >
            {dir === 'asc' ? <ArrowUp className="w-4 h-4" /> : <ArrowDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Filter Pills */}
      {!compact ? (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-0.5 px-0.5">
          {filterPills
            .filter((p) => p.id === 'all' || p.count > 0 || filter === p.id)
            .map((p) => {
              const active = filter === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setFilter(p.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'bg-[var(--bg-fill)] text-[var(--text-secondary)] hover:bg-[var(--bg-fill-hover)]'
                  }`}
                >
                  {p.label}
                  <span className={`tabular-nums text-[11px] ${active ? 'opacity-90' : 'opacity-65'}`}>
                    {p.count}
                  </span>
                </button>
              );
            })}
          {showClear ? (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setFilter('all');
              }}
              className="text-[12px] font-medium text-[var(--accent)] hover:opacity-75 px-2 whitespace-nowrap cursor-pointer"
            >
              Reset
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Error */}
      {error ? (
        <div className="rounded-[14px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-[12.5px] text-[var(--status-danger)]">
          {error}
        </div>
      ) : null}

      {/* Empty / Loading / Results */}
      {loading && items.length === 0 ? (
        <div className="rounded-[16px] bg-[var(--bg-fill)] px-5 py-10 text-center text-[13px] text-[var(--text-muted)] flex flex-col items-center gap-2">
          <Loader2 className="w-5 h-5 animate-spin opacity-65" />
          Loading customers…
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<FileCheck2 className="w-7 h-7" />}
          title={showClear ? 'No customers match your search' : 'No CRM customers yet'}
          description={
            showClear
              ? 'Try another search term or clear your status filter.'
              : `${memberName} doesn’t have any customers logged in their CRM yet.`
          }
          action={
            showClear ? (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setFilter('all');
                }}
                className="glass-btn rounded-full px-3.5 h-8 text-[12.5px] font-medium cursor-pointer"
              >
                Clear filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Mobile-First Cards (< lg) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:hidden">
            {items.map((row) => {
              const carrierName = getCarrierName(row.carrierId);
              const actLabel = ACTIVITY_TYPE_LABEL[row.lastActivityType || 'updated'] || 'Updated';
              const cov = formatCompactCoverage(row.coverageAmount);
              return (
                <div
                  key={row.id}
                  className="rounded-[16px] border border-[var(--divider)] bg-[var(--bg-elevated)]/70 backdrop-blur-md p-4 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-[11px] bg-[var(--bg-fill)] border border-[var(--divider)] flex items-center justify-center text-[12.5px] font-semibold text-[var(--text-primary)] shrink-0">
                        {getInitials(row.name)}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                          {row.name}
                        </p>
                        <p className="text-[11.5px] text-[var(--text-muted)] truncate">
                          {[row.state, row.source].filter(Boolean).join(' · ') || 'CRM Customer'}
                        </p>
                      </div>
                    </div>
                    {row.annualizedAP > 0 ? (
                      <div className="text-right shrink-0">
                        <p
                          className={`text-[13.5px] font-bold tabular-nums ${
                            row.policyStatus === 'issued' ? 'text-[var(--status-ok)]' : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {formatCurrency(row.annualizedAP)}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          {formatCurrency(row.monthlyPremium)}/mo
                        </p>
                      </div>
                    ) : cov ? (
                      <span className="text-[12px] font-medium text-[var(--text-secondary)] tabular-nums shrink-0">
                        {cov}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <StageBadge stage={row.stage} />
                    <PolicyBadge status={row.policyStatus} />
                  </div>

                  {carrierName || row.productName || row.policyNumber ? (
                    <div className="text-[12px] text-[var(--text-secondary)] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      {carrierName ? (
                        <span className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)]">
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ background: getCarrierColor(row.carrierId) }}
                          />
                          {carrierName}
                        </span>
                      ) : null}
                      {row.productName ? <span className="truncate">· {row.productName}</span> : null}
                      {row.policyNumber ? <span className="text-[var(--text-muted)] tabular-nums">#{row.policyNumber}</span> : null}
                    </div>
                  ) : null}

                  <div className="pt-2.5 border-t border-[var(--divider)] grid grid-cols-2 gap-2.5">
                    <div className="min-w-0">
                      <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Last activity
                      </p>
                      <p
                        className="text-[12px] font-medium text-[var(--text-primary)] mt-0.5 truncate"
                        title={row.lastActivityAt || row.updatedAt || undefined}
                      >
                        {formatRelative(row.lastActivityAt || row.updatedAt)}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">{actLabel}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] text-[var(--text-muted)] mb-0.5">Appointment</p>
                      <AppointmentCell row={row} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Liquid Glass Grouped Table (lg+) */}
          <ListGroup className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-[var(--divider)] text-[11.5px] font-semibold text-[var(--text-muted)]">
                  <th className="py-2.5 pl-4 pr-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSortChange('name')}
                      className="inline-flex items-center gap-1 whitespace-nowrap hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Customer {renderSortIcon('name')}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSortChange('stage')}
                      className="inline-flex items-center gap-1 whitespace-nowrap hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Stage {renderSortIcon('stage')}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSortChange('issued_date')}
                      className="inline-flex items-center gap-1 whitespace-nowrap hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Policy / Issued {renderSortIcon('issued_date')}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSortChange('ap')}
                      className="inline-flex items-center gap-1 ml-auto whitespace-nowrap hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Premium / AP {renderSortIcon('ap')}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSortChange('last_activity')}
                      className="inline-flex items-center gap-1 whitespace-nowrap hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Last Activity {renderSortIcon('last_activity')}
                    </button>
                  </th>
                  <th className="py-2.5 pl-3 pr-4 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSortChange('next_appt')}
                      className="inline-flex items-center gap-1 whitespace-nowrap hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Appointment {renderSortIcon('next_appt')}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => {
                  const carrierName = getCarrierName(row.carrierId);
                  const actLabel = ACTIVITY_TYPE_LABEL[row.lastActivityType || 'updated'] || 'Updated';
                  const cov = formatCompactCoverage(row.coverageAmount);
                  const refDate = row.issuedPaidDate
                    ? `Paid ${formatDateShort(row.issuedPaidDate)}`
                    : row.effectiveDate
                    ? `Eff ${formatDateShort(row.effectiveDate)}`
                    : row.submittedDate
                    ? `Sub ${formatDateShort(row.submittedDate)}`
                    : '';
                  return (
                    <tr
                      key={row.id}
                      className="border-b border-[var(--divider)] last:border-0 hover:bg-[var(--bg-fill)]/55 transition-colors"
                    >
                      <td className="py-3 pl-4 pr-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-[11px] bg-[var(--bg-fill)] border border-[var(--divider)] flex items-center justify-center text-[12px] font-semibold text-[var(--text-primary)] shrink-0">
                            {getInitials(row.name)}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                              {row.name}
                            </p>
                            <p className="text-[11.5px] text-[var(--text-muted)] truncate">
                              {[row.state, row.source].filter(Boolean).join(' · ') || 'CRM Customer'}
                              {row.openTasksCount ? ` · ${row.openTasksCount} open task${row.openTasksCount === 1 ? '' : 's'}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 align-middle">
                        <StageBadge stage={row.stage} />
                      </td>
                      <td className="py-3 px-3 align-middle">
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <PolicyBadge status={row.policyStatus} />
                            {row.policyNumber ? (
                              <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                                #{row.policyNumber}
                              </span>
                            ) : null}
                          </div>
                          {carrierName || row.productName || refDate ? (
                            <p className="text-[11.5px] text-[var(--text-secondary)] truncate max-w-[230px]">
                              {carrierName ? (
                                <span className="inline-flex items-center gap-1 font-medium">
                                  <span
                                    className="w-1.5 h-1.5 rounded-full shrink-0"
                                    style={{ background: getCarrierColor(row.carrierId) }}
                                  />
                                  {carrierName}
                                </span>
                              ) : null}
                              {row.productName ? ` · ${row.productName}` : ''}
                              {refDate ? ` · ${refDate}` : ''}
                            </p>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right align-middle whitespace-nowrap">
                        {row.annualizedAP > 0 ? (
                          <div>
                            <p
                              className={`text-[13.5px] font-bold tabular-nums ${
                                row.policyStatus === 'issued' ? 'text-[var(--status-ok)]' : 'text-[var(--text-primary)]'
                              }`}
                            >
                              {formatCurrency(row.annualizedAP)} AP
                            </p>
                            <p className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
                              {formatCurrency(row.monthlyPremium)}/mo{cov ? ` · ${cov}` : ''}
                            </p>
                          </div>
                        ) : cov ? (
                          <span className="text-[12.5px] font-medium text-[var(--text-secondary)] tabular-nums">
                            {cov} target
                          </span>
                        ) : (
                          <span className="text-[12px] text-[var(--text-muted)]">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 align-middle whitespace-nowrap">
                        <p
                          className="text-[12.5px] font-medium text-[var(--text-primary)] tabular-nums"
                          title={row.lastActivityAt || row.updatedAt || undefined}
                        >
                          {formatRelative(row.lastActivityAt || row.updatedAt)}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">{actLabel}</p>
                      </td>
                      <td className="py-3 pl-3 pr-4 align-middle whitespace-nowrap">
                        <AppointmentCell row={row} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ListGroup>

          {/* Load More / Compact CTA */}
          {compact && effectiveFiltered > items.length && onViewAll ? (
            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="text-[12px] text-[var(--text-muted)] tabular-nums">
                Showing {items.length} of {effectiveFiltered} customers
              </p>
              <button
                type="button"
                onClick={onViewAll}
                className="text-[12.5px] font-medium text-[var(--accent)] hover:opacity-75 inline-flex items-center gap-1 cursor-pointer"
              >
                Open full searchable list
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : hasMore && isCloud ? (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => void loadCloud(cloudItems.length, true)}
                disabled={loadingMore}
                className="glass-btn rounded-full px-5 h-9 text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {loadingMore ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                Load more ({effectiveFiltered - items.length} remaining)
              </button>
            </div>
          ) : null}
        </>
      )}

      {/* Privacy Footnote */}
      <p className="text-[11.5px] text-[var(--text-muted)] leading-snug pt-1 border-t border-[var(--divider)]">
        Excludes SSN, bank/routing details, DOB, phone, email, address, health conditions, medications, free-text notes,
        call transcripts, and compensation levels.
      </p>
    </GlassCard>
  );
}
