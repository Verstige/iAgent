import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Link2,
  Mail,
  MessageSquare,
  RefreshCw,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import {
  affiliatesApi,
  formatCents,
  type AffiliateMePayload,
  type AffiliatePayoutMethod,
} from '../services/affiliatesApi';
import type { TeamMember } from '../types';
import {
  EmptyState,
  GlassCard,
  ListGroup,
  PageHeader,
  SectionHeader,
  SegmentedControl,
  Sheet,
} from './GlassUI';

const PLAN_LABELS: Record<string, string> = {
  starter: 'Starter ($49/mo)',
  growth: 'Growth ($99/mo)',
  pro: 'Pro ($179/mo)',
  agency: 'Agency ($299/mo)',
  free: 'Free',
  manual: 'Manual',
};

const METHOD_LABELS: Record<string, string> = {
  whop: 'Whop Balance',
  crypto_usdc_base: 'USDC (Base)',
  crypto_usdc_solana: 'USDC (Solana)',
  crypto_other: 'Crypto',
  bank_ach: 'Bank / ACH',
  manual: 'Manual Payout',
};

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'active_paid':
    case 'paid':
    case 'recorded':
    case 'available':
    case 'verified':
    case 'active':
      return 'pill-ok';
    case 'pending':
    case 'held':
    case 'signed_up':
    case 'approved':
      return 'pill-depends';
    case 'refunded':
    case 'reversed':
    case 'clawed_back':
    case 'blocked_self_referral':
    case 'suspended':
    case 'voided':
      return 'pill-decline';
    default:
      return 'pill-neutral';
  }
}

function statusLabel(status: string): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
}

