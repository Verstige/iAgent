export type AffiliateTier = 'standard' | 'preferred' | 'custom';
export type AffiliateStatus = 'active' | 'suspended';
export type AffiliatePayoutMethod =
  | 'whop'
  | 'crypto_usdc_base'
  | 'crypto_usdc_solana'
  | 'crypto_other'
  | 'bank_ach'
  | 'manual';
export type AffiliateTaxStatus = 'not_submitted' | 'pending' | 'verified';

export interface AffiliateMigrationState {
  status: 'none' | 'scheduled_at_renewal' | 'pending_whop_checkout' | 'completed' | 'canceled' | 'manual_cancel_required';
  targetPlanId: string;
  requestedAt?: string | null;
  effectiveAt?: string | null;
  stripeSubId?: string;
  blocker?: string;
}

export interface AffiliateBillingRouting {
  subscriptionProvider: 'stripe' | 'whop';
  topUpProvider: 'stripe';
  hasActiveStripeSubscription: boolean;
  hasActiveWhopMembership: boolean;
  stripeCancelAtPeriodEnd: boolean;
  currentPlanId: string;
  billingStatus: string;
  cycleEndsAt?: string | null;
  addonCredits: number;
  whopPlanUrls: Record<string, string>;
}

export interface AffiliateProfile {
  userId: string;
  referralCode: string;
  commissionRate: number;
  tier: AffiliateTier;
  status: AffiliateStatus;
  optedIn: boolean;
  optedInAt?: string | null;
  migrationStatus?: AffiliateMigrationState['status'];
  migrationTargetPlanId?: string;
  migrationRequestedAt?: string | null;
  migrationEffectiveAt?: string | null;
  migrationStripeSubId?: string;
  migrationBlocker?: string;
  suspendReason: string;
  whopUsername: string;
  whopAffiliateId: string;
  whopReferralUrl: string;
  payoutMethod: AffiliatePayoutMethod;
  payoutDestination: string;
  payoutDestinationUpdatedAt?: string | null;
  taxFormStatus: AffiliateTaxStatus;
  adminNotes: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AffiliateBalances {
  pendingCents: number;
  availableCents: number;
  heldCents: number;
  paidCents: number;
  reversedCents: number;
  recoveryCents: number;
  recordedPayoutsCents: number;
  whopNativePendingCents: number;
  whopNativePaidCents: number;
  iagentAvailableCents: number;
  lifetimeNetCents: number;
  eligibleForPayout: boolean;
  minPayoutCents: number;
}

export interface AffiliateLinks {
  platformLink: string;
  whopLink: string;
  whopProgramSignupUrl: string;
  whopPlanLinks: {
    starter: string;
    growth: string;
    pro: string;
    agency: string;
  };
}

export interface AffiliateReferralRow {
  id: string;
  name: string;
  emailMasked: string;
  attributedAt: string;
  firstPaidAt?: string | null;
  status: 'signed_up' | 'active_paid' | 'churned' | 'refunded' | 'blocked_self_referral';
  source: string;
  provider: string;
  planId: string;
  billingStatus: string;
  payoutOwner: 'whop' | 'iagent';
  fraudFlag: string;
  commissionPendingCents: number;
  commissionEarnedCents: number;
  commissionAvailableCents: number;
  commissionPaidCents: number;
  commissionReversedCents: number;
}

export interface AffiliateCommissionRow {
  id: string;
  referredUserId?: string | null;
  referralId?: string | null;
  referredName?: string;
  referredEmail?: string;
  provider: string;
  payoutOwner: 'whop' | 'iagent';
  invoiceOrPaymentId?: string;
  planId: string;
  grossAmountCents: number;
  commissionRate: number;
  amountCents: number;
  currency?: string;
  status: 'pending' | 'available' | 'held' | 'paid' | 'reversed' | 'clawed_back';
  availableAt?: string | null;
  payoutId?: string | null;
  notes: string;
  createdAt: string;
}

export interface AffiliatePayoutRow {
  id: string;
  amountCents: number;
  currency: string;
  payoutOwner: 'whop' | 'iagent';
  method: AffiliatePayoutMethod;
  network: string;
  assetSymbol: string;
  assetAmount: string;
  feeCents: number;
  txHashOrRef: string;
  status: 'pending' | 'approved' | 'held' | 'paid' | 'recorded' | 'voided';
  notes: string;
  recordedBy?: string;
  paidAt?: string | null;
  createdAt: string;
}

export interface WhopIntegrationStatus {
  apiConfigured: boolean;
  webhookSecretConfigured: boolean;
  programUrlConfigured: boolean;
  checkoutUrlsConfigured: number;
  planIdsConfigured: number;
  planUrls: Record<string, boolean>;
  planIds: Record<string, boolean>;
  missing: string[];
}

export interface AffiliateProgramTerms {
  standardRatePct: number;
  preferredRatePct: number;
  preferredQualification: string;
  duration: string;
  creditPacksEligible: boolean;
  holdDays: number;
  minPayoutUsd: number;
  payoutCadence: string;
  payoutOwners: string;
  attributionNote: string;
  selfReferralRule: string;
  agencyOverridesNote: string;
  taxAndDisclosure: string;
}

export interface AffiliateMePayload {
  profile: AffiliateProfile;
  links: AffiliateLinks;
  stats: {
    clicks: number;
    totalReferrals: number;
    activePaidReferrals: number;
    conversionRatePct: number;
  };
  balances: AffiliateBalances;
  referrals: AffiliateReferralRow[];
  commissions: AffiliateCommissionRow[];
  payouts: AffiliatePayoutRow[];
  terms: AffiliateProgramTerms;
  whopStatus: WhopIntegrationStatus;
  whopPayoutsUrl?: string;
  payoutCollectionOwner?: 'whop';
  billingRouting?: AffiliateBillingRouting;
}

export interface AdminAffiliateMemberSummary {
  userId: string;
  name: string;
  email: string;
  agencyName: string;
  role: string;
  userActive: boolean;
  affiliateOnly: boolean;
  referralCode: string;
  commissionRate: number;
  tier: AffiliateTier;
  status: AffiliateStatus;
  optedIn?: boolean;
  optedInAt?: string | null;
  migrationStatus?: string;
  migrationBlocker?: string;
  suspendReason: string;
  whopUsername: string;
  whopAffiliateId: string;
  whopReferralUrl: string;
  payoutMethod: AffiliatePayoutMethod;
  payoutDestination: string;
  taxFormStatus: AffiliateTaxStatus;
  adminNotes: string;
  clicks: number;
  totalReferrals: number;
  activePaidReferrals: number;
  flaggedReferrals: number;
  balances: AffiliateBalances;
  createdAt: string;
}

export interface AdminAffiliateOverviewPayload {
  members: AdminAffiliateMemberSummary[];
  totals: {
    membersCount: number;
    suspendedCount: number;
    totalReferrals: number;
    activePaidReferrals: number;
    flaggedReferrals: number;
    pendingCents: number;
    availableCents: number;
    paidCents: number;
  };
  whopStatus: WhopIntegrationStatus;
  webhookSummary: Array<{ provider: string; status: string; event_type: string; cnt: number }>;
}

export interface AdminAffiliateMemberDetailPayload {
  user: {
    id: string;
    name: string;
    email: string;
    phone: string;
    agencyName: string;
    role: string;
    active: boolean;
    affiliateOnly: boolean;
  };
  profile: AffiliateProfile;
  balances: AffiliateBalances;
  referrals: Array<{
    id: string;
    referredUserId: string;
    referredName: string;
    referredEmail: string;
    referralCodeUsed: string;
    source: string;
    provider: string;
    status: string;
    planId: string;
    signupIp: string;
    fraudFlag: string;
    fraudNote: string;
    attributedAt: string;
    firstPaidAt?: string | null;
  }>;
  commissions: AffiliateCommissionRow[];
  payouts: AffiliatePayoutRow[];
  auditLogs: AffiliateAuditLogRow[];
  availableUsersToAttribute: Array<{ id: string; name: string; email: string }>;
}

export interface AffiliateAuditLogRow {
  id: string;
  actor_user_id: string;
  actor_email: string;
  target_user_id?: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  before_json?: Record<string, unknown> | null;
  after_json?: Record<string, unknown> | null;
  reason: string;
  created_at: string;
}

async function affRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export function formatCents(cents: number, showSign = false): string {
  const val = (Number(cents) || 0) / 100;
  const formatted = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(val));
  if (val < 0) return `-${formatted}`;
  if (showSign && val > 0) return `+${formatted}`;
  return formatted;
}

