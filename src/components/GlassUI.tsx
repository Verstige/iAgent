import React from 'react';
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
      className={`${cls} rounded-[24px] ${onClick ? 'cursor-pointer transition-transform duration-150 active:scale-[0.99]' : ''} ${className}`}
    >
      {children}
    </div>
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
      ? { cls: 'pill-ok', text: label || 'OK', Icon: CheckCircle2 }
      : status === 'depends'
      ? { cls: 'pill-depends', text: label || 'DEPENDS', Icon: HelpCircle }
      : status === 'decline'
      ? { cls: 'pill-decline', text: label || 'DECLINE', Icon: XCircle }
      : { cls: 'pill-neutral', text: label || 'CHECK', Icon: Info };

  const Icon = cfg.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full font-semibold tracking-wide whitespace-nowrap ${cfg.cls} ${
        size === 'xs' ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
      }`}
    >
      <Icon className={size === 'xs' ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
      {cfg.text}
    </span>
  );
}

export function CarrierDot({ carrierId, size = 'md' }: { carrierId: CarrierId; size?: 'sm' | 'md' | 'lg' }) {
  const carrier = CARRIERS[carrierId];
  const dims = size === 'sm' ? 'w-2.5 h-2.5' : size === 'lg' ? 'w-4 h-4' : 'w-3 h-3';
  return (
    <span
      className={`inline-block rounded-full shrink-0 ${dims}`}
      style={{
        background: carrier.accent,
        boxShadow: `0 0 0 3px ${carrier.accentSoft}`,
      }}
    />
  );
}

export function CarrierChip({ carrierId, product }: { carrierId: CarrierId; product?: string }) {
  const carrier = CARRIERS[carrierId];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold"
      style={{
        background: carrier.accentSoft,
        color: carrier.accent,
        border: `1px solid ${carrier.accent}33`,
      }}
    >
      <span className="w-2 h-2 rounded-full" style={{ background: carrier.accent }} />
      {carrier.shortName}
      {product ? <span className="opacity-75 font-medium">· {product}</span> : null}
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
      className="inline-flex items-center rounded-full p-1 gap-0.5 glass-subtle max-w-full overflow-x-auto"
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
            className={`inline-flex items-center gap-1.5 rounded-full font-semibold transition-all duration-200 whitespace-nowrap cursor-pointer ${
              size === 'sm' ? 'px-3 py-1 text-xs' : 'px-3.5 py-1.5 text-[13px]'
            } ${
              active
                ? 'bg-white text-slate-900 shadow-sm dark:bg-white/20 dark:text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {opt.label}
            {opt.badge !== undefined && opt.badge !== 0 ? (
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                  active ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'bg-black/10 dark:bg-white/10'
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
    <div className="fixed top-4 right-4 z-[90] flex flex-col gap-2.5 max-w-[340px] w-[calc(100vw-2rem)] pointer-events-none">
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
            ? 'text-emerald-500'
            : t.tone === 'warning'
            ? 'text-amber-500'
            : t.tone === 'danger'
            ? 'text-rose-500'
            : 'text-sky-500';
        return (
          <div
            key={t.id}
            className="glass-elevated pointer-events-auto rounded-2xl px-4 py-3 flex items-start gap-3 animate-in"
          >
            <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${iconColor}`} />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-[var(--text-primary)] leading-snug">{t.title}</p>
              {t.subtitle ? (
                <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 leading-snug">{t.subtitle}</p>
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
