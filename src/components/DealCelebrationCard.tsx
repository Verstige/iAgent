import React, { useState } from 'react';
import {
  Award,
  Crown,
  Lock,
  MessageCircle,
  Pin,
  Reply,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
} from 'lucide-react';
import {
  DEAL_CELEBRATION_REACTIONS,
  formatDealCurrency,
  getAgentInitials,
  type DealCardPayload,
  type DealCelebrationStyle,
  type DealTier,
} from '../utils/dealCardFormatting';

export interface DealCardReplyPreview {
  id: string;
  senderName: string;
  avatarData?: string;
}

const TIER_STYLES: Record<
  DealTier,
  {
    ribbon: string;
    glow: string;
    border: string;
    badgeBg: string;
    badgeText: string;
    apText: string;
    avatarRing: string;
    avatarGrad: string;
    confetti: string[];
  }
> = {
  emerald: {
    ribbon: 'from-emerald-400 via-teal-400 to-cyan-400',
    glow: 'radial-gradient(ellipse 80% 60% at 88% 0%, rgba(16,185,129,0.22), transparent 65%), radial-gradient(ellipse 55% 50% at 0% 100%, rgba(20,184,166,0.12), transparent 70%)',
    border: 'border-emerald-500/25 dark:border-emerald-400/25',
    badgeBg: 'bg-emerald-500/12 dark:bg-emerald-400/15',
    badgeText: 'text-emerald-700 dark:text-emerald-300',
    apText: 'text-emerald-700 dark:text-emerald-300',
    avatarRing: 'ring-emerald-400/50',
    avatarGrad: 'from-emerald-500 to-teal-600',
    confetti: ['#10b981', '#14b8a6', '#34d399', '#fbbf24', '#38bdf8'],
  },
  sapphire: {
    ribbon: 'from-sky-400 via-blue-500 to-teal-400',
    glow: 'radial-gradient(ellipse 80% 60% at 88% 0%, rgba(14,165,233,0.24), transparent 65%), radial-gradient(ellipse 55% 50% at 0% 100%, rgba(59,130,246,0.13), transparent 70%)',
    border: 'border-sky-500/25 dark:border-sky-400/25',
    badgeBg: 'bg-sky-500/12 dark:bg-sky-400/15',
    badgeText: 'text-sky-700 dark:text-sky-300',
    apText: 'text-sky-700 dark:text-sky-300',
    avatarRing: 'ring-sky-400/55',
    avatarGrad: 'from-sky-500 to-blue-600',
    confetti: ['#0ea5e9', '#3b82f6', '#2dd4bf', '#fbbf24', '#a78bfa'],
  },
  violet: {
    ribbon: 'from-violet-400 via-fuchsia-500 to-indigo-400',
    glow: 'radial-gradient(ellipse 80% 60% at 88% 0%, rgba(139,92,246,0.25), transparent 65%), radial-gradient(ellipse 55% 50% at 0% 100%, rgba(217,70,239,0.13), transparent 70%)',
    border: 'border-violet-500/25 dark:border-violet-400/30',
    badgeBg: 'bg-violet-500/12 dark:bg-violet-400/15',
    badgeText: 'text-violet-700 dark:text-violet-300',
    apText: 'text-violet-700 dark:text-violet-300',
    avatarRing: 'ring-violet-400/55',
    avatarGrad: 'from-violet-500 to-fuchsia-600',
    confetti: ['#8b5cf6', '#d946ef', '#38bdf8', '#fbbf24', '#34d399'],
  },
  gold: {
    ribbon: 'from-amber-300 via-yellow-400 to-orange-400',
    glow: 'radial-gradient(ellipse 80% 65% at 88% 0%, rgba(245,158,11,0.28), transparent 65%), radial-gradient(ellipse 60% 50% at 0% 100%, rgba(251,146,60,0.15), transparent 70%)',
    border: 'border-amber-500/35 dark:border-amber-400/35',
    badgeBg: 'bg-amber-500/15 dark:bg-amber-400/18',
    badgeText: 'text-amber-800 dark:text-amber-200',
    apText: 'text-amber-700 dark:text-amber-300',
    avatarRing: 'ring-amber-400/70',
    avatarGrad: 'from-amber-500 to-orange-600',
    confetti: ['#f59e0b', '#fbbf24', '#fb923c', '#34d399', '#f472b6'],
  },
};

