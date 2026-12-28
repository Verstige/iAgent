import { useCallback, useEffect, useState } from 'react';
import { Check, History, Loader2, ShieldAlert, X } from 'lucide-react';

export type TierOverrideValue = 'starter' | 'growth' | 'pro' | 'agency';

const TIER_OVERRIDE_OPTIONS: Array<{
  id: TierOverrideValue;
  name: string;
  price: number;
  priceLabel: string;
  shortLabel: string;
  optionLabel: string;
}> = [
  {
    id: 'starter',
    name: 'Starter',
    price: 49.99,
    priceLabel: '$49.99',
    shortLabel: '$49.99 Starter',
    optionLabel: 'Starter — $49.99/mo',
  },
  {
    id: 'growth',
    name: 'Growth',
    price: 99,
    priceLabel: '$99',
    shortLabel: '$99 Growth',
    optionLabel: 'Growth — $99/mo',
  },
  {
    id: 'pro',
    name: 'Pro',
    price: 179,
    priceLabel: '$179',
    shortLabel: '$179 Pro',
    optionLabel: 'Pro — $179/mo',
  },
  {
    id: 'agency',
    name: 'Agency',
    price: 299.99,
    priceLabel: '$299.99',
    shortLabel: '$299.99 Agency',
    optionLabel: 'Agency — $299.99/mo',
  },
];

export interface AdminBillingCustomerSummary {
  userId: string;
  name: string;
  email: string;
  role: string;
  agencyName: string;
  planId: string;
  planName: string;
  paidPlanId?: string;
  paidPlanName?: string;
  effectivePlanId?: string;
  effectivePlanName?: string;
  monthlyPrice: number;
  status: string;
  isPaid?: boolean;
  tierOverride?: TierOverrideValue | null;
  tierOverrideRaw?: string | null;
  tierOverrideExpired?: boolean;
  tierOverrideReason?: string;
  tierOverrideExpiresAt?: string | null;
  monthlyCredits: number;
  baseMonthlyCredits?: number;
  creditsUsed: number;
  addonCredits: number;
  remaining: number;
}

interface OverrideSnapshot {
  tier: string | null;
  reason: string;
  expiresAt: string | null;
}

interface AuditEntry {
  id: string;
  actorId?: string;
  actor_id: string;
  actorName?: string;
  actorEmail?: string;
  createdAt?: string;
  created_at: string;
  before?: OverrideSnapshot;
  after?: OverrideSnapshot;
  before_value?: Record<string, unknown> | null;
  after_value?: Record<string, unknown> | null;
}

function getTierMeta(tierId: string | null | undefined) {
  if (!tierId) return null;
  return TIER_OVERRIDE_OPTIONS.find((t) => t.id === tierId) || null;
}

function formatPaidLabel(customer?: AdminBillingCustomerSummary | null): string {
  if (!customer) return 'Free / Unpaid';
  if (customer.status === 'owner') return 'Owner';
  if (customer.isPaid && customer.status === 'active') {
    const meta = getTierMeta(customer.paidPlanId || customer.planId);
    const name = customer.paidPlanName || customer.planName || meta?.name || 'Paid';
    const price = customer.monthlyPrice > 0 ? `$${customer.monthlyPrice}` : meta?.priceLabel || '';
    return price ? `Paid · ${name} (${price})` : `Paid · ${name}`;
  }
  return 'Free / Unpaid';
}

function normalizeAuditSnap(
  normalized?: OverrideSnapshot,
  raw?: Record<string, unknown> | null
): OverrideSnapshot {
  if (normalized) return normalized;
  if (!raw || typeof raw !== 'object') return { tier: null, reason: '', expiresAt: null };
  const tier = raw.tier ?? raw.tier_override ?? null;
  const reason = raw.reason ?? raw.tier_override_reason ?? '';
  const expiresAt = raw.expiresAt ?? raw.tier_override_expires_at ?? null;
  return {
    tier: tier ? String(tier) : null,
    reason: String(reason || ''),
    expiresAt: expiresAt ? String(expiresAt) : null,
  };
}

function formatAuditTier(tier: string | null): string {
  if (!tier) return 'None (Paid)';
  const meta = getTierMeta(tier);
  return meta ? `${meta.name} (${meta.priceLabel})` : tier;
}

function formatAuditTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatExpiryShort(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })} UTC`;
}

export function TierPaidVsOverrideBadges({
  customer,
  compact = false,
}: {
  customer?: AdminBillingCustomerSummary | null;
  compact?: boolean;
}) {
  const overrideMeta = getTierMeta(customer?.tierOverride);
  const expiredMeta = customer?.tierOverrideExpired ? getTierMeta(customer?.tierOverrideRaw) : null;
  const isOwner = customer?.status === 'owner';
  const isPaid = Boolean(customer?.isPaid && customer?.status === 'active');

  return (
    <div className={`flex flex-wrap items-center gap-1 ${compact ? '' : 'gap-1.5'}`}>
      <span
        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide whitespace-nowrap ${
          isOwner
            ? 'bg-[var(--bg-fill)] text-[var(--text-secondary)] border border-[var(--divider)]'
            : isPaid
            ? 'pill-ok'
            : 'pill-neutral'
        }`}
      >
        {formatPaidLabel(customer)}
      </span>
      {overrideMeta ? (
        <span
          className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide whitespace-nowrap bg-amber-500/18 text-amber-700 dark:text-amber-300 border border-amber-500/35"
          title={
            customer?.tierOverrideExpiresAt
              ? `Expires ${formatExpiryShort(customer.tierOverrideExpiresAt)}`
              : 'No expiration'
          }
        >
          Override · {overrideMeta.shortLabel}
        </span>
      ) : expiredMeta ? (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap bg-rose-500/12 text-rose-600 dark:text-rose-300 border border-rose-500/25">
          Expired · {expiredMeta.name}
        </span>
      ) : null}
    </div>
  );
}

export function TierOverrideInlineCell({
  userId,
  userName,
  customer,
  onSaved,
  onToast,
}: {
  userId: string;
  userName: string;
  customer?: AdminBillingCustomerSummary | null;
  onSaved: () => Promise<void> | void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const currentTier = customer?.tierOverride || '';
  const [draftOverride, setDraftOverride] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const draftTier = draftOverride !== null ? draftOverride : currentTier;
  const isDirty = draftOverride !== null && draftOverride !== currentTier;

  const saveTier = async (nextTier: string) => {
    setSaving(true);
    try {
      const payload = {
        tier: nextTier || null,
        reason: nextTier ? customer?.tierOverrideReason || 'Admin table override' : '',
        expiresAt: nextTier ? customer?.tierOverrideExpiresAt || null : null,
      };
      const res = await fetch(`/api/billing/admin/tier-override/${encodeURIComponent(userId)}`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save override.');
      const nextMeta = getTierMeta(nextTier);
      setDraftOverride(null);
      onToast(
        nextMeta ? 'Tier Override Saved' : 'Tier Override Cleared',
        nextMeta
          ? `${userName} now has ${nextMeta.shortLabel} access (billing unchanged).`
          : `${userName} reverted to paid plan access.`,
        'success'
      );
      await onSaved();
    } catch (err) {
      onToast('Override Failed', err instanceof Error ? err.message : 'Could not save override.', 'danger');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="flex flex-col gap-1.5 min-w-[185px]"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1.5">
        <select
          aria-label={`Tier override for ${userName}`}
          className="glass-input !w-auto !min-w-[140px] !py-1 !px-2 !text-[12px] font-semibold !rounded-full"
          value={draftTier}
          disabled={saving}
          onChange={(e) => setDraftOverride(e.target.value)}
        >
          <option value="">Clear / Use Paid</option>
          {TIER_OVERRIDE_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.shortLabel}
            </option>
          ))}
        </select>
        {isDirty ? (
          <>
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveTier(draftTier)}
              className="primary-glass-btn rounded-full px-2.5 py-1 text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
              title="Save tier override"
            >
              {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
              Save
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setDraftOverride(null)}
              className="glass-btn rounded-full p-1 cursor-pointer shrink-0"
              title="Cancel change"
              aria-label={`Cancel tier override change for ${userName}`}
            >
              <X className="w-3 h-3" />
            </button>
          </>
        ) : currentTier ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveTier('')}
            className="glass-btn rounded-full px-2 py-1 text-[11px] font-semibold text-[var(--text-muted)] hover:text-rose-500 cursor-pointer shrink-0"
            title="Clear override and revert to paid tier"
          >
            Clear
          </button>
        ) : null}
      </div>
      <TierPaidVsOverrideBadges customer={customer} compact />
      {customer?.tierOverride && customer.tierOverrideExpiresAt ? (
        <span className="text-[11px] text-[var(--text-muted)]">
          Expires {formatExpiryShort(customer.tierOverrideExpiresAt)}
        </span>
      ) : null}
    </div>
  );
}