function makeDemoAffiliatePayload(user: TeamMember): AffiliateMePayload {
  const code = (user.inviteCode || 'REF-DEMO-2026').toUpperCase();
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://iagentsystem.com';
  return {
    profile: {
      userId: user.id,
      referralCode: code,
      commissionRate: 20,
      tier: 'standard',
      status: 'active',
      suspendReason: '',
      whopUsername: 'iagent_partner',
      whopAffiliateId: '',
      whopReferralUrl: '',
      payoutMethod: 'whop',
      payoutDestination: 'whop:@iagent_partner',
      taxFormStatus: 'verified',
      adminNotes: '',
    },
    links: {
      platformLink: `${origin}/?ref=${encodeURIComponent(code)}`,
      whopLink: `https://whop.com/iagent/?a=iagent_partner`,
      whopProgramSignupUrl: '',
      whopPlanLinks: {
        starter: `https://whop.com/iagent/?a=iagent_partner&plan=starter`,
        growth: `https://whop.com/iagent/?a=iagent_partner&plan=growth`,
        pro: `https://whop.com/iagent/?a=iagent_partner&plan=pro`,
        agency: `https://whop.com/iagent/?a=iagent_partner&plan=agency`,
      },
    },
    stats: {
      clicks: 148,
      totalReferrals: 6,
      activePaidReferrals: 4,
      conversionRatePct: 67,
    },
    balances: {
      pendingCents: 9560,
      availableCents: 13140,
      heldCents: 0,
      paidCents: 21400,
      reversedCents: 1980,
      recoveryCents: 0,
      recordedPayoutsCents: 21400,
      whopNativePendingCents: 5980,
      whopNativePaidCents: 14400,
      iagentAvailableCents: 7160,
      lifetimeNetCents: 44100,
      eligibleForPayout: true,
      minPayoutCents: 5000,
    },
    referrals: [
      {
        id: 'demo_ref_1',
        name: 'Marcus Bell',
        emailMasked: 'ma***@apexlife.io',
        attributedAt: '2026-12-03T15:20:00Z',
        firstPaidAt: '2026-12-04T10:12:00Z',
        status: 'active_paid',
        source: 'whop',
        provider: 'whop',
        planId: 'agency',
        billingStatus: 'active',
        payoutOwner: 'whop',
        fraudFlag: '',
        commissionPendingCents: 5980,
        commissionEarnedCents: 11960,
        commissionAvailableCents: 0,
        commissionPaidCents: 11960,
        commissionReversedCents: 0,
      },
      {
        id: 'demo_ref_2',
        name: 'Elena Rostova',
        emailMasked: 'el***@northstar.co',
        attributedAt: '2026-11-18T11:00:00Z',
        firstPaidAt: '2026-11-19T14:40:00Z',
        status: 'active_paid',
        source: 'link',
        provider: 'stripe',
        planId: 'pro',
        billingStatus: 'active',
        payoutOwner: 'iagent',
        fraudFlag: '',
        commissionPendingCents: 3580,
        commissionEarnedCents: 7160,
        commissionAvailableCents: 7160,
        commissionPaidCents: 0,
        commissionReversedCents: 0,
      },
      {
        id: 'demo_ref_3',
        name: 'Devon Carter',
        emailMasked: 'de***@carterins.com',
        attributedAt: '2026-11-05T09:15:00Z',
        firstPaidAt: '2026-11-05T09:45:00Z',
        status: 'active_paid',
        source: 'link',
        provider: 'whop',
        planId: 'growth',
        billingStatus: 'active',
        payoutOwner: 'whop',
        fraudFlag: '',
        commissionPendingCents: 0,
        commissionEarnedCents: 5980,
        commissionAvailableCents: 5980,
        commissionPaidCents: 2440,
        commissionReversedCents: 0,
      },
      {
        id: 'demo_ref_4',
        name: 'Priya Nair',
        emailMasked: 'pr***@horizonfg.com',
        attributedAt: '2026-10-21T17:10:00Z',
        firstPaidAt: '2026-10-22T08:00:00Z',
        status: 'active_paid',
        source: 'link',
        provider: 'stripe',
        planId: 'starter',
        billingStatus: 'active',
        payoutOwner: 'iagent',
        fraudFlag: '',
        commissionPendingCents: 0,
        commissionEarnedCents: 7000,
        commissionAvailableCents: 0,
        commissionPaidCents: 7000,
        commissionReversedCents: 0,
      },
      {
        id: 'demo_ref_5',
        name: 'Tyler Brooks',
        emailMasked: 'ty***@gmail.com',
        attributedAt: '2026-12-20T19:00:00Z',
        status: 'signed_up',
        source: 'link',
        provider: 'pending',
        planId: 'free',
        billingStatus: 'inactive',
        payoutOwner: 'iagent',
        fraudFlag: '',
        commissionPendingCents: 0,
        commissionEarnedCents: 0,
        commissionAvailableCents: 0,
        commissionPaidCents: 0,
        commissionReversedCents: 0,
      },
      {
        id: 'demo_ref_6',
        name: 'Chris Patel',
        emailMasked: 'ch***@patelgroup.com',
        attributedAt: '2026-11-02T14:30:00Z',
        firstPaidAt: '2026-11-02T14:48:00Z',
        status: 'refunded',
        source: 'link',
        provider: 'stripe',
        planId: 'growth',
        billingStatus: 'inactive',
        payoutOwner: 'iagent',
        fraudFlag: '',
        commissionPendingCents: 0,
        commissionEarnedCents: 0,
        commissionAvailableCents: 0,
        commissionPaidCents: 0,
        commissionReversedCents: 1980,
      },
    ],
    commissions: [
      {
        id: 'demo_c1',
        referredUserId: 'u1',
        referralId: 'demo_ref_1',
        provider: 'whop',
        payoutOwner: 'whop',
        planId: 'agency',
        grossAmountCents: 29900,
        commissionRate: 20,
        amountCents: 5980,
        status: 'pending',
        availableAt: '2027-01-03T00:00:00Z',
        notes: 'Mirrored from Whop — paid directly by Whop.',
        createdAt: '2026-12-04T10:12:00Z',
      },
      {
        id: 'demo_c2',
        referredUserId: 'u2',
        referralId: 'demo_ref_2',
        provider: 'stripe',
        payoutOwner: 'iagent',
        planId: 'pro',
        grossAmountCents: 17900,
        commissionRate: 20,
        amountCents: 3580,
        status: 'pending',
        availableAt: '2027-01-18T00:00:00Z',
        notes: '30-day hold period.',
        createdAt: '2026-12-19T14:40:00Z',
      },
      {
        id: 'demo_c3',
        referredUserId: 'u2',
        referralId: 'demo_ref_2',
        provider: 'stripe',
        payoutOwner: 'iagent',
        planId: 'pro',
        grossAmountCents: 17900,
        commissionRate: 20,
        amountCents: 7160,
        status: 'available',
        notes: 'Cleared 30-day hold — eligible for next payout.',
        createdAt: '2026-11-19T14:40:00Z',
      },
      {
        id: 'demo_c4',
        referredUserId: 'u6',
        referralId: 'demo_ref_6',
        provider: 'stripe',
        payoutOwner: 'iagent',
        planId: 'growth',
        grossAmountCents: 9900,
        commissionRate: 20,
        amountCents: 1980,
        status: 'reversed',
        notes: 'Auto-reversed on full refund.',
        createdAt: '2026-11-04T09:10:00Z',
      },
    ],
    payouts: [
      {
        id: 'demo_p1',
        amountCents: 14400,
        currency: 'usd',
        payoutOwner: 'whop',
        method: 'whop',
        network: 'Whop native',
        assetSymbol: 'USDC',
        assetAmount: '144.00',
        feeCents: 0,
        txHashOrRef: 'whop_wd_9812ab',
        status: 'paid',
        notes: 'Withdrawn via Whop payouts.',
        paidAt: '2026-12-01T16:20:00Z',
        createdAt: '2026-12-01T16:00:00Z',
      },
      {
        id: 'demo_p2',
        amountCents: 7000,
        currency: 'usd',
        payoutOwner: 'iagent',
        method: 'crypto_usdc_base',
        network: 'Base',
        assetSymbol: 'USDC',
        assetAmount: '70.00',
        feeCents: 15,
        txHashOrRef: '0x71c9...f49a',
        status: 'recorded',
        notes: 'Manual monthly batch payout.',
        paidAt: '2026-11-28T20:05:00Z',
        createdAt: '2026-11-28T19:55:00Z',
      },
    ],
    terms: {
      standardRatePct: 20,
      preferredRatePct: 25,
      preferredQualification: '10 active paying referrals and 90 days of acceptable retention (individually approved)',
      duration: 'Recurring while the referred iAgent subscription remains paid and eligible',
      creditPacksEligible: false,
      holdDays: 30,
      minPayoutUsd: 50,
      payoutCadence: 'Monthly (after 30-day hold period)',
      payoutOwners: 'Whop-native referrals are paid directly by Whop (crypto withdrawals available where supported). Stripe and manual referrals are tracked and paid by iAgent.',
      attributionNote: 'Proposed 30-day referral window, locked at first paid subscription. Final Whop cookie window and cross-device rules should be verified in your Whop dashboard before advertising publicly.',
      selfReferralRule: 'Self-referrals are strictly prohibited, including duplicate accounts, matching emails/aliases, phone numbers, or related billing entities. Shared agency IPs trigger manual review rather than automatic rejection.',
      agencyOverridesNote: 'No multilevel downline overrides at launch. Rewards apply strictly to paid iAgent software subscriptions—never to insurance premiums, policy sales, or recruiting.',
      taxAndDisclosure: 'Affiliates must disclose compensation clearly near links (FTC endorsement guidelines). Form 1099-NEC / W-9 or W-8 documentation may be required prior to payouts.',
    },
    whopStatus: {
      apiConfigured: false,
      webhookSecretConfigured: false,
      programUrlConfigured: false,
      checkoutUrlsConfigured: 4,
      planIdsConfigured: 4,
      planUrls: {},
      planIds: {},
      missing: ['WHOP_API_KEY', 'WHOP_COMPANY_ID', 'WHOP_WEBHOOK_SECRET', 'WHOP_AFFILIATE_PROGRAM_URL'],
    },
  };
}