function resolveTheme(card: DealCardPayload, overrideStyle?: DealCelebrationStyle) {
  const style = overrideStyle || card.celebrationStyle || 'spotlight';
  if (style === 'gold') return TIER_STYLES.gold;
  if (style === 'aurora') {
    return {
      ...TIER_STYLES[card.tier || 'emerald'],
      ribbon: 'from-emerald-400 via-cyan-400 to-violet-500',
      glow: 'radial-gradient(ellipse 75% 60% at 85% 0%, rgba(16,185,129,0.22), transparent 62%), radial-gradient(ellipse 70% 60% at 15% 100%, rgba(139,92,246,0.18), transparent 68%)',
    };
  }
  return TIER_STYLES[card.tier || 'emerald'];
}

const CONFETTI_PARTICLES = [
  { x: '-42px', y: '-34px', r: '-25deg', s: 1 },
  { x: '-18px', y: '-48px', r: '18deg', s: 0.9 },
  { x: '12px', y: '-50px', r: '-12deg', s: 1.05 },
  { x: '38px', y: '-36px', r: '32deg', s: 0.85 },
  { x: '54px', y: '-14px', r: '45deg', s: 0.8 },
  { x: '-56px', y: '-12px', r: '-40deg', s: 0.8 },
  { x: '26px', y: '-22px', r: '15deg', s: 0.7 },
  { x: '-26px', y: '-22px', r: '-15deg', s: 0.75 },
];