export function AdminTierOverride({
  userId,
  userName,
  customer,
  onSaved,
  onToast,
}: {
  userId: string;
  userName?: string;
  customer?: AdminBillingCustomerSummary | null;
  onSaved?: () => Promise<void> | void;
  onToast?: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [tier, setTier] = useState('');
  const [reason, setReason] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [loadedBilling, setLoadedBilling] = useState<{
    paidPlanId: string;
    planId: string;
    isPaid: boolean;
    status: string;
    tierOverride: TierOverrideValue | null;
    tierOverrideExpiresAt: string | null;
    monthlyCredits: number;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const res = await fetch(`/api/billing/admin/tier-override/${encodeURIComponent(userId)}`, {
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load tier override.');
      setTier(data.billing.tierOverride || '');
      setReason(data.billing.tierOverrideReason || '');
      setExpiresAt(
        data.billing.tierOverrideExpiresAt
          ? new Date(data.billing.tierOverrideExpiresAt).toISOString().slice(0, 16)
          : ''
      );
      setLoadedBilling({
        paidPlanId: data.billing.paidPlanId,
        planId: data.billing.planId,
        isPaid: Boolean(data.billing.isPaid),
        status: data.billing.status,
        tierOverride: data.billing.tierOverride || null,
        tierOverrideExpiresAt: data.billing.tierOverrideExpiresAt || null,
        monthlyCredits: Number(data.billing.monthlyCredits || 0),
      });
      setAudit(Array.isArray(data.audit) ? data.audit : []);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not load tier override.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    let active = true;
    fetch(`/api/billing/admin/tier-override/${encodeURIComponent(userId)}`, {
      credentials: 'include',
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not load tier override.');
        return data;
      })
      .then((data) => {
        if (!active) return;
        setTier(data.billing.tierOverride || '');
        setReason(data.billing.tierOverrideReason || '');
        setExpiresAt(
          data.billing.tierOverrideExpiresAt
            ? new Date(data.billing.tierOverrideExpiresAt).toISOString().slice(0, 16)
            : ''
        );
        setLoadedBilling({
          paidPlanId: data.billing.paidPlanId,
          planId: data.billing.planId,
          isPaid: Boolean(data.billing.isPaid),
          status: data.billing.status,
          tierOverride: data.billing.tierOverride || null,
          tierOverrideExpiresAt: data.billing.tierOverrideExpiresAt || null,
          monthlyCredits: Number(data.billing.monthlyCredits || 0),
        });
        setAudit(Array.isArray(data.audit) ? data.audit : []);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMessage(err instanceof Error ? err.message : 'Could not load tier override.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const badgeSummary: AdminBillingCustomerSummary | null = loadedBilling
    ? {
        userId,
        name: userName || '',
        email: '',
        role: customer?.role || '',
        agencyName: customer?.agencyName || '',
        planId: loadedBilling.paidPlanId,
        planName: getTierMeta(loadedBilling.paidPlanId)?.name || loadedBilling.paidPlanId,
        paidPlanId: loadedBilling.paidPlanId,
        paidPlanName:
          customer?.status === 'owner'
            ? 'Owner'
            : loadedBilling.isPaid
            ? getTierMeta(loadedBilling.paidPlanId)?.name || loadedBilling.paidPlanId
            : 'Free',
        monthlyPrice:
          loadedBilling.isPaid
            ? getTierMeta(loadedBilling.paidPlanId)?.price || 0
            : 0,
        status: customer?.status === 'owner' ? 'owner' : loadedBilling.isPaid ? 'active' : 'unpaid',
        isPaid: loadedBilling.isPaid,
        tierOverride: loadedBilling.tierOverride,
        tierOverrideExpiresAt: loadedBilling.tierOverrideExpiresAt,
        monthlyCredits: loadedBilling.monthlyCredits,
        creditsUsed: customer?.creditsUsed || 0,
        addonCredits: customer?.addonCredits || 0,
        remaining: customer?.remaining || 0,
      }
    : customer || null;

  const saveOverride = async (overrideTierValue: string) => {
    setBusy(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const res = await fetch(`/api/billing/admin/tier-override/${encodeURIComponent(userId)}`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tier: overrideTierValue || null,
          reason: overrideTierValue ? reason : '',
          expiresAt: overrideTierValue && expiresAt ? new Date(`${expiresAt}Z`).toISOString() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save tier override.');
      const nextMeta = getTierMeta(overrideTierValue);
      const msg = nextMeta
        ? `Saved ${nextMeta.shortLabel} override. Paid billing unchanged.`
        : 'Override cleared. Reverted to paid subscription tier.';
      setStatusMessage(msg);
      onToast?.(
        nextMeta ? 'Tier Override Saved' : 'Tier Override Cleared',
        userName ? `${userName}: ${msg}` : msg,
        'success'
      );
      await load();
      await onSaved?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save tier override.';
      setErrorMessage(msg);
      onToast?.('Override Failed', msg, 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="glass-subtle rounded-2xl p-4 flex flex-col gap-3 border border-[var(--glass-border)]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[13.5px] font-bold flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 text-amber-500" />
            Subscription Tier Master Override
          </h3>
          <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
            Grants tier features &amp; monthly credits immediately without altering Stripe or Whop billing.
          </p>
        </div>
        <TierPaidVsOverrideBadges customer={badgeSummary} />
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-[12px] text-[var(--text-muted)] py-1">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading override settings…
        </div>
      ) : null}

      {errorMessage ? (
        <p role="alert" className="text-[12px] font-medium text-rose-500 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
          {errorMessage}
        </p>
      ) : null}

      {statusMessage ? (
        <p role="status" className="text-[12px] font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3 py-2">
          {statusMessage}
        </p>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="sm:col-span-2">
          <label className="block text-[11.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
            Override Tier
          </label>
          <select
            aria-label="Subscription tier override"
            className="glass-input !py-2 !text-[13px] font-semibold"
            value={tier}
            onChange={(e) => setTier(e.target.value)}
            disabled={busy}
          >
            <option value="">None / clear — use paid tier</option>
            {TIER_OVERRIDE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.optionLabel}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
            Reason (optional)
          </label>
          <input
            className="glass-input !py-1.5 !text-[12.5px]"
            aria-label="Override reason"
            placeholder="VIP comp, beta tester, support credit…"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={busy}
          />
        </div>

        <div>
          <label className="block text-[11.5px] font-bold uppercase text-[var(--text-muted)] mb-1">
            Expiry (UTC, optional)
          </label>
          <input
            className="glass-input !py-1.5 !text-[12.5px]"
            type="datetime-local"
            aria-label="Override expiry UTC"
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
            disabled={busy}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="primary-glass-btn rounded-full px-4 py-1.5 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          disabled={busy || loading}
          onClick={() => void saveOverride(tier)}
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
          Save Tier Override
        </button>
        {loadedBilling?.tierOverride ? (
          <button
            type="button"
            className="glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold text-rose-500 cursor-pointer disabled:opacity-50"
            disabled={busy || loading}
            onClick={() => void saveOverride('')}
          >
            Clear Override
          </button>
        ) : null}
      </div>

      <details className="pt-1 border-t border-[var(--divider)]" open={audit.length > 0}>
        <summary className="text-[12px] font-semibold text-[var(--text-secondary)] cursor-pointer select-none inline-flex items-center gap-1.5 py-1">
          <History className="w-3.5 h-3.5" />
          Override Audit History ({audit.length})
        </summary>
        {audit.length === 0 ? (
          <p className="text-[12px] text-[var(--text-muted)] py-1.5">No override changes recorded yet.</p>
        ) : (
          <div className="mt-1.5 space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {audit.map((entry) => {
              const before = normalizeAuditSnap(entry.before, entry.before_value);
              const after = normalizeAuditSnap(entry.after, entry.after_value);
              const actor = entry.actorName || entry.actorEmail || entry.actorId || entry.actor_id;
              const ts = entry.createdAt || entry.created_at;
              return (
                <div
                  key={entry.id}
                  className="rounded-xl bg-black/5 dark:bg-white/5 px-3 py-2 text-[11.5px] leading-snug"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-bold">
                      {formatAuditTier(before.tier)} → {formatAuditTier(after.tier)}
                    </span>
                    <span className="text-[var(--text-muted)]">{formatAuditTimestamp(ts)}</span>
                  </div>
                  <div className="text-[var(--text-secondary)] mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5">
                    <span>By: {actor}</span>
                    {after.reason ? <span>· Reason: {after.reason}</span> : null}
                    {after.expiresAt ? <span>· Expires: {formatExpiryShort(after.expiresAt)}</span> : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </details>
    </section>
  );
}
