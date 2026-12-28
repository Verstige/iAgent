import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  ExternalLink,
  RotateCcw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatRemainingTime,
  getChatGptPhasePresentation,
  sanitizeVerificationUri,
  type ChatGptConnectMode,
  type ChatGptConnectPhase,
} from './chatGptConnectState';
import './chatGptConnectSplash.css';

export type { ChatGptConnectMode, ChatGptConnectPhase } from './chatGptConnectState';

export interface ChatGptConnectSplashProps {
  open: boolean;
  phase: ChatGptConnectPhase;
  mode?: ChatGptConnectMode;
  userCode?: string;
  verificationUri?: string;
  accountLabel?: string;
  error?: string;
  progress?: number;
  expiresAt?: number;
  autoCloseOnSuccessMs?: number;
  onOpenVerification?: () => void;
  onCopyCode?: (code: string) => void;
  onSubmitCode?: (code: string) => void;
  onRetry?: () => void;
  onCancel?: () => void;
  onClose?: () => void;
}

/**
 * Authentic geometric OpenAI / ChatGPT blossom knot vector mark.
 */
export function ChatGptLogoMark({
  className = 'w-10 h-10',
  label = 'ChatGPT logo',
}: {
  className?: string;
  label?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      role="img"
      aria-label={label}
      className={className}
    >
      <path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z" />
    </svg>
  );
}

/** One persistent SVG scene, interpolated on the display clock across phases. */
function ConnectionMotion({ phase }: { phase: ChatGptConnectPhase }) {
  const scene = useRef<SVGSVGElement>(null);
  const target = useRef(phase);
  useEffect(() => { target.current = phase; }, [phase]);
  useEffect(() => {
    const svg = scene.current;
    if (!svg) return;
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let previous = 0;
    let elapsed = 0;
    let settled = 0;
    const draw = (time: number) => {
      const dt = previous ? Math.min(time - previous, 40) : 16;
      previous = time;
      if (!document.hidden) elapsed += dt;
      const success = target.current === 'success' ? 1 : 0;
      settled = media.matches ? success : settled + (success - settled) * (1 - Math.exp(-dt / 320));
      const t = media.matches ? 0 : elapsed / 1000;
      svg.querySelectorAll<SVGGElement>('[data-petal]').forEach((petal, i) => {
        const a = i * 60;
        const spread = (1 - settled) * (3 + Math.sin(t * 2 + i * .7) * 2);
        petal.setAttribute('transform', `rotate(${a} 60 60) translate(0 ${-spread}) rotate(${(1 - settled) * Math.sin(t * 1.5) * 8} 60 60)`);
      });
      svg.style.transform = `rotate(${(1 - settled) * Math.sin(t * .65) * 12}deg) scale(${1 + (1 - settled) * Math.sin(t * 2) * .025})`;
      svg.style.opacity = String(.65 + settled * .35);
      if (!media.matches) frame = requestAnimationFrame(draw);
    };
    const restart = () => { cancelAnimationFrame(frame); previous = 0; frame = requestAnimationFrame(draw); };
    media.addEventListener('change', restart);
    restart();
    return () => { cancelAnimationFrame(frame); media.removeEventListener('change', restart); };
  }, []);
  return <svg ref={scene} className="cgpt-morph-scene" viewBox="0 0 120 120" aria-hidden="true">
    {Array.from({ length: 6 }, (_, i) => <g key={i} data-petal="">
      <path d="M60 26 C82 13 102 33 91 52 L72 85 C68 92 57 92 53 85 L38 59"
        fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </g>)}
  </svg>;
}

/**
 * Full-screen Liquid Glass splash overlay shown while connecting a user's ChatGPT account.
 * Respects html.dark, prefers-reduced-motion, and iOS/Android mobile safe areas.
 */
