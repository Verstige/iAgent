import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Download,
  History,
  Link2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  affiliatesApi,
  formatCents,
  type AdminAffiliateMemberDetailPayload,
  type AdminAffiliateOverviewPayload,
  type AffiliateAuditLogRow,
  type AffiliatePayoutMethod,
  type AffiliateTaxStatus,
  type AffiliateTier,
} from '../services/affiliatesApi';
import { EmptyState, GlassCard, ListGroup, SegmentedControl, Sheet } from './GlassUI';

function badgeClass(status: string): string {
  switch (status) {
    case 'active':
    case 'active_paid':
    case 'available':
    case 'paid':
    case 'recorded':
    case 'verified':
    case 'processed':
      return 'pill-ok';
    case 'pending':
    case 'held':
    case 'signed_up':
    case 'preferred':
      return 'pill-depends';
    case 'suspended':
    case 'refunded':
    case 'reversed':
    case 'clawed_back':
    case 'blocked_self_referral':
    case 'voided':
    case 'failed':
    case 'disputed':
      return 'pill-decline';
    default:
      return 'pill-neutral';
  }
}

export function AdminAffiliatesPanel({
  onToast,
  initialOverview,
}: {
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
  initialOverview?: AdminAffiliateOverviewPayload | null;
}) {
  const [overview, setOverview] = useState<AdminAffiliateOverviewPayload | null>(initialOverview || null);
  const [auditLogs, setAuditLogs] = useState<AffiliateAuditLogRow[]>([]);
  const [loading, setLoading] = useState(!initialOverview);
  const [panelTab, setPanelTab] = useState<'members' | 'audit'>('members');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [syncingWhop, setSyncingWhop] = useState(false);

  // Member detail drawer
  const [detail, setDetail] = useState<AdminAffiliateMemberDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Edit member form
  const [editRate, setEditRate] = useState('20');
  const [editTier, setEditTier] = useState<AffiliateTier>('standard');
  const [editWhopUsername, setEditWhopUsername] = useState('');
  const [editWhopUrl, setEditWhopUrl] = useState('');
  const [editTax, setEditTax] = useState<AffiliateTaxStatus>('not_submitted');
  const [editAffiliateOnly, setEditAffiliateOnly] = useState(false);
  const [editNotes, setEditNotes] = useState('');
  const [editReason, setEditReason] = useState('');
  const [savingMember, setSavingMember] = useState(false);

  // Manual attribution form
  const [attrReferredId, setAttrReferredId] = useState('');
  const [attrReason, setAttrReason] = useState('');

  // Manual commission form
  const [commAmountUsd, setCommAmountUsd] = useState('');
  const [commStatus, setCommStatus] = useState<'pending' | 'available' | 'held'>('available');
  const [commReason, setCommReason] = useState('');

  // Manual payout modal
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [payAmountUsd, setPayAmountUsd] = useState('');
  const [payMethod, setPayMethod] = useState<AffiliatePayoutMethod>('crypto_usdc_base');
  const [payNetwork, setPayNetwork] = useState('Base');
  const [payAsset, setPayAsset] = useState('USDC');
  const [payAssetAmount, setPayAssetAmount] = useState('');
  const [payFeeUsd, setPayFeeUsd] = useState('0');
  const [payTxRef, setPayTxRef] = useState('');
  const [payStatus, setPayStatus] = useState<'recorded' | 'paid' | 'pending' | 'held'>('recorded');
  const [payNotes, setPayNotes] = useState('');
  const [paySelectedCommIds, setPaySelectedCommIds] = useState<string[]>([]);

  // Suspend dialog
  const [suspendReason, setSuspendReason] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, logs] = await Promise.all([
        affiliatesApi.adminOverview({ search: search.trim() || undefined, status: statusFilter }),
        affiliatesApi.adminAuditLogs({ action: auditActionFilter || undefined }),
      ]);
      setOverview(ov);
      setAuditLogs(logs.logs);
    } catch (err) {
      onToast('Affiliate load failed', err instanceof Error ? err.message : 'Error', 'danger');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, auditActionFilter, onToast]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      loadOverview();
    }, 150);
    return () => window.clearTimeout(t);
  }, [loadOverview]);

  const openMember = async (userId: string) => {
    setDetailLoading(true);
    try {
      const d = await affiliatesApi.adminMemberDetail(userId);
      setDetail(d);
      setEditRate(String(d.profile.commissionRate));
      setEditTier(d.profile.tier);
      setEditWhopUsername(d.profile.whopUsername);
      setEditWhopUrl(d.profile.whopReferralUrl);
      setEditTax(d.profile.taxFormStatus);
      setEditAffiliateOnly(d.user.affiliateOnly);
      setEditNotes(d.profile.adminNotes);
      setEditReason('');
      setSuspendReason(d.profile.suspendReason || '');
      const iagentAvail = d.commissions
        .filter((c) => c.status === 'available' && c.payoutOwner === 'iagent')
        .map((c) => c.id);
      setPaySelectedCommIds(iagentAvail);
      const availSum = d.commissions
        .filter((c) => iagentAvail.includes(c.id))
        .reduce((s, c) => s + c.amountCents, 0);
      setPayAmountUsd(availSum > 0 ? (availSum / 100).toFixed(2) : '');
      setPayAssetAmount(availSum > 0 ? (availSum / 100).toFixed(2) : '');
    } catch (err) {
      onToast('Could not open member', err instanceof Error ? err.message : 'Error', 'danger');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSaveMember = async (override?: { status?: 'active' | 'suspended'; reason?: string; commissionRate?: number; tier?: AffiliateTier }) => {
    if (!detail) return;
    setSavingMember(true);
    try {
      const nextRate = override?.commissionRate ?? (Number(editRate) || 20);
      const nextTier = override?.tier ?? editTier;
      await affiliatesApi.adminUpdateMember(detail.user.id, {
        commissionRate: nextRate,
        tier: nextTier,
        status: override?.status,
        suspendReason: override?.status === 'suspended' ? suspendReason || override.reason : undefined,
        whopUsername: editWhopUsername,
        whopReferralUrl: editWhopUrl,
        taxFormStatus: editTax,
        affiliateOnly: editAffiliateOnly,
        adminNotes: editNotes,
        reason: override?.reason || editReason || 'Admin updated affiliate member',
      });
      onToast('Member saved', 'Change logged to audit trail.', 'success');
      await Promise.all([openMember(detail.user.id), loadOverview()]);
    } catch (err) {
      onToast('Save failed', err instanceof Error ? err.message : 'Error', 'danger');
    } finally {
      setSavingMember(false);
    }
  };

  const handleAttribute = async (referredUserId: string, affiliateUserId?: string, reason?: string) => {
    if (!detail || !referredUserId) return;
    try {
      await affiliatesApi.adminAttributeReferral({
        referredUserId,
        affiliateUserId,
        reason: reason || attrReason || (affiliateUserId ? 'Manual attribution by admin' : 'Manual unassign by admin'),
      });
      setAttrReferredId('');
      setAttrReason('');
      onToast(affiliateUserId ? 'Referral attributed' : 'Referral unassigned', 'Audit log updated.', 'success');
      await Promise.all([openMember(detail.user.id), loadOverview()]);
    } catch (err) {
      onToast('Attribution failed', err instanceof Error ? err.message : 'Error', 'danger');
    }
  };

  const handleCommissionAction = async (
    commissionId: string,
    action: 'approve' | 'hold' | 'release' | 'void' | 'clawback'
  ) => {
    if (!detail) return;
    const reason = window.prompt(`Reason for "${action}" (logged in audit trail):`, '') ?? null;
    if (reason === null) return;
    try {
      const res = await affiliatesApi.adminCommissionAction(commissionId, { action, reason });
      onToast(
        res.recoveryCreated ? 'Clawback recovery recorded' : `Commission ${action}d`,
        'Audit log updated.',
        'success'
      );
      await Promise.all([openMember(detail.user.id), loadOverview()]);
    } catch (err) {
      onToast('Action failed', err instanceof Error ? err.message : 'Error', 'danger');
    }
  };

  const handleCreateManualCommission = async () => {
    if (!detail) return;
    const cents = Math.round((Number(commAmountUsd) || 0) * 100);
    if (!cents) {
      onToast('Enter a non-zero amount', 'Use negative USD for a manual clawback.', 'warning');
      return;
    }
    try {
      await affiliatesApi.adminCreateCommission({
        affiliateUserId: detail.user.id,
        amountCents: cents,
        status: commStatus,
        reason: commReason.trim() || 'Manual support adjustment',
      });
      setCommAmountUsd('');
      setCommReason('');
      onToast('Manual commission added', 'Audit log updated.', 'success');
      await Promise.all([openMember(detail.user.id), loadOverview()]);
    } catch (err) {
      onToast('Failed', err instanceof Error ? err.message : 'Error', 'danger');
    }
  };

  const handleRecordPayout = async () => {
    if (!detail) return;
    const amountCents = Math.round((Number(payAmountUsd) || 0) * 100);
    if (amountCents <= 0) {
      onToast('Enter a positive payout amount', undefined, 'warning');
      return;
    }
    try {
      await affiliatesApi.adminRecordPayout({
        affiliateUserId: detail.user.id,
        amountCents,
        method: payMethod,
        network: payNetwork,
        assetSymbol: payAsset,
        assetAmount: payAssetAmount,
        feeCents: Math.round((Number(payFeeUsd) || 0) * 100),
        txHashOrRef: payTxRef,
        status: payStatus,
        notes: payNotes,
        commissionIds: paySelectedCommIds,
        reason: payNotes || `Recorded ${payMethod} payout`,
      });
      setPayoutOpen(false);
      setPayTxRef('');
      setPayNotes('');
      onToast('Payout recorded', 'Commission balances & audit log updated.', 'success');
      await Promise.all([openMember(detail.user.id), loadOverview()]);
    } catch (err) {
      onToast('Payout blocked', err instanceof Error ? err.message : 'Error', 'danger');
    }
  };

  const handleSyncWhop = async () => {
    setSyncingWhop(true);
    try {
      const res = await affiliatesApi.adminSyncWhop();
      if (!res.configured) {
        onToast('Whop API config missing', res.message, 'warning');
      } else if (!res.ok) {
        onToast('Whop sync error', res.message, 'danger');
      } else {
        onToast('Whop synced', `${res.affiliates?.length || 0} affiliate record(s) fetched.`, 'success');
      }
      loadOverview();
    } catch (err) {
      onToast('Sync failed', err instanceof Error ? err.message : 'Error', 'danger');
    } finally {
      setSyncingWhop(false);
    }
  };

  const whopStatus = overview?.whopStatus;

  return (
    <div className="flex flex-col gap-5">
      {/* Whop & Webhook Health Banner */}
      {whopStatus ? (
        <GlassCard className="p-4 sm:p-5 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13.5px] font-semibold flex items-center gap-2 flex-wrap">
                <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
                Whop Integration &amp; Webhook Safety
                <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-medium ${whopStatus.apiConfigured && whopStatus.webhookSecretConfigured ? 'pill-ok' : 'pill-depends'}`}>
                  {whopStatus.apiConfigured && whopStatus.webhookSecretConfigured ? 'Live' : 'Needs env config'}
                </span>
              </p>
              <p className="text-[12px] text-[var(--text-muted)] mt-1">
                Stripe &amp; Whop webhooks enforce durable idempotency, HMAC signature verification, and refund/dispute reconciliation.
                {whopStatus.missing.length > 0 ? ` Missing: ${whopStatus.missing.join(', ')}.` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleSyncWhop}
                disabled={syncingWhop}
                className="glass-btn rounded-full px-3.5 h-9 text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingWhop ? 'animate-spin' : ''}`} />
                Sync Whop
              </button>
              <a
                href={affiliatesApi.exportUrl('commissions', true)}
                className="glass-btn rounded-full px-3.5 h-9 text-[12px] font-medium inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> CSV (iAgent payout)
              </a>
            </div>
          </div>

          {overview?.webhookSummary?.length ? (
            <div className="flex flex-wrap gap-1.5 border-t border-[var(--divider)] pt-3">
              {overview.webhookSummary.slice(0, 8).map((w, i) => (
                <span key={i} className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${badgeClass(w.status)}`}>
                  {w.provider} · {w.event_type || 'event'} · {w.status} ({w.cnt})
                </span>
              ))}
            </div>
          ) : null}
        </GlassCard>
      ) : null}

      {/* Summary KPIs */}
      {overview ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <GlassCard className="p-4">
            <p className="text-[12px] font-medium text-[var(--text-muted)]">Affiliates</p>
            <p className="text-2xl font-bold tabular-nums mt-1">{overview.totals.membersCount}</p>
            <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">{overview.totals.suspendedCount} suspended</p>
          </GlassCard>
          <GlassCard className="p-4">
            <p className="text-[12px] font-medium text-[var(--text-muted)]">Total Referrals</p>
            <p className="text-2xl font-bold tabular-nums mt-1">{overview.totals.totalReferrals}</p>
            <p className="text-[11.5px] text-[var(--status-ok)] font-medium mt-0.5">{overview.totals.activePaidReferrals} active paid</p>
          </GlassCard>
          <GlassCard className="p-4">
            <p className="text-[12px] font-medium text-[var(--text-muted)]">Flagged Fraud</p>
            <p className="text-2xl font-bold tabular-nums mt-1 text-[var(--status-warn)]">{overview.totals.flaggedReferrals}</p>
            <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">Self-ref / shared IP</p>
          </GlassCard>
          <GlassCard className="p-4">
            <p className="text-[12px] font-medium text-[var(--text-muted)]">Pending / Available</p>
            <p className="text-xl font-bold tabular-nums mt-1">{formatCents(overview.totals.pendingCents)}</p>
            <p className="text-[11.5px] text-[var(--status-ok)] font-medium mt-0.5 tabular-nums">Avail: {formatCents(overview.totals.availableCents)}</p>
          </GlassCard>
          <GlassCard className="p-4 col-span-2 lg:col-span-1">
            <p className="text-[12px] font-medium text-[var(--text-muted)]">Recorded Payouts</p>
            <p className="text-2xl font-bold tabular-nums mt-1">{formatCents(overview.totals.paidCents)}</p>
          </GlassCard>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl<'members' | 'audit'>
          value={panelTab}
          onChange={setPanelTab}
          options={[
            { value: 'members', label: 'Members', badge: overview?.members.length || 0 },
            { value: 'audit', label: 'Audit Log', badge: auditLogs.length },
          ]}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {(['members', 'commissions', 'payouts', 'audit'] as const).map((kind) => (
            <a
              key={kind}
              href={affiliatesApi.exportUrl(kind)}
              className="glass-btn rounded-full px-3 h-8 text-[12px] font-medium inline-flex items-center gap-1 capitalize"
            >
              <Download className="w-3 h-3" /> {kind}
            </a>
          ))}
        </div>
      </div>

      {/* MEMBERS LIST */}
      {panelTab === 'members' ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                className="glass-input pl-9"
                placeholder="Search affiliate name, email, code, Whop username, agency…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              className="glass-input sm:w-[190px]"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All affiliates</option>
              <option value="active">Active</option>
              <option value="preferred">Preferred (25%)</option>
              <option value="suspended">Suspended</option>
              <option value="flagged">Has fraud flags</option>
            </select>
          </div>

          <GlassCard className="overflow-hidden">
            {loading && !overview ? (
              <div className="p-8 text-center text-[13px] text-[var(--text-muted)]">Loading affiliate members…</div>
            ) : !overview || overview.members.length === 0 ? (
              <EmptyState title="No affiliates match" description="Adjust your search or filter." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead>
                    <tr className="border-b border-[var(--divider)] text-[12px] font-medium text-[var(--text-muted)]">
                      <th className="py-3 px-4">Member</th>
                      <th className="py-3 px-3">Code / Whop</th>
                      <th className="py-3 px-3">Rate / Tier</th>
                      <th className="py-3 px-3">Referrals</th>
                      <th className="py-3 px-3 text-right">Pending / Avail</th>
                      <th className="py-3 px-3 text-right">Paid</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--divider)]">
                    {overview.members.map((m) => (
                      <tr
                        key={m.userId}
                        onClick={() => openMember(m.userId)}
                        className="hover:bg-[var(--bg-fill)] cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-4">
                          <p className="font-semibold flex items-center gap-1.5 flex-wrap">
                            {m.name}
                            {m.affiliateOnly ? (
                              <span className="pill-depends rounded-full px-1.5 py-0.5 text-[11px] font-medium">
                                Aff-only
                              </span>
                            ) : null}
                            {m.flaggedReferrals > 0 ? (
                              <span className="pill-decline rounded-full px-1.5 py-0.5 text-[11px] font-medium inline-flex items-center gap-0.5">
                                <AlertTriangle className="w-2.5 h-2.5" /> {m.flaggedReferrals}
                              </span>
                            ) : null}
                          </p>
                          <p className="text-[12px] text-[var(--text-muted)]">{m.email}</p>
                        </td>
                        <td className="py-3 px-3">
                          <p className="font-mono text-[12px] font-semibold">{m.referralCode || '—'}</p>
                          <p className="text-[11.5px] text-[var(--text-muted)]">
                            {m.whopUsername ? `Whop: @${m.whopUsername}` : 'No Whop handle'}
                          </p>
                        </td>
                        <td className="py-3 px-3 tabular-nums">
                          <span className="font-bold">{m.commissionRate}%</span>
                          <span className="ml-1.5 text-[11.5px] text-[var(--text-muted)] capitalize">{m.tier}</span>
                        </td>
                        <td className="py-3 px-3 tabular-nums">
                          <span className="font-semibold">{m.activePaidReferrals}</span>
                          <span className="text-[var(--text-muted)]"> / {m.totalReferrals} ({m.clicks} clicks)</span>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums">
                          <p className="text-[var(--status-warn)] font-medium">{formatCents(m.balances.pendingCents)}</p>
                          <p className="text-[var(--status-ok)] font-semibold">{formatCents(m.balances.availableCents)}</p>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums font-semibold">
                          {formatCents(m.balances.paidCents)}
                        </td>
                        <td className="py-3 px-4">
                          <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium capitalize ${badgeClass(m.status)}`}>
                            {m.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>
        </div>
      ) : null}

      {/* AUDIT LOG */}
      {panelTab === 'audit' ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <select
              className="glass-input sm:w-[260px]"
              value={auditActionFilter}
              onChange={(e) => setAuditActionFilter(e.target.value)}
            >
              <option value="">All admin actions</option>
              <option value="commission_rate_updated">Commission rate updated</option>
              <option value="affiliate_suspended">Affiliate suspended</option>
              <option value="affiliate_reactivated">Affiliate reactivated</option>
              <option value="referral_attributed">Referral attributed</option>
              <option value="referral_reassigned">Referral reassigned</option>
              <option value="referral_unassigned">Referral unassigned</option>
              <option value="commission_approve">Commission approved</option>
              <option value="commission_hold">Commission held</option>
              <option value="commission_void">Commission voided</option>
              <option value="commission_clawback">Commission clawed back</option>
              <option value="commission_clawback_after_payout">Post-payout clawback</option>
              <option value="payout_recorded">Payout recorded</option>
              <option value="csv_exported">CSV exported</option>
            </select>
            <button
              type="button"
              onClick={loadOverview}
              className="glass-btn rounded-full px-4 h-10 text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh log
            </button>
          </div>

          {auditLogs.length === 0 ? (
            <EmptyState icon={<History className="w-7 h-7" />} title="No audit events yet" description="Every admin affiliate action is permanently logged here." />
          ) : (
            <ListGroup>
              {auditLogs.map((log) => (
                <div key={log.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-[12.5px]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="pill-neutral rounded-full px-2 py-0.5 text-[11.5px] font-mono font-semibold">
                        {log.action}
                      </span>
                      <span className="font-medium text-[var(--text-primary)]">{log.actor_email || log.actor_user_id}</span>
                      {log.entity_id ? (
                        <span className="text-[var(--text-muted)] font-mono text-[11.5px]">({log.entity_id})</span>
                      ) : null}
                    </div>
                    {log.reason ? <p className="text-[var(--text-secondary)] mt-1">{log.reason}</p> : null}
                  </div>
                  <span className="text-[11.5px] text-[var(--text-muted)] tabular-nums shrink-0">
                    {new Date(log.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </ListGroup>
          )}
        </div>
      ) : null}

      {/* MEMBER DETAIL DRAWER */}
      {detail || detailLoading ? (
        <div className="fixed inset-0 z-[95] flex justify-end">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setDetail(null)} />
          <div className="relative z-10 w-full max-w-[640px] h-full glass-elevated border-l border-[var(--glass-border)] p-5 sm:p-6 overflow-y-auto flex flex-col gap-5 animate-in">
            {detailLoading && !detail ? (
              <div className="py-12 text-center text-[13px] text-[var(--text-muted)]">Loading member detail…</div>
            ) : detail ? (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-xl font-bold flex items-center gap-2 flex-wrap">
                      {detail.user.name}
                      <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium capitalize ${badgeClass(detail.profile.status)}`}>
                        {detail.profile.status}
                      </span>
                    </h2>
                    <p className="text-[12.5px] text-[var(--text-muted)] truncate">
                      {detail.user.email} · Code <span className="font-mono font-semibold">{detail.profile.referralCode}</span>
                    </p>
                  </div>
                  <button type="button" onClick={() => setDetail(null)} className="glass-btn rounded-full p-2 cursor-pointer shrink-0">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Balance Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="glass-subtle rounded-2xl p-3">
                    <p className="text-[11.5px] text-[var(--text-muted)]">Pending</p>
                    <p className="text-[16px] font-bold tabular-nums text-[var(--status-warn)]">{formatCents(detail.balances.pendingCents)}</p>
                  </div>
                  <div className="glass-subtle rounded-2xl p-3">
                    <p className="text-[11.5px] text-[var(--text-muted)]">Available</p>
                    <p className="text-[16px] font-bold tabular-nums text-[var(--status-ok)]">{formatCents(detail.balances.availableCents)}</p>
                    <p className="text-[11px] text-[var(--text-muted)] tabular-nums">iAgent: {formatCents(detail.balances.iagentAvailableCents)}</p>
                  </div>
                  <div className="glass-subtle rounded-2xl p-3">
                    <p className="text-[11.5px] text-[var(--text-muted)]">Paid Out</p>
                    <p className="text-[16px] font-bold tabular-nums">{formatCents(detail.balances.paidCents)}</p>
                  </div>
                  <div className="glass-subtle rounded-2xl p-3">
                    <p className="text-[11.5px] text-[var(--text-muted)]">Recovery/Rev</p>
                    <p className="text-[16px] font-bold tabular-nums text-[var(--status-danger)]">{formatCents(detail.balances.recoveryCents + detail.balances.reversedCents)}</p>
                  </div>
                </div>

                {/* Profile & Rate Editor */}
                <div className="glass-subtle rounded-2xl p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[13.5px] font-bold">Commission &amp; Profile Controls</h3>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditRate('20');
                          setEditTier('standard');
                        }}
                        className="glass-btn rounded-full px-2.5 py-1 text-[11.5px] font-medium cursor-pointer"
                      >
                        20% Standard
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditRate('25');
                          setEditTier('preferred');
                        }}
                        className="glass-btn rounded-full px-2.5 py-1 text-[11.5px] font-medium cursor-pointer"
                      >
                        25% Preferred
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11.5px] font-medium text-[var(--text-muted)] mb-1">Rate % (0–50)</label>
                      <input type="number" min="0" max="50" step="0.5" className="glass-input !py-2 !text-[12.5px]" value={editRate} onChange={(e) => setEditRate(e.target.value)} />
                    </div>
                    <div>
                      <label className="block text-[11.5px] font-medium text-[var(--text-muted)] mb-1">Tier</label>
                      <select className="glass-input !py-2 !text-[12.5px]" value={editTier} onChange={(e) => setEditTier(e.target.value as AffiliateTier)}>
                        <option value="standard">Standard</option>
                        <option value="preferred">Preferred</option>
                        <option value="custom">Custom</option>
                      </select>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <label className="block text-[11.5px] font-medium text-[var(--text-muted)] mb-1">Tax Form</label>
                      <select className="glass-input !py-2 !text-[12.5px]" value={editTax} onChange={(e) => setEditTax(e.target.value as AffiliateTaxStatus)}>
                        <option value="not_submitted">Not submitted</option>
                        <option value="pending">Pending review</option>
                        <option value="verified">Verified</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11.5px] font-medium text-[var(--text-muted)] mb-1">Whop Username</label>
                      <input className="glass-input !py-2 !text-[12.5px]" placeholder="whop_handle" value={editWhopUsername} onChange={(e) => setEditWhopUsername(e.target.value)} />
                    </div>
                    <div>
                      <label className="block text-[11.5px] font-medium text-[var(--text-muted)] mb-1">Custom Whop Link Override</label>
                      <input className="glass-input !py-2 !text-[12.5px]" placeholder="https://whop.com/..." value={editWhopUrl} onChange={(e) => setEditWhopUrl(e.target.value)} />
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-[12.5px] font-medium cursor-pointer">
                    <input type="checkbox" checked={editAffiliateOnly} onChange={(e) => setEditAffiliateOnly(e.target.checked)} />
                    Affiliate-only account (opens Affiliates dashboard directly without full CRM access)
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input className="glass-input !py-2 !text-[12.5px]" placeholder="Admin notes (internal)" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
                    <input className="glass-input !py-2 !text-[12.5px]" placeholder="Reason for audit log" value={editReason} onChange={(e) => setEditReason(e.target.value)} />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      disabled={savingMember}
                      onClick={() => handleSaveMember()}
                      className="primary-glass-btn rounded-full px-4 h-9 text-[12.5px] font-medium cursor-pointer disabled:opacity-50"
                    >
                      Save changes
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPayoutOpen(true)}
                        className="glass-btn rounded-full px-3.5 h-9 text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Wallet className="w-3.5 h-3.5" /> Record payout
                      </button>
                      {detail.profile.status === 'active' ? (
                        <button
                          type="button"
                          onClick={() => {
                            const r = window.prompt('Reason for suspending affiliate:', suspendReason || '') ?? null;
                            if (r === null) return;
                            setSuspendReason(r);
                            handleSaveMember({ status: 'suspended', reason: r || 'Suspended by admin' });
                          }}
                          className="rounded-full px-3.5 h-9 text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger)]"
                        >
                          <Ban className="w-3.5 h-3.5" /> Suspend
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSaveMember({ status: 'active', reason: 'Reactivated by admin' })}
                          className="rounded-full px-3.5 h-9 text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] text-[var(--status-ok)]"
                        >
                          <UserCheck className="w-3.5 h-3.5" /> Reactivate
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Manual Referral Attribution */}
                <div className="glass-subtle rounded-2xl p-4 flex flex-col gap-3">
                  <h3 className="text-[13.5px] font-bold flex items-center gap-1.5">
                    <Link2 className="w-4 h-4 text-[var(--accent)]" /> Attributed Referrals ({detail.referrals.length})
                  </h3>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select className="glass-input !py-2 !text-[12.5px] flex-1" value={attrReferredId} onChange={(e) => setAttrReferredId(e.target.value)}>
                      <option value="">Select user to attribute / reassign here…</option>
                      {detail.availableUsersToAttribute.map((u) => (
                        <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!attrReferredId}
                      onClick={() => handleAttribute(attrReferredId, detail.user.id)}
                      className="glass-btn rounded-full px-3.5 h-9 text-[12px] font-semibold cursor-pointer disabled:opacity-40 shrink-0"
                    >
                      Attribute
                    </button>
                  </div>
                  <input className="glass-input !py-1.5 !text-[12px]" placeholder="Attribution reason (audit log)" value={attrReason} onChange={(e) => setAttrReason(e.target.value)} />

                  {detail.referrals.length > 0 ? (
                    <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]">
                      {detail.referrals.map((r) => (
                        <div key={r.id} className="py-2.5 flex items-center justify-between gap-2 text-[12px]">
                          <div className="min-w-0">
                            <p className="font-semibold truncate">
                              {r.referredName}{' '}
                              <span className={`ml-1 rounded-full px-1.5 py-0.5 text-[11px] font-medium ${badgeClass(r.status)}`}>{r.status}</span>
                              {r.fraudFlag ? (
                                <span className="ml-1 pill-decline rounded-full px-1.5 py-0.5 text-[11px] font-medium">{r.fraudFlag}</span>
                              ) : null}
                            </p>
                            <p className="text-[var(--text-muted)] truncate">
                              {r.referredEmail} · {r.planId || 'free'} · {r.provider} · {r.source}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAttribute(r.referredUserId, undefined, 'Removed by admin from member detail')}
                            className="text-[var(--status-danger)] text-[11.5px] font-medium hover:underline cursor-pointer shrink-0"
                          >
                            Unassign
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>

                {/* Commissions Management */}
                <div className="glass-subtle rounded-2xl p-4 flex flex-col gap-3">
                  <h3 className="text-[13.5px] font-bold">Commissions Ledger ({detail.commissions.length})</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      type="number"
                      step="0.01"
                      className="glass-input !py-1.5 !text-[12px] sm:col-span-3"
                      placeholder="USD (+/-)"
                      value={commAmountUsd}
                      onChange={(e) => setCommAmountUsd(e.target.value)}
                    />
                    <select className="glass-input !py-1.5 !text-[12px] sm:col-span-3" value={commStatus} onChange={(e) => setCommStatus(e.target.value as 'pending' | 'available' | 'held')}>
                      <option value="available">Available</option>
                      <option value="pending">Pending</option>
                      <option value="held">Held</option>
                    </select>
                    <input
                      className="glass-input !py-1.5 !text-[12px] sm:col-span-4"
                      placeholder="Reason"
                      value={commReason}
                      onChange={(e) => setCommReason(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={handleCreateManualCommission}
                      className="glass-btn rounded-full h-9 text-[12px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer sm:col-span-2"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </div>

                  {detail.commissions.length === 0 ? (
                    <p className="text-[12px] text-[var(--text-muted)]">No commissions recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]">
                      {detail.commissions.map((c) => (
                        <div key={c.id} className="py-2.5 flex flex-col gap-1.5 text-[12px]">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span className="font-bold tabular-nums">{formatCents(c.amountCents, true)}</span>
                              <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-medium ${badgeClass(c.status)}`}>{c.status}</span>
                              <span className="pill-neutral rounded-full px-1.5 py-0.5 text-[11px] capitalize">
                                {c.provider} / paid by {c.payoutOwner}
                              </span>
                            </div>
                            <span className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                              {new Date(c.createdAt).toLocaleDateString()}
                            </span>
                          </div>
                          {c.notes ? <p className="text-[11.5px] text-[var(--text-muted)]">{c.notes}</p> : null}
                          <div className="flex flex-wrap gap-1.5">
                            {c.status !== 'available' && c.status !== 'paid' && c.status !== 'reversed' && c.status !== 'clawed_back' ? (
                              <button type="button" onClick={() => handleCommissionAction(c.id, 'approve')} className="glass-btn rounded-full px-2.5 py-0.5 text-[11px] font-medium text-[var(--status-ok)] cursor-pointer inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" /> Release
                              </button>
                            ) : null}
                            {c.status === 'pending' || c.status === 'available' ? (
                              <button type="button" onClick={() => handleCommissionAction(c.id, 'hold')} className="glass-btn rounded-full px-2.5 py-0.5 text-[11px] font-medium cursor-pointer">
                                Hold
                              </button>
                            ) : null}
                            {c.status !== 'reversed' && c.status !== 'paid' && c.status !== 'clawed_back' ? (
                              <button type="button" onClick={() => handleCommissionAction(c.id, 'void')} className="glass-btn rounded-full px-2.5 py-0.5 text-[11px] font-medium text-[var(--status-danger)] cursor-pointer">
                                Void
                              </button>
                            ) : null}
                            {c.amountCents > 0 && c.status !== 'clawed_back' && c.status !== 'reversed' ? (
                              <button type="button" onClick={() => handleCommissionAction(c.id, 'clawback')} className="glass-btn rounded-full px-2.5 py-0.5 text-[11px] font-medium text-[var(--status-danger)] cursor-pointer">
                                Clawback
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Member Audit Trail */}
                <div className="glass-subtle rounded-2xl p-4 flex flex-col gap-2">
                  <h3 className="text-[13.5px] font-bold">Member Audit Trail</h3>
                  {detail.auditLogs.length === 0 ? (
                    <p className="text-[12px] text-[var(--text-muted)]">No admin actions recorded for this user yet.</p>
                  ) : (
                    <div className="divide-y divide-[var(--divider)]">
                      {detail.auditLogs.slice(0, 12).map((l) => (
                        <div key={l.id} className="py-2 text-[11.5px] flex items-start justify-between gap-2">
                          <div>
                            <span className="font-mono font-semibold">{l.action}</span>
                            <p className="text-[var(--text-muted)]">{l.reason}</p>
                          </div>
                          <span className="text-[var(--text-muted)] tabular-nums shrink-0">{new Date(l.created_at).toLocaleDateString()}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Manual Payout Recording Sheet */}
      <Sheet
        open={payoutOpen}
        onClose={() => setPayoutOpen(false)}
        title="Record manual payout"
        subtitle="Whop-native commissions are protected from double-payout."
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPayoutOpen(false)} className="glass-btn rounded-full px-4 h-10 text-[13px] font-medium cursor-pointer">
              Cancel
            </button>
            <button type="button" onClick={handleRecordPayout} className="primary-glass-btn rounded-full px-5 h-10 text-[13px] font-medium cursor-pointer">
              Save payout
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Amount (USD)</label>
              <input type="number" step="0.01" className="glass-input" value={payAmountUsd} onChange={(e) => setPayAmountUsd(e.target.value)} placeholder="75.00" />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Method</label>
              <select className="glass-input" value={payMethod} onChange={(e) => {
                const m = e.target.value as AffiliatePayoutMethod;
                setPayMethod(m);
                if (m === 'crypto_usdc_base') { setPayNetwork('Base'); setPayAsset('USDC'); }
                else if (m === 'crypto_usdc_solana') { setPayNetwork('Solana'); setPayAsset('USDC'); }
                else if (m === 'whop') { setPayNetwork('Whop'); setPayAsset('USD'); }
              }}>
                <option value="crypto_usdc_base">Crypto — USDC (Base)</option>
                <option value="crypto_usdc_solana">Crypto — USDC (Solana)</option>
                <option value="crypto_other">Crypto — Other</option>
                <option value="bank_ach">Bank / ACH</option>
                <option value="manual">Manual</option>
                <option value="whop">Whop (mirror record)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">Network</label>
              <input className="glass-input !text-[12.5px]" value={payNetwork} onChange={(e) => setPayNetwork(e.target.value)} />
            </div>
            <div>
              <label className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">Asset Qty</label>
              <input className="glass-input !text-[12.5px]" value={payAssetAmount} onChange={(e) => setPayAssetAmount(e.target.value)} placeholder="75.00" />
            </div>
            <div>
              <label className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">Fee (USD)</label>
              <input type="number" step="0.01" className="glass-input !text-[12.5px]" value={payFeeUsd} onChange={(e) => setPayFeeUsd(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Tx hash / Reference</label>
              <input className="glass-input font-mono text-[12px]" value={payTxRef} onChange={(e) => setPayTxRef(e.target.value)} placeholder="0x... or ref ID" />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Status</label>
              <select className="glass-input" value={payStatus} onChange={(e) => setPayStatus(e.target.value as 'recorded' | 'paid' | 'pending' | 'held')}>
                <option value="recorded">Recorded (paid)</option>
                <option value="paid">Paid</option>
                <option value="pending">Pending approval</option>
                <option value="held">Held</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">Notes</label>
            <textarea rows={2} className="glass-input resize-none text-[12.5px]" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} placeholder="Verified wallet, batch ref, approver note…" />
          </div>

          {detail && detail.commissions.some((c) => c.status === 'available' && c.payoutOwner === 'iagent') ? (
            <div className="glass-subtle rounded-xl p-3 space-y-1.5">
              <p className="text-[11.5px] font-semibold">Mark iAgent-owned commissions as paid ({paySelectedCommIds.length} selected)</p>
              {detail.commissions
                .filter((c) => c.status === 'available' && c.payoutOwner === 'iagent')
                .map((c) => (
                  <label key={c.id} className="flex items-center justify-between text-[12px] cursor-pointer">
                    <span className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={paySelectedCommIds.includes(c.id)}
                        onChange={(e) =>
                          setPaySelectedCommIds((prev) =>
                            e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)
                          )
                        }
                      />
                      <span>{c.planId} ({c.provider})</span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatCents(c.amountCents)}</span>
                  </label>
                ))}
            </div>
          ) : null}
        </div>
      </Sheet>
    </div>
  );
}
