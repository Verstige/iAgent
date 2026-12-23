import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  Phone,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { CARRIER_DIRECTORY } from '../data/portals';
import type { CarrierContractEntry, TeamMember } from '../types';
import { GlassCard } from './GlassUI';

export function CarriersView({
  activeUser,
  onSaveCarriers,
  onToast,
}: {
  activeUser: TeamMember;
  onSaveCarriers: (payload: {
    writingNumbers: Record<string, string>;
    carrierConfig: Record<string, CarrierContractEntry>;
  }) => Promise<void> | void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [filter, setFilter] = useState<'all' | 'approved' | 'uncontracted'>('all');
  const [search, setSearch] = useState('');
  const [writingDraft, setWritingDraft] = useState<Record<string, string>>(
    () => ({ ...(activeUser.writingNumbers || {}) })
  );
  const [configDraft, setConfigDraft] = useState<Record<string, CarrierContractEntry>>(
    () => ({ ...(activeUser.carrierConfig || {}) })
  );
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const isApproved = (key: string) => Boolean(configDraft[key]?.approved);

  const approvedCount = useMemo(
    () => CARRIER_DIRECTORY.filter((c) => isApproved(c.key)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [configDraft]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return CARRIER_DIRECTORY.filter((c) => {
      const ok = Boolean(configDraft[c.key]?.approved);
      if (filter === 'approved' && !ok) return false;
      if (filter === 'uncontracted' && ok) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
      );
    });
  }, [filter, search, configDraft]);

  const toggleApproved = (key: string) => {
    setConfigDraft((prev) => ({
      ...prev,
      [key]: { ...prev[key], approved: !prev[key]?.approved },
    }));
    setDirty(true);
  };

  const setEAppUrl = (key: string, eAppUrl: string) => {
    setConfigDraft((prev) => ({
      ...prev,
      [key]: { ...prev[key], eAppUrl },
    }));
    setDirty(true);
  };

  const setWriting = (key: string, val: string) => {
    setWritingDraft((prev) => ({ ...prev, [key]: val }));
    setDirty(true);
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      await onSaveCarriers({ writingNumbers: writingDraft, carrierConfig: configDraft });
      setDirty(false);
      onToast(
        'Carriers Saved',
        `${CARRIER_DIRECTORY.filter((c) => Boolean(configDraft[c.key]?.approved)).length} approved carriers synced to your profile.`,
        'success'
      );
    } finally {
      setSaving(false);
    }
  };

  const copyText = async (key: string, label: string, val: string) => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((p) => (p === key ? null : p)), 1400);
      onToast(`Copied ${label}`, val, 'success');
    } catch {
      onToast(label, val, 'info');
    }
  };

  return (
    <div className="flex flex-col gap-5 animate-in">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <p className="text-[10.5px] font-bold uppercase tracking-[0.2em] text-[var(--accent)] flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            Contracting &amp; Carrier Appointments
          </p>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight mt-0.5">
            My Approved Carriers
          </h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
            Check off carriers once approved — <strong>only approved carriers</strong> display inside your
            Agent Passport &amp; Quick Portals. Customize e-App URLs anytime below.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSaveAll}
          disabled={saving || !dirty}
          className="primary-glass-btn rounded-full px-5 py-2.5 text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 self-start md:self-auto shrink-0"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : dirty ? 'Save Carrier Changes' : 'All Saved'}
        </button>
      </div>

      {/* KPI Strip + Filters */}
      <GlassCard className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'all' as const, label: `All (${CARRIER_DIRECTORY.length})` },
            { id: 'approved' as const, label: `Approved (${approvedCount})` },
            {
              id: 'uncontracted' as const,
              label: `Not Contracted (${CARRIER_DIRECTORY.length - approvedCount})`,
            },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer transition-all ${
                filter === opt.id ? 'primary-glass-btn' : 'glass-subtle text-[var(--text-secondary)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="relative lg:w-[280px]">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            className="glass-input !py-1.5 !pl-8 !text-[12.5px]"
            placeholder="Search carrier or product..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </GlassCard>

      {/* Carrier Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((carrier) => {
          const approved = Boolean(configDraft[carrier.key]?.approved);
          const customUrl = configDraft[carrier.key]?.eAppUrl;
          const activeUrl = (customUrl && customUrl.trim()) || carrier.defaultUrl;
          const writingNum = writingDraft[carrier.key] || '';

          return (
            <GlassCard
              key={carrier.key}
              variant={approved ? 'strong' : 'default'}
              className={`p-5 flex flex-col gap-3.5 transition-all ${
                approved ? 'border-emerald-500/45 shadow-[0_0_24px_rgba(16,185,129,0.10)]' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => toggleApproved(carrier.key)}
                    aria-label={`Mark ${carrier.name} ${approved ? 'not approved' : 'approved'}`}
                    className={`w-7 h-7 rounded-xl border-2 flex items-center justify-center shrink-0 cursor-pointer transition-all ${
                      approved
                        ? 'border-emerald-500 bg-emerald-500 text-white shadow-[0_0_12px_rgba(16,185,129,0.35)]'
                        : 'border-[var(--text-muted)]/40 hover:border-[var(--accent)]'
                    }`}
                  >
                    {approved ? <Check className="w-4 h-4 stroke-[3]" /> : null}
                  </button>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[15.5px] font-bold truncate">{carrier.name}</h2>
                      {approved ? (
                        <span className="text-[9.5px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-2.5 h-2.5" /> Approved
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      {carrier.category} · Avg approval: {carrier.timeline}
                    </p>
                  </div>
                </div>

                {activeUrl ? (
                  <a
                    href={activeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="glass-btn rounded-full px-3 py-1.5 text-[11.5px] font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    <ExternalLink className="w-3 h-3 text-[var(--accent)]" /> E-App
                  </a>
                ) : null}
              </div>

              {/* Writing / Agent Number */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-7">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[10.5px] font-bold uppercase text-[var(--text-muted)]">
                      Writing / Agent #
                    </label>
                    {writingNum ? (
                      <button
                        type="button"
                        onClick={() => copyText(carrier.key, `${carrier.name} Agent #`, writingNum)}
                        className="text-[10.5px] font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                      >
                        {copiedKey === carrier.key ? (
                          <>
                            <Check className="w-2.5 h-2.5 text-emerald-500" /> Copied
                          </>
                        ) : (
                          <>
                            <ClipboardCopy className="w-2.5 h-2.5" /> Copy
                          </>
                        )}
                      </button>
                    ) : null}
                  </div>
                  <input
                    className="glass-input !py-1.5 !text-[12.5px] tabular-nums"
                    placeholder="Enter agent number..."
                    value={writingNum}
                    onChange={(e) => setWriting(carrier.key, e.target.value)}
                  />
                </div>
                <div className="sm:col-span-5">
                  {carrier.phone ? (
                    <a
                      href={`tel:${carrier.phone}`}
                      className="glass-subtle rounded-xl px-3 py-1.5 text-[12px] font-semibold flex items-center justify-center gap-1.5 hover:border-[var(--accent)]/40 text-[var(--text-secondary)]"
                    >
                      <Phone className="w-3 h-3 text-[var(--accent)]" /> {carrier.phone}
                    </a>
                  ) : (
                    <span className="glass-subtle rounded-xl px-3 py-1.5 text-[11px] text-[var(--text-muted)] flex items-center justify-center">
                      Support via Gateway
                    </span>
                  )}
                </div>
              </div>

              {/* Editable E-App URL */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10.5px] font-bold uppercase text-[var(--text-muted)]">
                    e-App Link (Editable)
                  </label>
                  {customUrl && customUrl !== carrier.defaultUrl ? (
                    <button
                      type="button"
                      onClick={() => setEAppUrl(carrier.key, carrier.defaultUrl)}
                      className="text-[10.5px] font-semibold text-[var(--text-muted)] hover:text-[var(--accent)] inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <RotateCcw className="w-2.5 h-2.5" /> Reset default
                    </button>
                  ) : null}
                </div>
                <input
                  type="url"
                  className="glass-input !py-1.5 !text-[11.5px]"
                  placeholder="https://..."
                  value={customUrl !== undefined ? customUrl : carrier.defaultUrl}
                  onChange={(e) => setEAppUrl(carrier.key, e.target.value)}
                />
              </div>
            </GlassCard>
          );
        })}
      </div>
    </div>
  );
}
