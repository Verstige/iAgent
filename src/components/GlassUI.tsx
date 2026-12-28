import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, HelpCircle, Info, X, XCircle } from 'lucide-react';
import { CARRIERS } from '../data/carriers';
import type { CarrierId, DecisionStatus, ToastMessage } from '../types';

export function GlassCard({
  children,
  className = '',
  variant = 'default',
  onClick,
}: {
  children: React.ReactNode;
  className?: string;
  variant?: 'default' | 'strong' | 'subtle' | 'elevated';
  onClick?: () => void;
}) {
  const cls =
    variant === 'strong'
      ? 'glass-strong'
      : variant === 'subtle'
      ? 'glass-subtle'
      : variant === 'elevated'
      ? 'glass-elevated'
      : 'glass-surface';

  return (
    <div
      onClick={onClick}
      className={`${cls} rounded-[20px] ${
        onClick
          ? 'cursor-pointer transition-colors duration-150 hover:bg-[var(--glass-bg-strong)] active:scale-[0.995]'
          : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Consistent Apple-style page header with Large Title hierarchy, sentence-case eyebrow,
 * concise subtitle, and right-aligned action slot.
 */
export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  className = '',
}: {
  eyebrow?: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={`flex flex-col sm:flex-row sm:items-end justify-between gap-4 ${className}`}>
      <div className="min-w-0">
        {eyebrow ? (
          <p className="text-[13px] font-medium text-[var(--text-muted)] mb-1">{eyebrow}</p>
        ) : null}
        <h1 className="type-large-title">{title}</h1>
        {subtitle ? (
          <p className="text-[14px] text-[var(--text-secondary)] mt-1.5 max-w-2xl leading-relaxed">
            {subtitle}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div> : null}
    </header>
  );
}

/**
 * Section header for dividing areas with whitespace instead of wrapping everything in cards.
 */
export function SectionHeader({
  title,
  subtitle,
  action,
  className = '',
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-end justify-between gap-3 px-0.5 ${className}`}>
      <div className="min-w-0">
        <h2 className="type-title-2">{title}</h2>
        {subtitle ? (
          <p className="text-[13px] text-[var(--text-muted)] mt-0.5 leading-snug">{subtitle}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/**
 * Hairline-divided grouped list surface (Apple Settings / Health pattern).
 */
export function ListGroup({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`list-group ${className}`}>{children}</div>;
}

/**
 * Consistent quiet empty state.
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-[20px] border border-dashed border-[var(--divider)] px-6 py-10 text-center flex flex-col items-center justify-center gap-2 ${className}`}
    >
      {icon ? <div className="text-[var(--text-muted)] opacity-60 mb-1">{icon}</div> : null}
      <p className="text-[15px] font-semibold text-[var(--text-primary)]">{title}</p>
      {description ? (
        <p className="text-[13px] text-[var(--text-muted)] max-w-sm leading-relaxed">{description}</p>
      ) : null}
      {action ? <div className="mt-2 flex flex-wrap items-center justify-center gap-2">{action}</div> : null}
    </div>
  );
}

/**
 * Unified native-feeling Sheet (bottom sheet on mobile, centered modal or right drawer on desktop).
 */
export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidth = 'max-w-[520px]',
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div
        className="absolute inset-0 bg-black/35 dark:bg-black/60 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={`relative z-10 w-full ${maxWidth} glass-elevated rounded-t-[24px] sm:rounded-[24px] max-h-[90dvh] flex flex-col overflow-hidden animate-sheet`}
      >
        <div className="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20 mx-auto mt-2.5 sm:hidden shrink-0" />
        <div className="px-5 sm:px-6 py-4 border-b border-[var(--divider)] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
              {title}
            </h3>
            {subtitle ? (
              <p className="text-[13px] text-[var(--text-muted)] mt-0.5 leading-snug">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 sm:w-9 sm:h-9 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer shrink-0 transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-5 sm:px-6 py-5 overflow-y-auto flex-1 overscroll-contain safe-pb">{children}</div>
        {footer ? (
          <div className="px-5 sm:px-6 py-3.5 border-t border-[var(--divider)] flex items-center justify-end gap-2 shrink-0 safe-pb">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  );
}

export function StatusPill({
  status,
  label,
  size = 'sm',
}: {
  status: DecisionStatus | 'unlisted';
  label?: string;
  size?: 'xs' | 'sm';
}) {
  const cfg =
    status === 'ok'
      ? { cls: 'pill-ok', text: label || 'Eligible', Icon: CheckCircle2 }
      : status === 'depends'
      ? { cls: 'pill-depends', text: label || 'Depends', Icon: HelpCircle }
      : status === 'decline'
      ? { cls: 'pill-decline', text: label || 'Decline', Icon: XCircle }
      : { cls: 'pill-neutral', text: label || 'Check', Icon: Info };

  const Icon = cfg.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full font-medium whitespace-nowrap ${cfg.cls} ${
        size === 'xs' ? 'px-2 py-0.5 text-[12px]' : 'px-2.5 py-0.5 text-[12px]'
      }`}
    >
      <Icon className={size === 'xs' ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
      {cfg.text}
    </span>
  );
}

export function CarrierDot({ carrierId, size = 'md' }: { carrierId: CarrierId; size?: 'sm' | 'md' | 'lg' }) {
  const carrier = CARRIERS[carrierId];
  const dims = size === 'sm' ? 'w-2 h-2' : size === 'lg' ? 'w-3 h-3' : 'w-2.5 h-2.5';
  return (
    <span
      className={`inline-block rounded-full shrink-0 ${dims}`}
      style={{
        background: carrier.accent,
      }}
    />
  );
}

export function CarrierChip({ carrierId, product }: { carrierId: CarrierId; product?: string }) {
  const carrier = CARRIERS[carrierId];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-medium bg-[var(--pill-bg)] text-[var(--text-secondary)]">
      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: carrier.accent }} />
      <span className="text-[var(--text-primary)]">{carrier.shortName}</span>
      {product ? <span className="text-[var(--text-muted)]">· {product}</span> : null}
    </span>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
}: {
  options: Array<{ value: T; label: string; badge?: number | string }>;
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
}) {
  return (
    <div
      className="inline-flex items-center rounded-[12px] p-1 gap-0.5 bg-[var(--bg-fill)] max-w-full overflow-x-auto"
      role="tablist"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-[9px] font-medium transition-all duration-150 whitespace-nowrap cursor-pointer min-h-[40px] sm:min-h-0 ${
              size === 'sm' ? 'px-3 py-1.5 text-[12.5px] sm:text-[12px]' : 'px-3.5 py-2 sm:py-1.5 text-[13px]'
            } ${
              active
                ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {opt.label}
            {opt.badge !== undefined && opt.badge !== 0 ? (
              <span
                className={`rounded-full px-1.5 text-[12px] font-medium tabular-nums ${
                  active ? 'bg-[var(--bg-fill)] text-[var(--text-secondary)]' : 'opacity-70'
                }`}
              >
                {opt.badge}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function ToastHost({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed top-[max(0.75rem,calc(0.5rem+env(safe-area-inset-top)))] left-1/2 -translate-x-1/2 z-[130] flex flex-col gap-2 max-w-[360px] w-[calc(100vw-2rem)] pointer-events-none">
      {toasts.map((t) => {
        const Icon =
          t.tone === 'success'
            ? CheckCircle2
            : t.tone === 'warning'
            ? AlertTriangle
            : t.tone === 'danger'
            ? XCircle
            : Info;
        const iconColor =
          t.tone === 'success'
            ? 'text-[var(--status-ok)]'
            : t.tone === 'warning'
            ? 'text-[var(--status-warn)]'
            : t.tone === 'danger'
            ? 'text-[var(--status-danger)]'
            : 'text-[var(--text-secondary)]';
        return (
          <div
            key={t.id}
            className="glass-elevated pointer-events-auto rounded-[16px] px-4 py-3 flex items-start gap-3 animate-in"
          >
            <Icon className={`w-[18px] h-[18px] shrink-0 mt-0.5 ${iconColor}`} />
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-semibold text-[var(--text-primary)] leading-snug">{t.title}</p>
              {t.subtitle ? (
                <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5 leading-snug">{t.subtitle}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