export function AffiliatesView({
  activeUser,
  isCloud,
  onToast,
}: {
  activeUser: TeamMember;
  isCloud: boolean;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [data, setData] = useState<AffiliateMePayload | null>(() =>
    isCloud ? null : makeDemoAffiliatePayload(activeUser)
  );
  const [loading, setLoading] = useState(isCloud);
  const [error, setError] = useState('');
  const [subTab, setSubTab] = useState<'referrals' | 'payouts' | 'ledger' | 'terms'>('referrals');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Payout settings form state
  const [payoutMethod, setPayoutMethod] = useState<AffiliatePayoutMethod>('whop');
  const [payoutDestination, setPayoutDestination] = useState('');
  const [whopUsername, setWhopUsername] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  const load = useCallback(async () => {
    if (!isCloud) {
      const demo = makeDemoAffiliatePayload(activeUser);
      setData(demo);
      setPayoutMethod(demo.profile.payoutMethod);
      setPayoutDestination(demo.profile.payoutDestination);
      setWhopUsername(demo.profile.whopUsername);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const payload = await affiliatesApi.getMe();
      setData(payload);
      setPayoutMethod(payload.profile.payoutMethod);
      setPayoutDestination(payload.profile.payoutDestination);
      setWhopUsername(payload.profile.whopUsername);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load affiliate dashboard.');
    } finally {
      setLoading(false);
    }
  }, [isCloud, activeUser]);

  useEffect(() => {
    if (!isCloud) return;
    let active = true;
    affiliatesApi
      .getMe()
      .then((payload) => {
        if (!active) return;
        setData(payload);
        setPayoutMethod(payload.profile.payoutMethod);
        setPayoutDestination(payload.profile.payoutDestination);
        setWhopUsername(payload.profile.whopUsername);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Could not load affiliate dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isCloud]);

  const copyText = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2200);
      onToast(`${label} copied`, text.length > 64 ? `${text.slice(0, 64)}…` : text, 'success');
    } catch {
      onToast('Copy manually', text, 'info');
    }
  };

  const handleNativeShare = async () => {
    if (!data) return;
    const shareText = `Check out iAgent — AI calling, CRM, and 5-carrier underwriting built for life insurance agents. (Affiliate link — I may earn a commission.)`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'iAgent Partner Referral',
          text: shareText,
          url: data.links.platformLink,
        });
        return;
      } catch {
        // User canceled or unsupported — fall through to sheet
      }
    }
    setShareOpen(true);
  };

  const savePayoutSettings = async () => {
    if (!data) return;
    if (!isCloud) {
      setData({
        ...data,
        profile: { ...data.profile, payoutMethod, payoutDestination, whopUsername },
      });
      setSettingsOpen(false);
      onToast('Saved (demo)', 'Payout preferences updated locally.', 'success');
      return;
    }
    setSavingSettings(true);
    try {
      const res = await affiliatesApi.updateMyPayoutSettings({
        payoutMethod,
        payoutDestination,
        whopUsername,
      });
      setData((prev) => (prev ? { ...prev, profile: res.profile, links: res.links } : prev));
      setSettingsOpen(false);
      onToast('Payout settings saved', 'Changes are logged for review before payouts.', 'success');
    } catch (err) {
      onToast('Save failed', err instanceof Error ? err.message : 'Error', 'danger');
    } finally {
      setSavingSettings(false);
    }
  };

  const filteredReferrals = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.referrals.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.emailMasked.toLowerCase().includes(q) ||
        r.planId.toLowerCase().includes(q) ||
        r.provider.toLowerCase().includes(q)
      );
    });
  }, [data, search, statusFilter]);

  if (loading && !data) {
    return (
      <div className="flex flex-col gap-6 animate-in">
        <PageHeader eyebrow="Partner Program" title="Affiliates" subtitle="Loading your referral dashboard…" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="glass-surface rounded-[20px] h-44 animate-pulse" />
          <div className="glass-surface rounded-[20px] h-44 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="flex flex-col gap-6 animate-in">
        <PageHeader eyebrow="Partner Program" title="Affiliates" />
        <GlassCard className="p-8 text-center flex flex-col items-center gap-3">
          <AlertTriangle className="w-8 h-8 text-[var(--status-danger)]" />
          <p className="text-[15px] font-semibold">Couldn’t load affiliates</p>
          <p className="text-[13px] text-[var(--text-muted)] max-w-md">{error}</p>
          <button type="button" onClick={load} className="primary-glass-btn rounded-full px-5 h-10 text-[13px] font-medium cursor-pointer">
            Try again
          </button>
        </GlassCard>
      </div>
    );
  }

  if (!data) return null;

  const { profile, links, stats, balances, terms, whopStatus } = data;
  const minPct = Math.min(100, Math.max(0, (Math.max(0, balances.iagentAvailableCents) / balances.minPayoutCents) * 100));
  const promoText = `Check out iAgent — the operating system for life insurance agencies (AI outreach, CRM, and 5-carrier Rx underwriting). Sign up with my partner link: ${links.platformLink}\n\nDisclosure: This is an affiliate link; I may earn a recurring commission on eligible paid subscriptions.`;

  return (
    <div className="flex flex-col gap-7 animate-in">
      <PageHeader
        eyebrow={`Partner Program · ${profile.commissionRate}% recurring${profile.tier === 'preferred' ? ' · Preferred partner' : ''}${!isCloud ? ' · Demo preview' : ''}${activeUser.affiliateOnly ? ' · Affiliate-only access' : ''}`}
        title="Affiliates"
        subtitle="Share iAgent with agents and agencies. Earn recurring commissions on eligible paid software subscriptions."
        actions={
          <>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="glass-btn rounded-full px-4 h-10 text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Wallet className="w-4 h-4" /> Payout settings
            </button>
            <button
              type="button"
              onClick={handleNativeShare}
              className="primary-glass-btn rounded-full px-4 h-10 text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-4 h-4" /> Share link
            </button>
            <button
              type="button"
              onClick={load}
              disabled={loading}
              className="glass-btn rounded-full w-10 h-10 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
              aria-label="Refresh affiliates"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </>
        }
      />

      {/* Suspended warning */}
      {profile.status === 'suspended' ? (
        <div className="rounded-[18px] p-4 border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger)] flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="text-[13px] leading-relaxed">
            <p className="font-semibold">Affiliate account suspended</p>
            <p className="opacity-90 mt-0.5">
              {profile.suspendReason || 'New attributions and payouts are paused. Contact support to review.'}
            </p>
          </div>
        </div>
      ) : null}

      {/* Focal Referral Link Card */}
      <GlassCard variant="strong" className="p-5 sm:p-7 flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-[12.5px] font-medium text-[var(--text-muted)]">Your personal referral link</p>
            <p className="text-[15px] font-semibold text-[var(--text-primary)] mt-0.5">
              Earn {profile.commissionRate}% recurring on paid subscriptions
            </p>
          </div>
          <button
            type="button"
            onClick={() => copyText(profile.referralCode, 'code', 'Referral code')}
            className="glass-btn rounded-full px-3.5 h-9 text-[12.5px] font-semibold tracking-wider inline-flex items-center gap-2 cursor-pointer self-start sm:self-auto"
          >
            <span className="text-[var(--text-muted)] font-medium tracking-normal">Code</span>
            <span>{profile.referralCode}</span>
            {copiedKey === 'code' ? <Check className="w-3.5 h-3.5 text-[var(--status-ok)]" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="flex-1 min-w-0 rounded-[14px] bg-[var(--bg-fill)] border border-[var(--divider)] px-4 h-12 flex items-center gap-2.5">
            <Link2 className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
            <span className="text-[13.5px] font-medium text-[var(--text-primary)] truncate select-all">
              {links.platformLink}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => copyText(links.platformLink, 'link', 'Referral link')}
              className="flex-1 sm:flex-initial primary-glass-btn rounded-[14px] px-5 h-12 text-[13.5px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {copiedKey === 'link' ? (
                <>
                  <Check className="w-4 h-4" /> Copied
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" /> Copy link
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="glass-btn rounded-[14px] px-4 h-12 text-[13.5px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              aria-label="More share options"
            >
              <Share2 className="w-4 h-4" />
              <span className="sm:hidden">Share</span>
            </button>
          </div>
        </div>

        {/* Whop native link row */}
        <div className="border-t border-[var(--divider)] pt-4 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[12.5px] font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                Whop native referral link
                <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-medium ${links.whopLink ? 'pill-ok' : 'pill-neutral'}`}>
                  {links.whopLink ? 'Active' : 'Setup optional'}
                </span>
              </p>
              <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                Whop tracks and pays Whop-referred purchases automatically (crypto withdrawals where supported).
              </p>
            </div>
            {links.whopLink ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => copyText(links.whopLink, 'whop', 'Whop link')}
                  className="glass-btn rounded-full px-3.5 h-9 text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedKey === 'whop' ? <Check className="w-3.5 h-3.5 text-[var(--status-ok)]" /> : <Copy className="w-3.5 h-3.5" />}
                  Copy Whop link
                </button>
                <a
                  href={links.whopLink}
                  target="_blank"
                  rel="noreferrer"
                  className="glass-btn rounded-full w-9 h-9 inline-flex items-center justify-center"
                  aria-label="Open Whop link"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="glass-btn rounded-full px-3.5 h-9 text-[12.5px] font-medium cursor-pointer self-start sm:self-auto"
              >
                Add Whop username
              </button>
            )}
          </div>

          {links.whopLink && (links.whopPlanLinks.starter || links.whopPlanLinks.growth || links.whopPlanLinks.pro || links.whopPlanLinks.agency) ? (
            <div className="flex flex-wrap gap-1.5">
              {(['starter', 'growth', 'pro', 'agency'] as const).map((pid) => {
                const url = links.whopPlanLinks[pid];
                if (!url) return null;
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => copyText(url, `whop_${pid}`, `Whop ${pid} link`)}
                    className="rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] px-3 py-1 text-[12px] font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <span className="capitalize">{pid} checkout</span>
                    {copiedKey === `whop_${pid}` ? <Check className="w-3 h-3 text-[var(--status-ok)]" /> : <Copy className="w-3 h-3 opacity-60" />}
                  </button>
                );
              })}
            </div>
          ) : null}

          {!whopStatus.apiConfigured && isCloud ? (
            <p className="text-[12px] text-[var(--text-muted)]">
              Direct Whop API sync awaits admin configuration. Your personal referral link above is live right now.
            </p>
          ) : null}
        </div>
      </GlassCard>

      {/* Earnings Summary + Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <GlassCard className="lg:col-span-8 p-5 sm:p-7 flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <p className="text-[12.5px] font-medium text-[var(--text-muted)]">Lifetime net earnings</p>
              <p className="text-[36px] sm:text-[46px] font-bold tracking-[-0.035em] leading-none tabular-nums text-[var(--text-primary)] mt-1.5">
                {formatCents(balances.lifetimeNetCents)}
              </p>
              <p className="text-[12.5px] text-[var(--text-muted)] mt-2 tabular-nums">
                Whop-paid balance and iAgent-managed balances are separated to prevent duplicate payouts.
              </p>
            </div>
            <span className={`rounded-full px-3 py-1 text-[12px] font-medium self-start sm:self-end whitespace-nowrap shrink-0 ${statusBadgeClass(profile.taxFormStatus)}`}>
              Tax form: {statusLabel(profile.taxFormStatus)}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-[var(--divider)] pt-5 gap-5 sm:gap-0 sm:divide-x divide-[var(--divider)]">
            <div className="sm:pr-5">
              <p className="text-[12px] font-medium text-[var(--text-muted)]">Pending (hold)</p>
              <p className="text-[22px] sm:text-[24px] font-bold tracking-tight tabular-nums mt-1 text-[var(--status-warn)]">
                {formatCents(balances.pendingCents)}
              </p>
              <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">{terms.holdDays}-day hold</p>
            </div>
            <div className="sm:px-5">
              <p className="text-[12px] font-medium text-[var(--text-muted)]">Available</p>
              <p className="text-[22px] sm:text-[24px] font-bold tracking-tight tabular-nums mt-1 text-[var(--status-ok)]">
                {formatCents(balances.availableCents)}
              </p>
              <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                iAgent: {formatCents(balances.iagentAvailableCents)}
              </p>
            </div>
            <div className="sm:px-5">
              <p className="text-[12px] font-medium text-[var(--text-muted)]">Paid out</p>
              <p className="text-[22px] sm:text-[24px] font-bold tracking-tight tabular-nums mt-1 text-[var(--text-primary)]">
                {formatCents(balances.paidCents)}
              </p>
              <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                Whop: {formatCents(balances.whopNativePaidCents)}
              </p>
            </div>
            <div className="sm:pl-5">
              <p className="text-[12px] font-medium text-[var(--text-muted)]">Reversed / Clawback</p>
              <p className="text-[22px] sm:text-[24px] font-bold tracking-tight tabular-nums mt-1 text-[var(--text-secondary)]">
                {formatCents(balances.reversedCents + balances.recoveryCents)}
              </p>
              <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                {balances.recoveryCents > 0 ? `Recovery: ${formatCents(balances.recoveryCents)}` : 'Refunds & voids'}
              </p>
            </div>
          </div>

          <div className="border-t border-[var(--divider)] pt-4 flex flex-col gap-2">
            <div className="flex items-center justify-between text-[12px] font-medium">
              <span className="text-[var(--text-secondary)]">
                iAgent payout threshold ({formatCents(balances.minPayoutCents)} min)
              </span>
              <span className={`tabular-nums ${balances.eligibleForPayout ? 'text-[var(--status-ok)] font-semibold' : 'text-[var(--text-muted)]'}`}>
                {balances.eligibleForPayout ? 'Eligible for next monthly payout' : `${formatCents(Math.max(0, balances.iagentAvailableCents))} / ${formatCents(balances.minPayoutCents)}`}
              </span>
            </div>
            <div className="h-2 rounded-full bg-[var(--bg-fill-hover)] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${minPct}%`,
                  background: balances.eligibleForPayout ? 'var(--status-ok)' : 'var(--accent)',
                }}
              />
            </div>
          </div>
        </GlassCard>

        {/* Referral stats column */}
        <div className="lg:col-span-4 grid grid-cols-2 gap-3.5">
          <GlassCard className="p-5 flex flex-col justify-between">
            <p className="text-[12px] font-medium text-[var(--text-muted)]">Link clicks</p>
            <p className="text-[30px] font-bold tracking-tight tabular-nums mt-2">{stats.clicks}</p>
            <p className="text-[12px] text-[var(--text-muted)] mt-1">Unique link visits</p>
          </GlassCard>
          <GlassCard className="p-5 flex flex-col justify-between">
            <p className="text-[12px] font-medium text-[var(--text-muted)]">Total referrals</p>
            <p className="text-[30px] font-bold tracking-tight tabular-nums mt-2">{stats.totalReferrals}</p>
            <p className="text-[12px] text-[var(--text-muted)] mt-1">Attributed signups</p>
          </GlassCard>
          <GlassCard className="p-5 flex flex-col justify-between">
            <p className="text-[12px] font-medium text-[var(--text-muted)]">Active paying</p>
            <p className="text-[30px] font-bold tracking-tight tabular-nums mt-2 text-[var(--status-ok)]">
              {stats.activePaidReferrals}
            </p>
            <p className="text-[12px] text-[var(--text-muted)] mt-1">Recurring subscribers</p>
          </GlassCard>
          <GlassCard className="p-5 flex flex-col justify-between">
            <p className="text-[12px] font-medium text-[var(--text-muted)]">Conversion</p>
            <p className="text-[30px] font-bold tracking-tight tabular-nums mt-2">
              {stats.conversionRatePct}%
            </p>
            <p className="text-[12px] text-[var(--text-muted)] mt-1">Signup → paid</p>
          </GlassCard>
        </div>
      </div>

      {/* Sub-navigation */}
      <SegmentedControl<'referrals' | 'payouts' | 'ledger' | 'terms'>
        value={subTab}
        onChange={setSubTab}
        options={[
          { value: 'referrals', label: 'All Referrals', badge: data.referrals.length },
          { value: 'payouts', label: 'Payouts', badge: data.payouts.length },
          { value: 'ledger', label: 'Ledger', badge: data.commissions.length },
          { value: 'terms', label: 'Terms' },
        ]}
      />

      {/* ALL REFERRALS */}
      {subTab === 'referrals' ? (
        <section className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                className="glass-input pl-9"
                placeholder="Search referrals by name, plan, or provider…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              className="glass-input sm:w-[190px]"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter referral status"
            >
              <option value="all">All statuses</option>
              <option value="active_paid">Active paid</option>
              <option value="signed_up">Signed up</option>
              <option value="churned">Churned</option>
              <option value="refunded">Refunded</option>
              <option value="blocked_self_referral">Blocked (self-ref)</option>
            </select>
          </div>

          {filteredReferrals.length === 0 ? (
            <EmptyState
              icon={<Link2 className="w-8 h-8" />}
              title={data.referrals.length === 0 ? 'No referrals yet' : 'No matching referrals'}
              description={
                data.referrals.length === 0
                  ? 'Share your personal referral link above to start earning recurring commissions on paid subscriptions.'
                  : 'Try clearing your search or status filter.'
              }
              action={
                data.referrals.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => copyText(links.platformLink, 'link', 'Referral link')}
                    className="primary-glass-btn rounded-full px-5 h-10 text-[13px] font-medium cursor-pointer"
                  >
                    Copy referral link
                  </button>
                ) : undefined
              }
            />
          ) : (
            <GlassCard className="overflow-hidden">
              {/* Mobile cards */}
              <div className="md:hidden divide-y divide-[var(--divider)]">
                {filteredReferrals.map((r) => (
                  <div key={r.id} className="p-4 flex flex-col gap-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[14.5px] font-semibold truncate">{r.name}</p>
                        <p className="text-[12px] text-[var(--text-muted)] truncate">
                          {r.emailMasked} · {new Date(r.attributedAt).toLocaleDateString()}
                        </p>
                      </div>
                      <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium shrink-0 ${statusBadgeClass(r.status)}`}>
                        {statusLabel(r.status)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                      <span className="pill-neutral rounded-full px-2 py-0.5 font-medium">
                        {PLAN_LABELS[r.planId] || r.planId || 'Free'}
                      </span>
                      <span className="pill-neutral rounded-full px-2 py-0.5 font-medium capitalize">
                        Paid by {r.payoutOwner}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1 text-[12px] tabular-nums">
                      <div>
                        <p className="text-[var(--text-muted)]">Pending</p>
                        <p className="font-semibold text-[var(--status-warn)]">{formatCents(r.commissionPendingCents)}</p>
                      </div>
                      <div>
                        <p className="text-[var(--text-muted)]">Earned</p>
                        <p className="font-semibold text-[var(--status-ok)]">{formatCents(r.commissionEarnedCents)}</p>
                      </div>
                      <div>
                        <p className="text-[var(--text-muted)]">Paid</p>
                        <p className="font-semibold">{formatCents(r.commissionPaidCents)}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--divider)] text-[12px] font-medium text-[var(--text-muted)]">
                      <th className="py-3 px-4">Referral</th>
                      <th className="py-3 px-3">Date</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3">Plan</th>
                      <th className="py-3 px-3">Payout Owner</th>
                      <th className="py-3 px-3 text-right">Pending</th>
                      <th className="py-3 px-3 text-right">Earned</th>
                      <th className="py-3 px-4 text-right">Paid</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--divider)]">
                    {filteredReferrals.map((r) => (
                      <tr key={r.id} className="hover:bg-[var(--bg-fill)] transition-colors">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[var(--text-primary)]">{r.name}</p>
                          <p className="text-[12px] text-[var(--text-muted)]">{r.emailMasked}</p>
                        </td>
                        <td className="py-3 px-3 text-[var(--text-secondary)] whitespace-nowrap tabular-nums">
                          {new Date(r.attributedAt).toLocaleDateString()}
                        </td>
                        <td className="py-3 px-3">
                          <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-medium whitespace-nowrap ${statusBadgeClass(r.status)}`}>
                            {statusLabel(r.status)}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-medium whitespace-nowrap">
                          {PLAN_LABELS[r.planId] || r.planId || 'Free'}
                        </td>
                        <td className="py-3 px-3">
                          <span className="pill-neutral rounded-full px-2.5 py-0.5 text-[12px] font-medium capitalize">
                            {r.payoutOwner}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-[var(--status-warn)] font-medium">
                          {formatCents(r.commissionPendingCents)}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-[var(--status-ok)] font-semibold">
                          {formatCents(r.commissionEarnedCents)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-semibold">
                          {formatCents(r.commissionPaidCents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </GlassCard>
          )}
        </section>
      ) : null}

      {/* PAYOUTS HISTORY */}
      {subTab === 'payouts' ? (
        <section className="flex flex-col gap-4">
          <SectionHeader
            title="Payout history"
            subtitle={`Current method: ${METHOD_LABELS[profile.payoutMethod] || profile.payoutMethod}${profile.payoutDestination ? ` · ${profile.payoutDestination}` : ''}`}
            action={
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="glass-btn rounded-full px-3.5 h-9 text-[12.5px] font-medium cursor-pointer"
              >
                Update method
              </button>
            }
          />
          {data.payouts.length === 0 ? (
            <EmptyState
              icon={<Wallet className="w-8 h-8" />}
              title="No payouts yet"
              description="Once commissions clear the 30-day hold and meet the $50 minimum, payouts appear here with full reference hashes."
            />
          ) : (
            <ListGroup>
              {data.payouts.map((p) => (
                <div key={p.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[15px] font-semibold tabular-nums">{formatCents(p.amountCents)}</p>
                      <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${statusBadgeClass(p.status)}`}>
                        {statusLabel(p.status)}
                      </span>
                      <span className="pill-neutral rounded-full px-2.5 py-0.5 text-[11.5px] font-medium">
                        {METHOD_LABELS[p.method] || p.method}
                      </span>
                    </div>
                    <p className="text-[12.5px] text-[var(--text-muted)] mt-1 tabular-nums">
                      {p.paidAt ? `Paid ${new Date(p.paidAt).toLocaleDateString()}` : `Created ${new Date(p.createdAt).toLocaleDateString()}`}
                      {p.network ? ` · ${p.network}` : ''}
                      {p.assetAmount ? ` · ${p.assetAmount} ${p.assetSymbol}` : ''}
                      {p.feeCents > 0 ? ` · Fee ${formatCents(p.feeCents)}` : ''}
                    </p>
                    {p.notes ? <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">{p.notes}</p> : null}
                  </div>
                  {p.txHashOrRef ? (
                    <button
                      type="button"
                      onClick={() => copyText(p.txHashOrRef, p.id, 'Reference')}
                      className="glass-btn rounded-full px-3 h-8 text-[12px] font-mono inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-center shrink-0"
                    >
                      <span className="truncate max-w-[160px]">{p.txHashOrRef}</span>
                      {copiedKey === p.id ? <Check className="w-3 h-3 text-[var(--status-ok)]" /> : <Copy className="w-3 h-3" />}
                    </button>
                  ) : null}
                </div>
              ))}
            </ListGroup>
          )}
        </section>
      ) : null}

      {/* COMMISSIONS LEDGER */}
      {subTab === 'ledger' ? (
        <section className="flex flex-col gap-4">
          <SectionHeader
            title="Commission ledger"
            subtitle="Every accrued, cleared, paid, reversed, or clawed-back entry."
          />
          {data.commissions.length === 0 ? (
            <EmptyState
              icon={<ShieldCheck className="w-8 h-8" />}
              title="Ledger is empty"
              description="Commissions post here automatically once verified subscription payments settle."
            />
          ) : (
            <ListGroup>
              {data.commissions.map((c) => (
                <div key={c.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-semibold">
                        {PLAN_LABELS[c.planId] || c.planId || 'Subscription'}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-medium ${statusBadgeClass(c.status)}`}>
                        {statusLabel(c.status)}
                      </span>
                      <span className="pill-neutral rounded-full px-2 py-0.5 text-[11.5px] font-medium capitalize">
                        {c.provider} · paid by {c.payoutOwner}
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--text-muted)] mt-1 tabular-nums">
                      {new Date(c.createdAt).toLocaleDateString()}
                      {c.grossAmountCents ? ` · Gross ${formatCents(c.grossAmountCents)} × ${c.commissionRate}%` : ''}
                      {c.status === 'pending' && c.availableAt ? ` · Clears ${new Date(c.availableAt).toLocaleDateString()}` : ''}
                    </p>
                    {c.notes ? <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">{c.notes}</p> : null}
                  </div>
                  <p
                    className={`text-[16px] font-bold tabular-nums shrink-0 ${
                      c.amountCents < 0 || c.status === 'reversed'
                        ? 'text-[var(--status-danger)]'
                        : c.status === 'paid'
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--status-ok)]'
                    }`}
                  >
                    {formatCents(c.amountCents, true)}
                  </p>
                </div>
              ))}
            </ListGroup>
          )}
        </section>
      ) : null}

      {/* PROGRAM TERMS */}
      {subTab === 'terms' ? (
        <section className="flex flex-col gap-4">
          <SectionHeader
            title="Program terms summary"
            subtitle="Clear rules so you always know how referrals, holds, and payouts work."
          />
          <ListGroup>
            {[
              ['Standard commission', `${terms.standardRatePct}% recurring on paid iAgent subscriptions`],
              ['Preferred agency partner', `${terms.preferredRatePct}% recurring — ${terms.preferredQualification}`],
              ['Duration', terms.duration],
              ['Credit packs', 'Excluded initially (rewards apply to subscription revenue only)'],
              ['Hold & minimum', `${terms.holdDays}-day hold · $${terms.minPayoutUsd} minimum · ${terms.payoutCadence}`],
              ['Payout ownership', terms.payoutOwners],
              ['Attribution window', terms.attributionNote],
              ['Fraud & self-referrals', terms.selfReferralRule],
              ['Agency overrides', terms.agencyOverridesNote],
              ['Tax & FTC disclosure', terms.taxAndDisclosure],
            ].map(([k, v]) => (
              <div key={k} className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                <p className="sm:col-span-4 text-[13px] font-semibold text-[var(--text-primary)]">{k}</p>
                <p className="sm:col-span-8 text-[13px] text-[var(--text-secondary)] leading-relaxed">{v}</p>
              </div>
            ))}
          </ListGroup>
        </section>
      ) : null}

      {/* Share Sheet */}
      <Sheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title="Share your referral link"
        subtitle="Includes a clear FTC-friendly disclosure note."
      >
        <div className="flex flex-col gap-4">
          <textarea
            readOnly
            rows={4}
            className="glass-input resize-none text-[13px]"
            value={promoText}
          />
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => copyText(promoText, 'promo', 'Promo message')}
              className="primary-glass-btn rounded-[14px] h-11 text-[13px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-4 h-4" /> Copy message
            </button>
            <a
              href={`sms:?&body=${encodeURIComponent(promoText)}`}
              className="glass-btn rounded-[14px] h-11 text-[13px] font-medium inline-flex items-center justify-center gap-1.5"
            >
              <MessageSquare className="w-4 h-4" /> Send SMS
            </a>
            <a
              href={`mailto:?subject=${encodeURIComponent('Check out iAgent for life insurance agents')}&body=${encodeURIComponent(promoText)}`}
              className="glass-btn rounded-[14px] h-11 text-[13px] font-medium inline-flex items-center justify-center gap-1.5"
            >
              <Mail className="w-4 h-4" /> Send Email
            </a>
            <a
              href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(promoText)}`}
              target="_blank"
              rel="noreferrer"
              className="glass-btn rounded-[14px] h-11 text-[13px] font-medium inline-flex items-center justify-center gap-1.5"
            >
              <ExternalLink className="w-4 h-4" /> Post on X
            </a>
          </div>
        </div>
      </Sheet>

      {/* Payout Settings Sheet */}
      <Sheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Payout & Whop settings"
        subtitle="Connect your Whop username for native tracking or set your preferred payout method for iAgent-managed commissions."
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="glass-btn rounded-full px-4 h-10 text-[13px] font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingSettings}
              onClick={savePayoutSettings}
              className="primary-glass-btn rounded-full px-5 h-10 text-[13px] font-medium cursor-pointer disabled:opacity-50"
            >
              {savingSettings ? 'Saving…' : 'Save settings'}
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
              Whop username <span className="text-[var(--text-muted)] font-normal">(for native ?a= referral links)</span>
            </label>
            <input
              className="glass-input"
              placeholder="e.g. your_whop_username"
              value={whopUsername}
              onChange={(e) => setWhopUsername(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
              Preferred payout method (for Stripe/manual referrals)
            </label>
            <select
              className="glass-input"
              value={payoutMethod}
              onChange={(e) => setPayoutMethod(e.target.value as AffiliatePayoutMethod)}
            >
              <option value="whop">Whop balance (crypto where supported)</option>
              <option value="crypto_usdc_base">USDC on Base (manual batch)</option>
              <option value="crypto_usdc_solana">USDC on Solana (manual batch)</option>
              <option value="bank_ach">Bank / ACH</option>
              <option value="manual">Manual / Other</option>
            </select>
          </div>

          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
              Payout destination / wallet address
            </label>
            <input
              className="glass-input font-mono text-[12.5px]"
              placeholder={payoutMethod.startsWith('crypto') ? '0x... (Base) or Solana address' : 'Whop email or bank note'}
              value={payoutDestination}
              onChange={(e) => setPayoutDestination(e.target.value)}
            />
            <p className="text-[12px] text-[var(--text-muted)] mt-1.5 leading-snug">
              For your security, payout address changes are reviewed before funds are sent. Do not send bridged tokens — native USDC only.
            </p>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