export function DealCelebrationCard({
  card,
  createdAt,
  reactions = {},
  currentUserId,
  agentAvatarFallback,
  replies = [],
  isPinned = false,
  isNew = false,
  compact = false,
  canPost = true,
  canPin = false,
  canDelete = false,
  styleOverride,
  onToggleReaction,
  onReply,
  onTogglePin,
  onDelete,
}: {
  card: DealCardPayload;
  createdAt?: string;
  reactions?: Record<string, string[]>;
  currentUserId: string;
  agentAvatarFallback?: string;
  replies?: DealCardReplyPreview[];
  isPinned?: boolean;
  isNew?: boolean;
  compact?: boolean;
  canPost?: boolean;
  canPin?: boolean;
  canDelete?: boolean;
  styleOverride?: DealCelebrationStyle;
  onToggleReaction?: (emoji: string) => void;
  onReply?: () => void;
  onTogglePin?: () => void;
  onDelete?: () => void;
}) {
  const theme = resolveTheme(card, styleOverride);
  const avatarSrc = card.agent.avatarData || agentAvatarFallback || '';
  const [burstCount, setBurstCount] = useState(0);
  const burstKey = (isNew ? 1 : 0) + burstCount;

  const handleCelebrate = (emoji: string) => {
    const alreadyReacted = (reactions[emoji] || []).includes(currentUserId);
    if (!alreadyReacted) {
      setBurstCount((k) => k + 1);
    }
    onToggleReaction?.(emoji);
  };

  const formattedTime = createdAt
    ? new Date(createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : '';

  const activeReactions = Object.entries(reactions).filter(
    ([, uids]) => Array.isArray(uids) && uids.length > 0
  );

  const hasAp = card.annualizedPremium > 0;
  const roleLabel =
    card.agent.role === 'owner'
      ? 'Owner'
      : card.agent.role === 'leader'
      ? 'Leader'
      : 'Producer';

  const uniqueRepliers = replies.reduce<DealCardReplyPreview[]>((acc, r) => {
    if (!acc.some((x) => x.senderName === r.senderName) && acc.length < 4) acc.push(r);
    return acc;
  }, []);

  const effectiveTier: DealTier =
    (styleOverride || card.celebrationStyle) === 'gold' ? 'gold' : card.tier || 'emerald';
  const effectiveStyle = styleOverride || card.celebrationStyle || 'spotlight';

  return (
    <article
      data-tier={effectiveTier}
      data-style={effectiveStyle}
      className={`deal-card group/deal relative w-full ${
        compact ? '' : 'max-w-[660px]'
      } rounded-[22px] border bg-[var(--bg-elevated)] overflow-hidden shadow-[0_12px_34px_-18px_rgba(0,0,0,0.22)] transition-transform duration-200`}
      style={{
        borderColor: 'var(--deal-border)',
        backgroundImage: 'var(--deal-glow)',
      }}
      aria-label={`${card.agent.name} closed a ${formatDealCurrency(card.annualizedPremium)} AP policy`}
    >
      {/* Top Celebration Shimmer Ribbon */}
      <div className={`h-[4px] w-full bg-gradient-to-r ${theme.ribbon} deal-card-shimmer`} />

      {/* Micro Confetti Burst (CSS only, prefers-reduced-motion safe) */}
      {burstKey > 0 ? (
        <div
          key={burstKey}
          className="pointer-events-none absolute right-14 top-12 z-20"
          aria-hidden="true"
        >
          {CONFETTI_PARTICLES.map((p, i) => (
            <span
              key={i}
              className="deal-confetti-dot"
              style={
                {
                  '--dx': p.x,
                  '--dy': p.y,
                  '--rot': p.r,
                  '--scale': p.s,
                  backgroundColor: theme.confetti[i % theme.confetti.length],
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      ) : null}

      <div className={`${compact ? 'p-4' : 'p-4 sm:p-5'} relative z-10`}>
        {/* Top Metadata & Privacy Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] whitespace-nowrap"
              style={{ backgroundColor: 'var(--deal-badge-bg)', color: 'var(--deal-badge-fg)' }}
            >
              {effectiveTier === 'gold' ? (
                <Trophy className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
              )}
              {card.headline || 'Policy Issued'}
            </span>
            {card.milestoneBadge ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-fill)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] whitespace-nowrap">
                <Award className="w-3 h-3 shrink-0" />
                {card.milestoneBadge}
              </span>
            ) : null}
            {isPinned ? (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap"
                style={{ backgroundColor: 'var(--deal-pinned-bg)', color: 'var(--deal-pinned-fg)' }}
              >
                <Pin className="w-2.5 h-2.5 shrink-0" /> Pinned
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            <span
              className="inline-flex items-center gap-1 rounded-full border border-[var(--divider)] bg-[var(--bg-base)]/80 px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)] whitespace-nowrap"
              title="Visible only to your agency team. Last name, phone, email, address, DOB, SSN, bank, health info, and policy # are never shared."
            >
              <ShieldCheck className="w-3 h-3 text-emerald-600 shrink-0" />
              Agency only
            </span>
            {formattedTime ? (
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                {formattedTime}
              </span>
            ) : null}
            {!compact && (canPin || canDelete) ? (
              <div className="flex items-center gap-0.5 opacity-100 md:opacity-0 md:group-hover/deal:opacity-100 md:focus-within:opacity-100 transition-opacity ml-0.5">
                {canPin && onTogglePin ? (
                  <button
                    type="button"
                    onClick={onTogglePin}
                    className="w-9 h-9 md:w-6 md:h-6 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-muted)] cursor-pointer"
                    title={isPinned ? 'Unpin deal card' : 'Pin deal card'}
                    aria-label={isPinned ? 'Unpin deal card' : 'Pin deal card'}
                  >
                    <Pin className="w-3.5 h-3.5 md:w-3 md:h-3" />
                  </button>
                ) : null}
                {canDelete && onDelete ? (
                  <button
                    type="button"
                    onClick={onDelete}
                    className="w-9 h-9 md:w-6 md:h-6 rounded-full hover:bg-rose-500/15 flex items-center justify-center text-[var(--status-danger)] cursor-pointer"
                    title="Delete deal card"
                    aria-label="Delete deal card"
                  >
                    <Trash2 className="w-3.5 h-3.5 md:w-3 md:h-3" />
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {/* Hero Row: Container-aware (stacks cleanly inside narrow chat panes, side-by-side when wide) */}
        <div className="deal-card-hero">
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <div className="relative shrink-0">
              <div
                className={`w-13 h-13 rounded-[17px] ring-2 ${theme.avatarRing} bg-gradient-to-br ${theme.avatarGrad} text-white flex items-center justify-center text-[16px] font-bold overflow-hidden shadow-md`}
              >
                {avatarSrc ? (
                  <img
                    src={avatarSrc}
                    alt={card.agent.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  getAgentInitials(card.agent.name)
                )}
              </div>
              <span
                className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-gradient-to-br ${theme.ribbon} ring-2 ring-[var(--bg-elevated)] flex items-center justify-center text-white shadow-sm`}
                aria-hidden="true"
              >
                <Crown className="w-2.5 h-2.5" />
              </span>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="text-[16.5px] font-bold tracking-tight text-[var(--text-primary)] leading-tight">
                  {card.agent.name}
                </h3>
                <span className="rounded-full bg-[var(--bg-fill)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] whitespace-nowrap">
                  {roleLabel}
                </span>
              </div>
              <p className="text-[13px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                {card.clientFirstName ? (
                  <>
                    Closed a policy for{' '}
                    <span className="font-semibold text-[var(--text-primary)]">
                      {card.clientFirstName}
                    </span>
                  </>
                ) : (
                  <>Closed a new issued policy</>
                )}
                {card.agencyName ? (
                  <span className="text-[var(--text-muted)]"> · {card.agencyName}</span>
                ) : null}
              </p>
            </div>
          </div>

          {/* Monumental AP Counter */}
          <div className="deal-card-ap-box shrink-0">
            {hasAp ? (
              <>
                <div className="flex items-baseline gap-1.5 deal-card-ap-value">
                  <span
                    className="text-[30px] sm:text-[34px] font-extrabold leading-none tracking-[-0.04em] tabular-nums"
                    style={{ color: 'var(--deal-ap-fg)' }}
                  >
                    {formatDealCurrency(card.annualizedPremium, 0)}
                  </span>
                  <span className="text-[12px] font-bold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                    AP
                  </span>
                </div>
                <p className="text-[12.5px] font-medium text-[var(--text-muted)] tabular-nums mt-1">
                  {formatDealCurrency(card.monthlyPremium, 2)}/mo premium
                </p>
              </>
            ) : (
              <span
                className="text-[20px] font-bold tracking-tight"
                style={{ color: 'var(--deal-ap-fg)' }}
              >
                Issued
              </span>
            )}
          </div>
        </div>

        {/* Metadata Chip Strip (carrier accent, product, coverage, state) */}
        {card.carrier || card.productName || card.coverageAmount || card.state ? (
          <div className="flex flex-wrap items-center gap-2 mt-4 pt-3.5 border-t border-[var(--divider)]">
            {card.carrier ? (
              <span className="inline-flex items-center gap-2 rounded-full border border-[var(--divider)] bg-[var(--bg-base)]/80 px-3 py-1 text-[12px] font-semibold text-[var(--text-primary)] whitespace-nowrap">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: card.carrier.accent || '#10b981' }}
                />
                {card.carrier.name}
              </span>
            ) : null}
            {card.productName ? (
              <span className="inline-flex items-center rounded-full bg-[var(--bg-fill)] px-3 py-1 text-[12px] font-medium text-[var(--text-primary)] whitespace-nowrap">
                {card.productName}
              </span>
            ) : null}
            {card.coverageAmount && card.coverageAmount > 0 ? (
              <span className="inline-flex items-center rounded-full bg-[var(--bg-fill)] px-3 py-1 text-[12px] font-medium text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                {formatDealCurrency(card.coverageAmount, 0)} coverage
              </span>
            ) : null}
            {card.state ? (
              <span className="inline-flex items-center rounded-full bg-[var(--bg-fill)] px-2.5 py-1 text-[11.5px] font-semibold tracking-wide text-[var(--text-secondary)] whitespace-nowrap">
                {card.state}
              </span>
            ) : null}
            {!card.clientFirstName ? (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-fill)]/75 px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)] whitespace-nowrap"
                title="Client name hidden by your agency privacy settings"
              >
                <Lock className="w-2.5 h-2.5 shrink-0" /> Client private
              </span>
            ) : null}
          </div>
        ) : null}

        {/* Interactive Celebration Footer: Reactions & Threaded Replies */}
        {!compact ? (
          <div className="flex flex-wrap items-center justify-between gap-2.5 mt-4 pt-3 border-t border-[var(--divider)]">
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Show active reaction chips with counts */}
              {activeReactions.map(([emoji, uids]) => {
                const mine = uids.includes(currentUserId);
                return (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handleCelebrate(emoji)}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12.5px] transition-all cursor-pointer active:scale-95 ${
                      mine
                        ? 'font-semibold shadow-sm'
                        : 'border-[var(--divider)] bg-[var(--bg-base)]/80 text-[var(--text-secondary)] hover:bg-[var(--bg-fill-hover)]'
                    }`}
                    style={
                      mine
                        ? {
                            borderColor: 'var(--deal-react-border)',
                            backgroundColor: 'var(--deal-react-bg)',
                            color: 'var(--deal-react-fg)',
                          }
                        : undefined
                    }
                  >
                    <span>{emoji}</span>
                    <span className="tabular-nums text-[11.5px]">{uids.length}</span>
                  </button>
                );
              })}

              {/* Quick one-tap celebration emojis not yet shown */}
              <div className="inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-fill)]/75 p-0.5">
                {DEAL_CELEBRATION_REACTIONS.filter(
                  (emoji) => !(reactions[emoji] && reactions[emoji].length > 0)
                ).map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handleCelebrate(emoji)}
                    className="w-10 h-10 md:w-7 md:h-7 rounded-full hover:bg-[var(--bg-elevated)] text-[16px] md:text-[14px] flex items-center justify-center cursor-pointer transition-transform hover:scale-115 active:scale-95"
                    title={`Celebrate with ${emoji}`}
                    aria-label={`React with ${emoji}`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>

            {canPost && onReply ? (
              <button
                type="button"
                onClick={onReply}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--divider)] bg-[var(--bg-base)]/85 hover:bg-[var(--bg-fill-hover)] px-3.5 min-h-[40px] md:min-h-0 md:px-3 py-1.5 text-[13px] md:text-[12px] font-semibold text-[var(--text-primary)] cursor-pointer transition-colors shrink-0"
              >
                {uniqueRepliers.length > 0 ? (
                  <span className="flex -space-x-1.5">
                    {uniqueRepliers.map((r) => (
                      <span
                        key={r.id}
                        className="w-4.5 h-4.5 rounded-full ring-2 ring-[var(--bg-elevated)] bg-[var(--bg-fill-hover)] text-[8.5px] font-bold flex items-center justify-center overflow-hidden"
                      >
                        {r.avatarData ? (
                          <img src={r.avatarData} alt="" className="w-full h-full object-cover" />
                        ) : (
                          getAgentInitials(r.senderName)
                        )}
                      </span>
                    ))}
                  </span>
                ) : (
                  <MessageCircle className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                )}
                <span>
                  {replies.length > 0
                    ? `${replies.length} ${replies.length === 1 ? 'reply' : 'replies'}`
                    : 'Reply'}
                </span>
                <Reply className="w-3 h-3 text-[var(--text-muted)]" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}