export const affiliatesApi = {
  previewRefCode(code: string) {
    return affRequest<{ valid: boolean; code: string; referrerName: string }>(
      `/api/affiliates/ref/${encodeURIComponent(code.trim().toUpperCase())}`
    );
  },
  getMe() {
    return affRequest<AffiliateMePayload>('/api/affiliates/me');
  },
  optIn(payload: {
    acceptTerms: boolean;
    migrationMode?: 'none' | 'at_renewal' | 'immediate';
    targetPlanId?: string;
  }) {
    return affRequest<{
      ok: boolean;
      alreadyOptedIn?: boolean;
      blocked?: boolean;
      code?: string;
      blockers?: string[];
      warnings?: string[];
      profile?: AffiliateProfile;
      migration?: {
        mode: 'at_renewal' | 'immediate';
        status: string;
        targetPlanId: string;
        effectiveAt?: string | null;
        whopCheckoutUrl?: string | null;
        blockers: string[];
        warnings: string[];
      } | null;
      whopPayoutsUrl?: string;
    }>('/api/affiliates/opt-in', { method: 'POST', body: JSON.stringify(payload) });
  },
  cancelMigration() {
    return affRequest<{ ok: boolean; stripeReverted: boolean; profile: AffiliateProfile }>(
      '/api/affiliates/migration/cancel',
      { method: 'POST', body: JSON.stringify({}) }
    );
  },
  updateMyPayoutSettings(payload: {
    whopUsername?: string;
  }) {
    return affRequest<{
      profile: AffiliateProfile;
      links: AffiliateLinks;
      payoutCollectionOwner: 'whop';
      whopPayoutsUrl: string;
      note: string;
    }>(
      '/api/affiliates/me/payout-settings',
      { method: 'PATCH', body: JSON.stringify(payload) }
    );
  },
  adminOverview(params?: { search?: string; status?: string }) {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.status) qs.set('status', params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return affRequest<AdminAffiliateOverviewPayload>(`/api/affiliates/admin/overview${suffix}`);
  },
  adminMemberDetail(userId: string) {
    return affRequest<AdminAffiliateMemberDetailPayload>(
      `/api/affiliates/admin/members/${encodeURIComponent(userId)}`
    );
  },
  adminUpdateMember(
    userId: string,
    patch: Partial<{
      commissionRate: number;
      tier: AffiliateTier;
      status: AffiliateStatus;
      suspendReason: string;
      whopUsername: string;
      whopReferralUrl: string;
      taxFormStatus: AffiliateTaxStatus;
      adminNotes: string;
      affiliateOnly: boolean;
      reason: string;
    }>
  ) {
    return affRequest<{ profile: AffiliateProfile }>(
      `/api/affiliates/admin/members/${encodeURIComponent(userId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    );
  },
  adminAttributeReferral(payload: {
    referredUserId: string;
    affiliateUserId?: string;
    reason?: string;
  }) {
    return affRequest<{ ok: boolean }>('/api/affiliates/admin/attribute', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  adminCreateCommission(payload: {
    affiliateUserId: string;
    amountCents: number;
    status?: 'pending' | 'available' | 'held';
    planId?: string;
    reason: string;
  }) {
    return affRequest<{ commission: AffiliateCommissionRow }>('/api/affiliates/admin/commissions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  adminCommissionAction(
    commissionId: string,
    payload: { action: 'approve' | 'hold' | 'release' | 'void' | 'clawback'; reason?: string; amountCents?: number }
  ) {
    return affRequest<{ commission: AffiliateCommissionRow; recoveryCreated?: boolean }>(
      `/api/affiliates/admin/commissions/${encodeURIComponent(commissionId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) }
    );
  },
  adminRecordPayout(payload: {
    affiliateUserId: string;
    amountCents: number;
    method: AffiliatePayoutMethod;
    network?: string;
    assetSymbol?: string;
    assetAmount?: string;
    feeCents?: number;
    txHashOrRef?: string;
    status?: 'pending' | 'approved' | 'held' | 'paid' | 'recorded';
    notes?: string;
    commissionIds?: string[];
    allowWhopOverride?: boolean;
    reason?: string;
  }) {
    return affRequest<{ payout: AffiliatePayoutRow }>('/api/affiliates/admin/payouts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  adminUpdatePayout(
    payoutId: string,
    payload: { status: string; txHashOrRef?: string; notes?: string; reason?: string }
  ) {
    return affRequest<{ payout: AffiliatePayoutRow }>(
      `/api/affiliates/admin/payouts/${encodeURIComponent(payoutId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) }
    );
  },
  adminAuditLogs(params?: { action?: string; targetUserId?: string }) {
    const qs = new URLSearchParams();
    if (params?.action) qs.set('action', params.action);
    if (params?.targetUserId) qs.set('targetUserId', params.targetUserId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return affRequest<{ logs: AffiliateAuditLogRow[] }>(`/api/affiliates/admin/audit-logs${suffix}`);
  },
  adminSyncWhop() {
    return affRequest<{ ok: boolean; configured: boolean; message?: string; missing?: string[]; affiliates?: unknown[] }>(
      '/api/affiliates/admin/whop/sync',
      { method: 'POST' }
    );
  },
  exportUrl(kind: 'members' | 'commissions' | 'payouts' | 'audit', iagentOnly = false) {
    return `/api/affiliates/admin/export/${kind}${iagentOnly ? '?iagentOnly=true' : ''}`;
  },
};
