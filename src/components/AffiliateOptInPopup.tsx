import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, CheckCircle2, Handshake, ShieldCheck, Sparkles, X } from 'lucide-react';
import { affiliatesApi } from '../services/affiliatesApi';
import { notificationsApi } from '../services/notificationsApi';
import type { TeamMember } from '../types';

const POPUP_DISMISS_PREFIX = 'iagent_affiliate_popup_dismiss_v1:';
const INITIAL_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const REPEAT_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000; // 30 days after 2nd dismissal

interface LocalDismissRecord {
  dismissedAt: string;
  count: number;
}

function getLocalDismiss(userId: string): LocalDismissRecord | null {
  try {
    const raw = window.localStorage.getItem(`${POPUP_DISMISS_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalDismissRecord;
    return parsed?.dismissedAt ? parsed : null;
  } catch {
    return null;
  }
}

function setLocalDismiss(userId: string, prevCount = 0) {
  try {
    const rec: LocalDismissRecord = {
      dismissedAt: new Date().toISOString(),
      count: prevCount + 1,
    };
    window.localStorage.setItem(`${POPUP_DISMISS_PREFIX}${userId}`, JSON.stringify(rec));
  } catch {
    // ignore storage errors
  }
}

function isWithinCooldown(record: LocalDismissRecord | null, nowMs = Date.now()): boolean {
  if (!record?.dismissedAt) return false;
  const dismissedMs = new Date(record.dismissedAt).getTime();
  if (!Number.isFinite(dismissedMs)) return false;
  const windowMs = record.count >= 2 ? REPEAT_COOLDOWN_MS : INITIAL_COOLDOWN_MS;
  return nowMs < dismissedMs + windowMs;
}

export function AffiliateOptInPopup({
  activeUser,
  isCloud,
  currentTab,
  onGoToAffiliates,
  forceOpen = false,
  onCloseForce,
}: {
  activeUser: TeamMember;
  isCloud: boolean;
  currentTab: string;
  onGoToAffiliates: () => void;
  forceOpen?: boolean;
  onCloseForce?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [dismissCount, setDismissCount] = useState(0);

  const handleDismiss = useCallback(() => {
    setOpen(false);
    onCloseForce?.();
    if (!forceOpen) {
      setLocalDismiss(activeUser.id, dismissCount);
      if (isCloud) {
        notificationsApi.dismissAffiliatePopup().catch(() => {});
      }
    }
  }, [activeUser.id, dismissCount, forceOpen, isCloud, onCloseForce]);

  const handleExplore = useCallback(() => {
    setOpen(false);
    onCloseForce?.();
    if (!forceOpen) {
      setLocalDismiss(activeUser.id, dismissCount);
      if (isCloud) {
        notificationsApi.dismissAffiliatePopup().catch(() => {});
      }
    }
    onGoToAffiliates();
  }, [activeUser.id, dismissCount, forceOpen, isCloud, onCloseForce, onGoToAffiliates]);

  useEffect(() => {
    if (forceOpen) return;
    // Never show during onboarding, to affiliateOnly accounts, or while already on the Affiliates page
    if (activeUser.affiliateOnly) return;
    if (isCloud && !activeUser.onboardingCompleted && !activeUser.isAdmin) return;
    if (currentTab === 'affiliates') return;

    const local = getLocalDismiss(activeUser.id);
    if (isWithinCooldown(local)) return;

    let cancelled = false;
    let timer: number | undefined;

    (async () => {
      let nextCount = local?.count || 0;
      if (isCloud) {
        try {
          const [popupState, affMe] = await Promise.all([
            notificationsApi.getAffiliatePopupState(),
            affiliatesApi.getMe().catch(() => null),
          ]);
          if (cancelled) return;
          nextCount = popupState.dismissCount || 0;
          if (!popupState.shouldShow) return;

          // Double-check against live /api/affiliates/me so opted-in affiliates NEVER see it
          const profile = affMe?.profile as
            | {
                optedIn?: boolean;
                affiliateOptedIn?: boolean;
                isOptedIn?: boolean;
                whopUsername?: string;
                whopAffiliateId?: string;
              }
            | undefined;
          const isAffiliate =
            profile?.optedIn === true ||
            profile?.affiliateOptedIn === true ||
            profile?.isOptedIn === true ||
            Boolean(profile?.whopUsername?.trim()) ||
            Boolean(profile?.whopAffiliateId?.trim()) ||
            (Number(affMe?.stats?.totalReferrals) || 0) > 0;
          if (isAffiliate) return;
        } catch {
          // If server state check fails, avoid nagging the user
          return;
        }
      }

      // Gentle delay so it never interrupts sign-in or initial navigation
      timer = window.setTimeout(() => {
        if (!cancelled) {
          setDismissCount(nextCount);
          setOpen(true);
        }
      }, isCloud ? 3200 : 2500);
    })();

    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [activeUser.id, activeUser.affiliateOnly, activeUser.onboardingCompleted, activeUser.isAdmin, isCloud, currentTab, forceOpen]);

  const isVisible = forceOpen || open;

  useEffect(() => {
    if (!isVisible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleDismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isVisible, handleDismiss]);

  if (!isVisible) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[125] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Affiliate Program Invitation"
    >
      <div
        className="absolute inset-0 bg-black/38 dark:bg-black/62 backdrop-blur-md"
        onClick={handleDismiss}
        aria-hidden="true"
      />
      <div
        data-testid="affiliate-optin-popup"
        className="relative z-10 w-full sm:max-w-[460px] glass-elevated rounded-t-[28px] sm:rounded-[28px] overflow-hidden animate-sheet"
      >
        <div className="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20 mx-auto mt-2.5 sm:hidden" />

        {/* Header */}
        <div className="px-6 pt-5 pb-2 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-[14px] bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Handshake className="w-5 h-5" strokeWidth={1.9} />
            </div>
            <div>
              <p className="text-[12px] font-medium text-[var(--text-muted)] inline-flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> Partner Program
              </p>
              <h2 className="text-[19px] font-bold tracking-tight text-[var(--text-primary)] leading-tight mt-0.5">
                Become an iAgent Affiliate
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            className="w-8 h-8 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer transition-colors shrink-0"
            aria-label="Dismiss affiliate invitation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-4 flex flex-col gap-4">
          <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
            Share iAgent with agents in your network and earn recurring monthly commissions — all tracked automatically in one place.
          </p>

          <div className="rounded-[18px] bg-[var(--bg-fill)] border border-[var(--glass-border-outer)] p-4 flex flex-col gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-[17px] h-[17px] text-[var(--status-ok)] shrink-0 mt-0.5" />
              <div>
                <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                  20% recurring commission
                </p>
                <p className="text-[12.5px] text-[var(--text-muted)] leading-snug">
                  Up to 25% for preferred partners on every active subscription referral.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-[17px] h-[17px] text-[var(--text-primary)] shrink-0 mt-0.5" />
              <div>
                <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                  Unified Whop billing &amp; payouts
                </p>
                <p className="text-[12.5px] text-[var(--text-muted)] leading-snug">
                  When you opt in, your subscription runs through Whop instead of Stripe so tracking, tax forms, and payouts stay in one place. Credit top-ups remain on Stripe.
                </p>
              </div>
            </div>
          </div>

          <p className="text-[12px] text-[var(--text-muted)] leading-snug px-0.5">
            iAgent never collects bank or tax details — Whop manages everything securely once you activate.
          </p>
        </div>

        {/* Footer Actions */}
        <div className="px-6 pb-6 pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5 safe-pb">
          <button
            type="button"
            onClick={handleDismiss}
            data-testid="affiliate-popup-dismiss"
            className="glass-btn rounded-full px-4 py-2.5 text-[13.5px] font-medium cursor-pointer sm:flex-1"
          >
            Maybe later
          </button>
          <button
            type="button"
            onClick={handleExplore}
            data-testid="affiliate-popup-cta"
            className="primary-glass-btn rounded-full px-5 py-2.5 text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer sm:flex-[1.5]"
          >
            Explore affiliate program
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
