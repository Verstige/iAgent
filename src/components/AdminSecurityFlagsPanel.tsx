import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { GlassCard } from './GlassUI';

export type AiSecurityFlagStatus = 'open' | 'reviewed' | 'dismissed' | 'escalated';
export type AiSecurityFlagSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface AiSecurityFlagRow {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  category: string;
  severity: AiSecurityFlagSeverity;
  reason: string;
  promptExcerpt: string;
  surface: string;
  status: AiSecurityFlagStatus;
  adminNotes: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AiSecurityFlagsSummary {
  total: number;
  open: number;
  escalated: number;
  criticalOpen: number;
  last24h: number;
}

const CATEGORY_LABELS: Record<string, string> = {
  clone_app: 'Clone Attempt',
  extract_system: 'System / Prompt Extract',
  bypass_paywall: 'Paywall Bypass',
  other_users_data: 'Other Users Data',
  prompt_injection: 'Prompt Injection',
  output_leak_prevented: 'Output Leak Blocked',
};

const SEVERITY_CLASSES: Record<AiSecurityFlagSeverity, string> = {
  critical: 'pill-decline',
  high: 'pill-depends',
  medium: 'pill-neutral',
  low: 'pill-neutral',
};

const STATUS_CLASSES: Record<AiSecurityFlagStatus, string> = {
  open: 'pill-decline',
  escalated: 'pill-depends',
  reviewed: 'pill-ok',
  dismissed: 'pill-neutral',
};

export function AdminSecurityFlagsPanel({
  onToast,
  onSummaryChange,
}: {
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
  onSummaryChange?: (summary: AiSecurityFlagsSummary) => void;
}) {
  const [flags, setFlags] = useState<AiSecurityFlagRow[]>([]);
  const [summary, setSummary] = useState<AiSecurityFlagsSummary>({
    total: 0,
    open: 0,
    escalated: 0,
    criticalOpen: 0,
    last24h: 0,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [selected, setSelected] = useState<AiSecurityFlagRow | null>(null);
  const [draftNotes, setDraftNotes] = useState('');
  const [draftStatus, setDraftStatus] = useState<AiSecurityFlagStatus>('open');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
        category: categoryFilter,
        severity: severityFilter,
        limit: '100',
      });
      const r = await fetch(`/api/admin/ai-security-flags?${qs.toString()}`, {
        credentials: 'include',
      });
      if (!r.ok) {
        const body = await r.json().catch(() => ({}));
        throw new Error(body.error || 'Could not load AI security flags.');
      }
      const data = await r.json();
      setFlags(Array.isArray(data.flags) ? data.flags : []);
      if (data.summary) {
        setSummary(data.summary);
        onSummaryChange?.(data.summary);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load AI security flags.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, categoryFilter, severityFilter, onSummaryChange]);

  useEffect(() => {
    let active = true;
    const qs = new URLSearchParams({
      status: statusFilter,
      category: categoryFilter,
      severity: severityFilter,
      limit: '100',
    });
    fetch(`/api/admin/ai-security-flags?${qs.toString()}`, { credentials: 'include' })
      .then(async (r) => {
        if (!r.ok) {
          const body = await r.json().catch(() => ({}));
          throw new Error(body.error || 'Could not load AI security flags.');
        }
        return r.json();
      })
      .then((data) => {
        if (!active) return;
        setError('');
        setFlags(Array.isArray(data.flags) ? data.flags : []);
        if (data.summary) {
          setSummary(data.summary);
          onSummaryChange?.(data.summary);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Could not load AI security flags.');
      });
    return () => {
      active = false;
    };
  }, [statusFilter, categoryFilter, severityFilter, onSummaryChange]);

  const openFlag = (flag: AiSecurityFlagRow) => {
    setSelected(flag);
    setDraftNotes(flag.adminNotes || '');
    setDraftStatus(flag.status);
  };

  const saveFlag = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const r = await fetch(`/api/admin/ai-security-flags/${encodeURIComponent(selected.id)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: draftStatus, adminNotes: draftNotes }),
      });
      if (!r.ok) {
        const body = await r.json().catch(() => ({}));
        throw new Error(body.error || 'Could not update flag.');
      }
      const { flag } = await r.json();
      setFlags((prev) => prev.map((f) => (f.id === flag.id ? flag : f)));
      setSelected(flag);
      onToast('Security Flag Updated', `Marked as ${flag.status}.`, 'success');
      load();
    } catch (err) {
      onToast('Update Failed', err instanceof Error ? err.message : undefined, 'danger');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <GlassCard className="p-4">
          <p className="text-[12px] font-semibold text-[var(--text-muted)]">Open Flags</p>
          <p className="text-2xl font-bold mt-1 text-[var(--status-danger)]">{summary.open}</p>
        </GlassCard>
        <GlassCard className="p-4">
          <p className="text-[12px] font-semibold text-[var(--text-muted)]">Critical Open</p>
          <p className="text-2xl font-bold mt-1 text-rose-600">{summary.criticalOpen}</p>
        </GlassCard>
        <GlassCard className="p-4">
          <p className="text-[12px] font-semibold text-[var(--text-muted)]">Escalated</p>
          <p className="text-2xl font-bold mt-1 text-[var(--status-warn)]">{summary.escalated}</p>
        </GlassCard>
        <GlassCard className="p-4">
          <p className="text-[12px] font-semibold text-[var(--text-muted)]">Last 24h</p>
          <p className="text-2xl font-bold mt-1">{summary.last24h}</p>
        </GlassCard>
      </div>

      <GlassCard className="p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-500" />
            <h2 className="text-[15px] font-bold">AI Security Guardrail Flags</h2>
          </div>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select
            aria-label="Filter flags by status"
            className="glass-input !py-2 !text-[12.5px]"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Statuses</option>
            <option value="open">Open</option>
            <option value="escalated">Escalated</option>
            <option value="reviewed">Reviewed</option>
            <option value="dismissed">Dismissed</option>
          </select>
          <select
            aria-label="Filter flags by category"
            className="glass-input !py-2 !text-[12.5px]"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">All Categories</option>
            {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter flags by severity"
            className="glass-input !py-2 !text-[12.5px]"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
          >
            <option value="all">All Severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>

        {error ? (
          <p role="alert" className="text-[12.5px] text-rose-500 font-medium">
            {error}
          </p>
        ) : null}

        {flags.length === 0 && !loading ? (
          <div className="py-10 text-center flex flex-col items-center gap-2 text-[var(--text-muted)]">
            <ShieldCheck className="w-7 h-7 text-emerald-500" />
            <p className="text-[13.5px] font-semibold text-[var(--text-secondary)]">
              No AI security flags match your filters
            </p>
            <p className="text-[12px]">
              Blocked attempts to clone iAgent, extract prompts/code, bypass paywalls, or access other users&apos; data appear here automatically.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {flags.map((flag) => (
              <button
                key={flag.id}
                type="button"
                onClick={() => openFlag(flag)}
                className="glass-subtle rounded-2xl p-3.5 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`text-[11px] font-bold uppercase px-2 py-0.5 rounded-full ${SEVERITY_CLASSES[flag.severity] || 'pill-neutral'}`}>
                      {flag.severity}
                    </span>
                    <span className="text-[12.5px] font-bold">
                      {CATEGORY_LABELS[flag.category] || flag.category}
                    </span>
                    <span className={`text-[11px] font-bold uppercase px-2 py-0.5 rounded-full ${STATUS_CLASSES[flag.status] || 'pill-neutral'}`}>
                      {flag.status}
                    </span>
                  </div>
                  <p className="text-[12.5px] text-[var(--text-secondary)] truncate">
                    {flag.userName || 'Unknown'} ({flag.userEmail || flag.userId}) · {flag.surface}
                  </p>
                  {flag.promptExcerpt ? (
                    <p className="text-[12px] text-[var(--text-muted)] truncate">
                      “{flag.promptExcerpt}”
                    </p>
                  ) : null}
                </div>
                <span className="text-[11.5px] text-[var(--text-muted)] shrink-0">
                  {flag.createdAt ? new Date(flag.createdAt).toLocaleString() : ''}
                </span>
              </button>
            ))}
          </div>
        )}
      </GlassCard>

      {selected ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-sm">
          <div className="relative z-10 w-full max-w-[480px] h-full glass-elevated border-l border-[var(--glass-border)] p-6 overflow-y-auto flex flex-col gap-4 animate-in">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-500" />
                  <h3 className="text-lg font-bold">
                    {CATEGORY_LABELS[selected.category] || selected.category}
                  </h3>
                </div>
                <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
                  {selected.userName || 'Unknown'} · {selected.userEmail || selected.userId}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close flag drawer"
                onClick={() => setSelected(null)}
                className="glass-btn rounded-full p-2 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-[12px]">
              <div className="glass-subtle rounded-xl p-2.5">
                <p className="uppercase font-bold text-[var(--text-muted)]">Severity</p>
                <p className="font-semibold capitalize mt-0.5">{selected.severity}</p>
              </div>
              <div className="glass-subtle rounded-xl p-2.5">
                <p className="uppercase font-bold text-[var(--text-muted)]">Surface</p>
                <p className="font-semibold mt-0.5">{selected.surface}</p>
              </div>
              <div className="glass-subtle rounded-xl p-2.5 col-span-2">
                <p className="uppercase font-bold text-[var(--text-muted)]">Triggered Reason</p>
                <p className="mt-0.5 text-[var(--text-primary)]">{selected.reason}</p>
              </div>
            </div>

            <div className="glass-subtle rounded-2xl p-3.5 text-[12.5px]">
              <p className="text-[11.5px] uppercase font-bold text-[var(--text-muted)] mb-1">
                Sanitized Prompt Excerpt
              </p>
              <p className="whitespace-pre-wrap break-words">{selected.promptExcerpt || 'No excerpt captured.'}</p>
            </div>

            <div>
              <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Status
              </label>
              <select
                className="glass-input"
                value={draftStatus}
                onChange={(e) => setDraftStatus(e.target.value as AiSecurityFlagStatus)}
              >
                <option value="open">Open</option>
                <option value="escalated">Escalated</option>
                <option value="reviewed">Reviewed</option>
                <option value="dismissed">Dismissed</option>
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Admin Notes
              </label>
              <textarea
                rows={4}
                className="glass-input resize-none"
                value={draftNotes}
                onChange={(e) => setDraftNotes(e.target.value)}
                placeholder="Investigation notes, follow-up actions..."
              />
            </div>

            <button
              type="button"
              onClick={saveFlag}
              disabled={saving}
              className="primary-glass-btn rounded-full px-4 py-2.5 text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Security Review'}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
