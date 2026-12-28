/**
 * Adapted from DaystackOS / DEV-BOT (Apache License 2.0) — see /NOTICE.
 * Liquid Glass overlays for Gmail MCP setup instructions, Keyboard Shortcuts, and Sender Rules.
 */
import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Link2,
  Mail,
  ShieldCheck,
  Trash2,
  Unplug,
  X,
} from 'lucide-react';
import type { MailRule, MailStatus } from './mailUtils';

const SHORTCUTS = [
  ['j / k', 'Next / previous conversation'],
  ['Enter', 'Open conversation'],
  ['f', 'Toggle Focus triage deck'],
  ['c', 'Compose new email'],
  ['r', 'Reply inline'],
  ['e', 'Archive / move to Inbox'],
  ['s', 'Star / unstar'],
  ['h', 'Snooze (later today)'],
  ['u', 'Mark read / unread'],
  ['/', 'Focus search'],
  ['?', 'Show keyboard shortcuts'],
  ['Esc', 'Close / clear selection'],
] as const;

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-elevated w-full max-w-sm rounded-[24px] p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[16px] font-semibold">Keyboard shortcuts</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--bg-fill)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="divide-y divide-[var(--divider)]">
          {SHORTCUTS.map(([keys, label]) => (
            <div key={keys} className="flex items-center justify-between py-2 text-[13px]">
              <span className="text-[var(--text-secondary)]">{label}</span>
              <kbd className="rounded-md border border-[var(--divider)] bg-[var(--bg-fill)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text-primary)]">
                {keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function RulesDialog({
  open,
  rules,
  onClose,
  onCreate,
  onRemove,
}: {
  open: boolean;
  rules: MailRule[];
  onClose: () => void;
  onCreate: (input: { matchType: 'sender' | 'domain'; matchValue: string; action: 'block' | 'archive' | 'newsletters' | 'important' }) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}) {
  const [matchType, setMatchType] = useState<'sender' | 'domain'>('sender');
  const [matchValue, setMatchValue] = useState('');
  const [action, setAction] = useState<'block' | 'archive' | 'newsletters' | 'important'>('newsletters');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!matchValue.trim() || busy) return;
    setBusy(true);
    try {
      await onCreate({ matchType, matchValue: matchValue.trim(), action });
      setMatchValue('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Sender rules"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-elevated w-full max-w-lg rounded-[24px] p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-[16px] font-semibold">Sender triage rules</h2>
            <p className="text-[12px] text-[var(--text-muted)]">Automatically route incoming senders or domains.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--bg-fill)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => void handleAdd(e)}>
          <select
            aria-label="Match type"
            className="glass-input sm:w-28"
            value={matchType}
            onChange={(e) => setMatchType(e.target.value as 'sender' | 'domain')}
          >
            <option value="sender">Sender</option>
            <option value="domain">Domain</option>
          </select>
          <input
            className="glass-input flex-1"
            placeholder={matchType === 'domain' ? 'example.com' : 'news@example.com'}
            value={matchValue}
            onChange={(e) => setMatchValue(e.target.value)}
          />
          <select
            aria-label="Action"
            className="glass-input sm:w-32"
            value={action}
            onChange={(e) => setAction(e.target.value as typeof action)}
          >
            <option value="important">Important</option>
            <option value="newsletters">Newsletters</option>
            <option value="archive">Archive</option>
            <option value="block">Block</option>
          </select>
          <button type="submit" disabled={busy} className="primary-glass-btn rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer">
            Add
          </button>
        </form>

        <div className="mt-4 max-h-60 divide-y divide-[var(--divider)] overflow-auto">
          {rules.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-[var(--text-muted)]">No rules created yet.</p>
          ) : (
            rules.map((rule) => (
              <div key={rule.id} className="flex items-center justify-between gap-2 py-2.5 text-[13px]">
                <div className="min-w-0">
                  <span className="font-medium text-[var(--text-primary)]">{rule.match_value}</span>
                  <span className="ml-2 rounded-full bg-[var(--bg-fill)] px-2 py-0.5 text-[11px] text-[var(--text-muted)] capitalize">
                    {rule.match_type} → {rule.action}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label={`Delete rule ${rule.match_value}`}
                  onClick={() => void onRemove(rule.id)}
                  className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function GmailConnectModal({
  open,
  status,
  isCloud,
  connecting,
  testing,
  onClose,
  onConnect,
  onDisconnect,
  onEnableMcp,
  onSendTest,
}: {
  open: boolean;
  status: MailStatus | null;
  isCloud: boolean;
  connecting: boolean;
  testing?: boolean;
  onClose: () => void;
  onConnect: () => void;
  onDisconnect: () => void;
  onEnableMcp: () => void;
  onSendTest?: () => void;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  if (!open || !status) return null;

  async function handleCopy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Connect Gmail via Composio MCP"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-elevated flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-[24px] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--divider)] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--bg-fill)]">
              <Mail className="h-5 w-5 text-[var(--text-primary)]" />
            </div>
            <div>
              <h2 className="text-[16px] font-semibold leading-tight">{status.setupGuide.title}</h2>
              <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">Per-user OAuth &amp; Gmail MCP via Composio</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup modal"
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--bg-fill)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Status Card */}
          <div
            className={`rounded-2xl border p-4 ${
              status.connected
                ? 'border-[var(--status-ok-border)] bg-[var(--status-ok-bg)]'
                : status.configured
                  ? 'border-[var(--divider)] bg-[var(--bg-fill)]'
                  : 'border-[var(--status-warn-border)] bg-[var(--status-warn-bg)]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {status.connected ? (
                  <CheckCircle2 className="h-5 w-5 text-[var(--status-ok)]" />
                ) : (
                  <ShieldCheck className="h-5 w-5 text-[var(--text-secondary)]" />
                )}
                <div>
                  <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                    {status.connected
                      ? `Connected${status.accountEmail ? `: ${status.accountEmail}` : ''}`
                      : status.configured
                        ? 'Ready to connect your Gmail'
                        : 'Awaiting Composio API configuration'}
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    {status.connected
                      ? status.mcpEnabled
                        ? 'Gmail MCP active — reading, labeling, composing & replying enabled.'
                        : 'OAuth connected. Click Enable MCP Session to activate agent mail tools.'
                      : !isCloud
                        ? 'Sign into your cloud iAgent account to authorize a live Gmail mailbox.'
                        : status.missingEnv.length
                          ? `Admin must set: ${status.missingEnv.join(', ')}`
                          : 'Click Connect Gmail below to complete Google OAuth via Composio.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {status.connected ? (
                  <>
                    {onSendTest && (
                      <button
                        type="button"
                        disabled={testing}
                        onClick={onSendTest}
                        className="glass-btn rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-45"
                      >
                        {testing ? 'Sending self-test…' : 'Send self-test'}
                      </button>
                    )}
                    {!status.mcpEnabled && (
                      <button
                        type="button"
                        onClick={onEnableMcp}
                        className="glass-btn rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
                      >
                        Enable MCP
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onDisconnect}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--status-danger)] hover:opacity-90 cursor-pointer"
                    >
                      <Unplug className="h-3.5 w-3.5" />
                      Disconnect
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={connecting || !isCloud || !status.configured}
                    onClick={onConnect}
                    className="primary-glass-btn inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-45"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    {connecting ? 'Opening OAuth…' : 'Connect Gmail'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Step-by-step directions */}
          <div className="space-y-2.5">
            <h3 className="text-[11.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              How to add Gmail inside iAgent
            </h3>
            <ol className="space-y-2.5">
              {status.setupGuide.steps.map((step) => (
                <li
                  key={step.title}
                  className="rounded-2xl border border-[var(--divider)] bg-[var(--bg-fill)] p-3.5"
                >
                  <p className="text-[13px] font-semibold text-[var(--text-primary)]">{step.title}</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-secondary)]">{step.body}</p>
                  {step.copyValue ? (
                    <div className="mt-2.5 flex items-center gap-2">
                      <input
                        readOnly
                        aria-label={step.copyValue.label}
                        value={step.copyValue.value}
                        className="glass-input flex-1 font-mono text-[11.5px]"
                      />
                      <button
                        type="button"
                        aria-label={`Copy ${step.copyValue.label}`}
                        onClick={() => void handleCopy(step.copyValue!.label, step.copyValue!.value)}
                        className="glass-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-xl cursor-pointer"
                      >
                        {copiedKey === step.copyValue.label ? (
                          <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ol>
          </div>

          {/* Least-privilege scopes transparency */}
          <div className="rounded-2xl border border-[var(--divider)] bg-[var(--glass-bg-subtle)] p-3.5">
            <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--text-primary)]">
              <ShieldCheck className="h-4 w-4 text-[var(--status-ok)]" />
              Least-privilege permissions &amp; security
            </div>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">{status.scopeSummary}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {status.setupGuide.requestedScopes.map((s) => (
                <span
                  key={s}
                  className="rounded-full border border-[var(--divider)] bg-[var(--bg-fill)] px-2.5 py-0.5 font-mono text-[10.5px] text-[var(--text-muted)]"
                >
                  {s.replace('https://www.googleapis.com/auth/', '')}
                </span>
              ))}
            </div>
            <p className="mt-2 text-[11.5px] text-[var(--text-muted)]">
              OAuth tokens are managed exclusively server-side via Composio, never exposed to client JS or logs, and revoked on disconnect.
            </p>
          </div>
        </div>

        <div className="flex justify-end border-t border-[var(--divider)] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="glass-btn rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