export function ChatGptConnectSplash({
  open,
  phase,
  mode = 'device-code',
  userCode,
  verificationUri,
  accountLabel,
  error,
  progress,
  expiresAt,
  autoCloseOnSuccessMs = 1500,
  onOpenVerification,
  onCopyCode,
  onSubmitCode,
  onRetry,
  onCancel,
  onClose,
}: ChatGptConnectSplashProps) {
  const titleId = useId();
  const descId = useId();
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [pasteCode, setPasteCode] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const view = useMemo(
    () =>
      getChatGptPhasePresentation(phase, {
        mode,
        accountLabel,
        error,
        progress,
      }),
    [phase, mode, accountLabel, error, progress]
  );

  const safeUri = useMemo(() => sanitizeVerificationUri(verificationUri), [verificationUri]);
  const copied = Boolean(userCode) && copiedCode === userCode;

  // Lock background scroll while full-screen splash is visible
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Countdown tick only while awaiting user with an expiry timestamp
  useEffect(() => {
    if (!open || !expiresAt || !view.isActive) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open, expiresAt, view.isActive]);

  // Auto-dismiss on success after brief celebratory pause
  useEffect(() => {
    if (!open || phase !== 'success' || !autoCloseOnSuccessMs || autoCloseOnSuccessMs <= 0) {
      return;
    }
    const dismiss = onClose ?? onCancel;
    if (!dismiss) return;
    const timer = window.setTimeout(dismiss, autoCloseOnSuccessMs);
    return () => window.clearTimeout(timer);
  }, [open, phase, autoCloseOnSuccessMs, onClose, onCancel]);

  // Escape key closes or cancels
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (view.canCancel && onCancel) {
        onCancel();
      } else if (onClose) {
        onClose();
      } else if (onCancel) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, view.canCancel, onCancel, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const remaining = expiresAt && view.isActive ? formatRemainingTime(expiresAt, now) : null;
  const handleDismiss = view.canCancel ? onCancel ?? onClose : onClose ?? onCancel;

  const handleCopy = async () => {
    if (!userCode) return;
    const targetCode = userCode;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(targetCode);
      }
    } catch {
      // Clipboard API can fail on restricted contexts; still notify caller.
    }
    onCopyCode?.(targetCode);
    setCopiedCode(targetCode);
    window.setTimeout(() => {
      setCopiedCode((prev) => (prev === targetCode ? null : prev));
    }, 1800);
  };

  const handleOpenLink = () => {
    if (onOpenVerification) {
      onOpenVerification();
      return;
    }
    if (safeUri) {
      window.open(safeUri, '_blank', 'noopener,noreferrer');
    }
  };

  const handleCodeSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = pasteCode.trim();
    if (!cleaned || !onSubmitCode) return;
    onSubmitCode(cleaned);
    setPasteCode('');
  };

  const logoSpinClass =
    phase === 'connecting' || phase === 'verifying'
      ? 'cgpt-logo-spin-fast'
      : phase === 'initiating' || phase === 'awaiting_user'
      ? 'cgpt-logo-spin-slow'
      : '';

  const medallionClass = [
    'cgpt-medallion',
    view.isActive ? 'cgpt-medallion-breathe' : '',
    phase === 'success' ? 'cgpt-medallion-success' : '',
    phase === 'error' ? 'cgpt-medallion-error' : '',
    phase === 'expired' ? 'cgpt-medallion-warning' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const statusBadge =
    phase === 'success' ? (
      <span className="cgpt-status-badge bg-emerald-500" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" className="w-4 h-4" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 13l4 4L19 7" className="cgpt-check-path" />
        </svg>
      </span>
    ) : phase === 'error' ? (
      <span className="cgpt-status-badge bg-rose-500" aria-hidden="true">
        <AlertCircle className="w-4 h-4" />
      </span>
    ) : phase === 'expired' ? (
      <span className="cgpt-status-badge bg-amber-500" aria-hidden="true">
        <Clock className="w-4 h-4" />
      </span>
    ) : phase === 'cancelled' ? (
      <span className="cgpt-status-badge bg-slate-500" aria-hidden="true">
        <XCircle className="w-4 h-4" />
      </span>
    ) : null;

  const arcCircumference = 2 * Math.PI * 48;
  const arcOffset = arcCircumference * (1 - Math.max(0.12, view.progress / 100));

  return createPortal(
    <div
      className="cgpt-splash-root"
      data-tone={view.tone}
      data-phase={phase}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
    >
      {/* Blurred animated aurora backdrop */}
      <div className="cgpt-splash-backdrop" aria-hidden="true">
        <div className="cgpt-orb cgpt-orb-a" />
        <div className="cgpt-orb cgpt-orb-b" />
        <div className="cgpt-orb cgpt-orb-c" />
        <div className="cgpt-splash-grid" />
      </div>

      {/* Liquid Glass splash card */}
      <div className="cgpt-splash-card" data-tone={view.tone}>
        <div className="cgpt-card-rim" aria-hidden="true" />
        {view.isActive ? <div className="cgpt-card-sheen" aria-hidden="true" /> : null}

        {/* Close / Dismiss button */}
        {handleDismiss ? (
          <button
            type="button"
            onClick={handleDismiss}
            aria-label={view.canCancel ? 'Cancel ChatGPT connection' : 'Close'}
            className="absolute top-3.5 right-3.5 z-10 w-11 h-11 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        ) : null}

        {/* Animated ChatGPT Logo medallion */}
        <div className="cgpt-logo-stage">
          <ConnectionMotion phase={phase} />
          {view.isActive ? (
            <>
              <span className="cgpt-pulse-ring cgpt-pulse-ring-active" aria-hidden="true" />
              <span className="cgpt-pulse-ring cgpt-pulse-ring-active cgpt-pulse-ring-delay" aria-hidden="true" />
            </>
          ) : null}

          {phase === 'success' ? (
            <span className="cgpt-success-ripple" aria-hidden="true" />
          ) : null}

          {/* Progress orbital arc */}
          <svg
            viewBox="0 0 104 104"
            className={`cgpt-arc-ring ${phase === 'connecting' || phase === 'verifying' ? 'cgpt-arc-ring-spin' : ''}`}
            aria-hidden="true"
          >
            <circle
              cx="52"
              cy="52"
              r="48"
              fill="none"
              stroke="var(--cgpt-track-bg)"
              strokeWidth="2.25"
            />
            <circle
              cx="52"
              cy="52"
              r="48"
              fill="none"
              stroke="var(--cgpt-accent)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={arcCircumference}
              strokeDashoffset={phase === 'cancelled' ? arcCircumference : arcOffset}
              style={{
                transform: 'rotate(-90deg)',
                transformOrigin: '52px 52px',
                transition: 'stroke-dashoffset 460ms cubic-bezier(0.22, 1, 0.36, 1), stroke 320ms ease',
              }}
            />
          </svg>

          <div className={medallionClass}>
            <ChatGptLogoMark
              className={`w-10 h-10 ${logoSpinClass}`}
              label="ChatGPT"
            />
          </div>

          {statusBadge}
        </div>

        {/* Status copy */}
        <div
          className="text-center px-1"
          aria-live={phase === 'error' || phase === 'expired' ? 'assertive' : 'polite'}
        >
          <p
            className="text-[12px] font-semibold tracking-[0.04em] uppercase mb-1.5"
            style={{ color: view.tone === 'neutral' ? 'var(--text-muted)' : 'var(--cgpt-accent)' }}
          >
            {view.eyebrow}
          </p>
          <h2
            id={titleId}
            className="text-[22px] sm:text-[23px] font-bold tracking-[-0.025em] leading-tight text-[var(--text-primary)]"
          >
            {view.title}
          </h2>
          {phase === 'error' || phase === 'expired' ? (
            <p
              id={descId}
              role="alert"
              className="mt-2.5 text-[13.5px] leading-relaxed text-[var(--text-secondary)] rounded-2xl cgpt-subsurface px-3.5 py-2.5 break-words"
            >
              {view.subtitle}
            </p>
          ) : (
            <p
              id={descId}
              className="mt-2 text-[13.5px] leading-relaxed text-[var(--text-secondary)] break-words"
            >
              {view.subtitle}
            </p>
          )}
        </div>

        {/* Progress track & step indicators */}
        <div className="mt-5 space-y-2.5">
          <div
            className="cgpt-progress-track"
            role="progressbar"
            aria-label="ChatGPT connection progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={view.progress}
          >
            <div
              className={`cgpt-progress-fill ${view.isActive ? 'cgpt-progress-fill-active' : ''}`}
              style={{ width: `${view.progress}%` }}
            />
          </div>

          <ol className="grid grid-cols-3 gap-1.5 pt-0.5" aria-label="Connection steps">
            {view.steps.map((step, index) => {
              const dotClass =
                step.state === 'done'
                  ? 'bg-[var(--cgpt-accent)] text-white border-transparent'
                  : step.state === 'active'
                  ? 'border-[var(--cgpt-accent)] text-[var(--cgpt-accent)] bg-transparent'
                  : step.state === 'error'
                  ? 'bg-[var(--cgpt-accent)] text-white border-transparent'
                  : 'border-[var(--divider)] text-[var(--text-muted)] bg-transparent';

              return (
                <li
                  key={step.id}
                  className="flex items-center justify-center gap-1.5 text-[12px] font-medium"
                >
                  <span
                    className={`w-4 h-4 rounded-full border flex items-center justify-center text-[10px] font-bold shrink-0 ${dotClass}`}
                    aria-hidden="true"
                  >
                    {step.state === 'done' ? (
                      <Check className="w-2.5 h-2.5" strokeWidth={3} />
                    ) : step.state === 'error' ? (
                      <X className="w-2.5 h-2.5" strokeWidth={3} />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <span
                    className={
                      step.state === 'pending'
                        ? 'text-[var(--text-muted)]'
                        : 'text-[var(--text-primary)]'
                    }
                  >
                    {step.label}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Device-code interactive card */}
        {mode === 'device-code' && userCode && view.isActive ? (
          <div className="mt-5 rounded-2xl cgpt-subsurface p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--text-muted)]">
              <span className="font-medium">One-time verification code</span>
              {remaining ? (
                <span className="inline-flex items-center gap-1 tabular-nums font-medium">
                  <Clock className="w-3 h-3" /> {remaining}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <code
                data-testid="chatgpt-device-code"
                className="flex-1 min-w-0 text-center font-mono text-[19px] sm:text-[20px] font-bold tracking-[0.14em] text-[var(--text-primary)] bg-[var(--bg-fill)] rounded-xl py-2.5 px-3 select-all overflow-x-auto"
              >
                {userCode}
              </code>
              <button
                type="button"
                onClick={handleCopy}
                className="glass-btn rounded-xl min-w-[44px] min-h-[44px] px-3 inline-flex items-center justify-center gap-1.5 text-[12.5px] font-semibold cursor-pointer shrink-0"
                aria-label="Copy verification code"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            {safeUri || onOpenVerification ? (
              <button
                type="button"
                onClick={handleOpenLink}
                className="primary-glass-btn w-full rounded-full min-h-[44px] px-4 text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                Open ChatGPT to approve
                <ExternalLink className="w-4 h-4" />
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Auth URL fallback code paste */}
        {mode === 'auth-url' && view.isActive && (safeUri || onOpenVerification || onSubmitCode) ? (
          <div className="mt-5 rounded-2xl cgpt-subsurface p-3.5 space-y-2.5">
            {safeUri || onOpenVerification ? (
              <button
                type="button"
                onClick={handleOpenLink}
                className="primary-glass-btn w-full rounded-full min-h-[44px] px-4 text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                Open OpenAI sign-in
                <ExternalLink className="w-4 h-4" />
              </button>
            ) : null}
            {onSubmitCode ? (
              <form onSubmit={handleCodeSubmit} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={pasteCode}
                  onChange={(e) => setPasteCode(e.target.value)}
                  placeholder="Paste authorization code"
                  autoComplete="off"
                  className="glass-input cgpt-code-input flex-1 min-w-0 min-h-[44px]"
                  aria-label="Paste authorization code"
                />
                <button
                  type="submit"
                  disabled={!pasteCode.trim()}
                  className="glass-btn rounded-xl min-h-[44px] px-4 text-[13px] font-semibold cursor-pointer shrink-0 disabled:opacity-45"
                >
                  Submit
                </button>
              </form>
            ) : null}
          </div>
        ) : null}

        {/* Action footer */}
        <div className="mt-5 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
          {view.canCancel && onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="glass-btn w-full sm:w-auto rounded-full min-h-[44px] px-5 text-[13.5px] font-medium cursor-pointer"
            >
              Cancel
            </button>
          ) : null}

          {phase === 'success' && (onClose || onCancel) ? (
            <button
              type="button"
              onClick={onClose ?? onCancel}
              className="primary-glass-btn w-full sm:w-auto rounded-full min-h-[44px] px-6 text-[13.5px] font-semibold cursor-pointer"
            >
              Continue to Chat
            </button>
          ) : null}

          {view.canRetry ? (
            <>
              {(onClose || onCancel) ? (
                <button
                  type="button"
                  onClick={onClose ?? onCancel}
                  className="glass-btn w-full sm:w-auto rounded-full min-h-[44px] px-5 text-[13.5px] font-medium cursor-pointer"
                >
                  Close
                </button>
              ) : null}
              {onRetry ? (
                <button
                  type="button"
                  onClick={onRetry}
                  className="primary-glass-btn w-full sm:w-auto rounded-full min-h-[44px] px-6 text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Try again
                </button>
              ) : null}
            </>
          ) : null}
        </div>

        {/* Calm trust footnote */}
        <p className="mt-4 flex items-center justify-center gap-1.5 text-[11.5px] sm:text-[12px] text-[var(--text-muted)] text-center whitespace-nowrap">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Direct OpenAI sign-in · your account permissions</span>
        </p>
      </div>
    </div>,
    document.body
  );
}
