import React, { useEffect, useRef, useState } from 'react';
import { Bell, Camera, Check, ClipboardCopy, Download, Layers, LogOut, Monitor, Moon, RefreshCw, RotateCcw, Sun, Trash2, X } from 'lucide-react';
import { ACCENT_THEMES } from '../data/accentThemes';
import type { AgentSettings, ThemeId } from '../types';
import { THEME_OPTIONS, normalizeAppearance, resolveTheme } from '../utils/theme';
import { GlassCard } from './GlassUI';
import { PushPermissionPrompt } from './PushPermissionPrompt';
import { NotificationPreferencesPanel } from './NotificationPreferencesPanel';

function resizeAvatar(file: File, maxSize = 280): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas unavailable'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function SettingsModal({
  settings,
  isCloud,
  isLeader,
  avatarData,
  inviteCode,
  onChange,
  onClose,
  onExportJson,
  onResetDemo,
  onClearAll,
  onRequestBrowserAlerts,
  onCopyInvite,
  onSaveInviteCode,
  onSaveAvatar,
  onLogout,
  initialSection = 'general',
  onToast,
}: {
  settings: AgentSettings;
  isCloud?: boolean;
  isLeader?: boolean;
  avatarData?: string;
  inviteCode?: string;
  onChange: (next: AgentSettings) => void;
  onClose: () => void;
  onExportJson: () => void;
  onResetDemo: () => void;
  onClearAll: () => void;
  onRequestBrowserAlerts: () => void;
  onCopyInvite?: () => void;
  onSaveInviteCode?: (newCode: string) => Promise<{ ok: boolean; error?: string }>;
  onSaveAvatar?: (dataUrl: string) => Promise<void> | void;
  onLogout?: () => void;
  initialSection?: 'general' | 'notifications';
  onToast?: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const notifSectionRef = useRef<HTMLDivElement>(null);
  const [activeSection, setActiveSection] = useState<'general' | 'notifications'>(initialSection);
  const [draftCode, setDraftCode] = useState(inviteCode || '');

  useEffect(() => {
    if (initialSection === 'notifications' && notifSectionRef.current) {
      window.setTimeout(() => {
        notifSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }, [initialSection]);
  const [savingCode, setSavingCode] = useState(false);
  const [emailPrefs, setEmailPrefs] = useState({
    onboardingEnabled: true,
    productTipsEnabled: true,
    providerConfigured: true,
    loaded: false,
  });

  useEffect(() => {
    if (!isCloud) return;
    let active = true;
    fetch('/api/email-preferences', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d?.preferences) return;
        setEmailPrefs({
          onboardingEnabled: Boolean(d.preferences.onboardingEnabled),
          productTipsEnabled: Boolean(d.preferences.productTipsEnabled),
          providerConfigured: Boolean(d.providerConfigured),
          loaded: true,
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isCloud]);

  const updateEmailPref = async (patch: { onboardingEnabled?: boolean; productTipsEnabled?: boolean }) => {
    const next = { ...emailPrefs, ...patch };
    setEmailPrefs(next);
    if (!isCloud) return;
    await fetch('/api/email-preferences', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        onboardingEnabled: next.onboardingEnabled,
        productTipsEnabled: next.productTipsEnabled,
        unsubscribedAll: false,
      }),
    }).catch(() => {});
  };
  const [codeMsg, setCodeMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const initials = (settings.agentName || 'AG')
    .trim()
    .split(/\s+/)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('')
    .slice(0, 2);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onSaveAvatar) return;
    try {
      const dataUrl = await resizeAvatar(file, 280);
      await onSaveAvatar(dataUrl);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const generateCode = () => {
    const initials = (settings.agentName || 'AG')
      .trim()
      .split(/\s+/)
      .map((s) => s[0]?.toUpperCase().replace(/[^A-Z0-9]/g, '') || '')
      .join('')
      .slice(0, 2) || 'AG';
    const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
    setDraftCode(`IAG-${initials}-${rand}`);
    setCodeMsg(null);
  };

  const handleSaveCode = async () => {
    if (!onSaveInviteCode) return;
    const cleaned = draftCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (cleaned.length < 4 || cleaned.length > 24) {
      setCodeMsg({ type: 'err', text: 'Use 4–24 letters, numbers, or hyphens.' });
      return;
    }
    setSavingCode(true);
    setCodeMsg(null);
    const res = await onSaveInviteCode(cleaned);
    setSavingCode(false);
    if (res.ok) {
      setDraftCode(cleaned);
      setCodeMsg({ type: 'ok', text: 'Saved! New signups using this code join under your upline.' });
    } else {
      setCodeMsg({ type: 'err', text: res.error || 'Could not save invite code.' });
    }
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-slate-950/55 backdrop-blur-sm" onClick={onClose} />
      <GlassCard
        variant="elevated"
        className="relative z-10 w-full max-w-[520px] !rounded-t-[24px] !rounded-b-none sm:!rounded-[24px] p-5 sm:p-6 flex flex-col gap-5 sm:gap-6 max-h-[92dvh] overflow-y-auto overscroll-contain animate-sheet safe-pb"
      >
        <div className="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20 mx-auto -mt-2 sm:hidden shrink-0" />
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold flex flex-wrap items-center gap-2">
              Agent Profile &amp; Settings
              {isLeader ? (
                <span className="text-[12px] font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30">
                  Leader
                </span>
              ) : null}
            </h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              {isCloud ? 'Synced to your iAgent cloud account.' : 'Stored locally in demo mode.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-btn rounded-full w-11 h-11 sm:w-9 sm:h-9 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>


        {/* Profile Photo Uploader (always accessible here after camera badge hides on Passport) */}
        <div className="glass-subtle rounded-2xl p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-14 h-16 rounded-xl overflow-hidden border border-[var(--accent)]/40 bg-[var(--accent-soft)] flex items-center justify-center shrink-0">
              {avatarData ? (
                <img src={avatarData} alt={settings.agentName} className="w-full h-full object-cover" />
              ) : (
                <span className="text-base font-bold text-[var(--accent)]">{initials}</span>
              )}
            </div>
            <div>
              <p className="text-[12.5px] font-bold">Profile Photo</p>
              <p className="text-[12px] text-[var(--text-muted)]">
                Displayed on your Agent Passport.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="glass-btn rounded-full px-3 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" /> {avatarData ? 'Change' : 'Upload'}
            </button>
            {avatarData && onSaveAvatar ? (
              <button
                type="button"
                onClick={() => onSaveAvatar('')}
                className="rounded-full p-1.5 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                title="Remove photo"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            ) : null}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleAvatarUpload}
            />
          </div>
        </div>

        {/* Invite Code Viewer / Custom Creator */}
          <div className="glass-subtle rounded-2xl p-4 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                  Team invite code
                </p>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Anyone signing up with this code joins your downline.
                </p>
              </div>
            {onCopyInvite ? (
              <button
                type="button"
                onClick={onCopyInvite}
                className="glass-btn rounded-full px-3 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <ClipboardCopy className="w-3 h-3" /> Copy Link
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <input
              className="glass-input uppercase tracking-wider font-bold flex-1 min-w-0 !py-2.5 sm:!py-2"
              value={draftCode}
              onChange={(e) => {
                setDraftCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''));
                setCodeMsg(null);
              }}
              placeholder="e.g., TEAM-VANCE"
              maxLength={24}
            />
            <button
              type="button"
              onClick={generateCode}
              className="glass-btn rounded-xl w-11 h-11 sm:w-auto sm:h-auto sm:p-2.5 flex items-center justify-center cursor-pointer shrink-0"
              title="Generate random invite code"
              aria-label="Generate random invite code"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleSaveCode}
              disabled={savingCode}
              className="primary-glass-btn rounded-xl px-4 min-h-[44px] sm:min-h-0 sm:py-2 text-[13px] sm:text-[12.5px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" /> {savingCode ? 'Saving...' : 'Save'}
            </button>
          </div>

          {codeMsg ? (
            <p
              className={`text-[12px] font-medium ${
                codeMsg.type === 'ok' ? 'text-emerald-500' : 'text-rose-500'
              }`}
            >
              {codeMsg.text}
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
              Agent Name
            </label>
            <input
              className="glass-input"
              value={settings.agentName}
              onChange={(e) => onChange({ ...settings, agentName: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
              NPN
            </label>
            <input
              className="glass-input"
              value={settings.npn}
              onChange={(e) => onChange({ ...settings, npn: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
              Phone
            </label>
            <input
              className="glass-input"
              value={settings.phone}
              onChange={(e) => onChange({ ...settings, phone: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
              Email
            </label>
            <input
              className="glass-input"
              value={settings.email}
              onChange={(e) => onChange({ ...settings, email: e.target.value })}
            />
          </div>
        </div>

        <section className="rounded-2xl border border-[var(--glass-border-outer)] bg-[var(--glass-bg)] p-4">
          <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Agency branding</p>
          <p className="text-[12.5px] text-[var(--text-secondary)] mt-1">
            Agency name, logo, and downline branding lock are managed on the <strong>Business</strong> page.
          </p>
        </section>

        <div className="flex flex-col gap-3 pt-2 border-t border-[var(--divider)]">
          {(() => {
            const pref = normalizeAppearance(settings.appearance);
            const activeTheme: ThemeId = resolveTheme(pref);
            const isSystem = pref === 'system';
            const themeIcons = { standard: Layers, black: Moon, white: Sun } as const;
            const previewStyles: Record<ThemeId, { canvas: string; card: string; bar: string; dot: string; line: string }> = {
              standard: {
                canvas: 'bg-[#09090b]',
                card: 'bg-[#1c1c1e]/90 border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]',
                bar: 'bg-[#f5f5f7]',
                dot: 'bg-[#a1a1a6]',
                line: 'bg-white/20',
              },
              black: {
                canvas: 'bg-[#000000]',
                card: 'bg-[#050505] border-white/18 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]',
                bar: 'bg-white',
                dot: 'bg-white/60',
                line: 'bg-white/25',
              },
              white: {
                canvas: 'bg-[#f4f5f7]',
                card: 'bg-white border-black/10 shadow-[0_1px_3px_rgba(15,23,42,0.08)]',
                bar: 'bg-[#111113]',
                dot: 'bg-[#66666d]',
                line: 'bg-black/15',
              },
            };

            return (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Appearance</p>
                    <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                      {isSystem
                        ? `Matching system · ${THEME_OPTIONS.find((t) => t.id === activeTheme)?.name}`
                        : THEME_OPTIONS.find((t) => t.id === activeTheme)?.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-pressed={isSystem}
                    onClick={() =>
                      onChange({
                        ...settings,
                        appearance: isSystem ? activeTheme : 'system',
                      })
                    }
                    className={`rounded-full px-3 min-h-[34px] text-[12px] font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer shrink-0 ${
                      isSystem
                        ? 'primary-glass-btn border-transparent'
                        : 'glass-subtle text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" /> System
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2.5" role="group" aria-label="Theme selection">
                  {THEME_OPTIONS.map((opt) => {
                    const selected = !isSystem && activeTheme === opt.id;
                    const effective = activeTheme === opt.id;
                    const Icon = themeIcons[opt.id];
                    const pv = previewStyles[opt.id];
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={effective}
                        data-theme-option={opt.id}
                        onClick={() => onChange({ ...settings, appearance: opt.id })}
                        className={`rounded-[18px] p-2 text-left flex flex-col gap-2 border transition-all cursor-pointer ${
                          selected
                            ? 'bg-[var(--bg-fill-hover)] border-[var(--accent)] ring-1 ring-[var(--accent)]'
                            : effective
                            ? 'bg-[var(--bg-fill)] border-[var(--accent)]/55 border-dashed'
                            : 'bg-[var(--bg-fill)] border-[var(--divider)] hover:bg-[var(--bg-fill-hover)]'
                        }`}
                      >
                        <div className={`relative w-full h-14 rounded-[12px] p-2 border border-black/10 dark:border-white/10 flex flex-col justify-between ${pv.canvas}`}>
                          {effective ? (
                            <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shadow-sm">
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            </span>
                          ) : null}
                          <div className="flex items-center justify-between pr-4">
                            <span className={`w-6 h-1.5 rounded-full ${pv.bar}`} />
                            {!effective ? <span className={`w-2 h-2 rounded-full ${pv.dot}`} /> : null}
                          </div>
                          <div className={`w-full h-6 rounded-[7px] border px-1.5 flex items-center gap-1 ${pv.card}`}>
                            <span className={`w-2 h-2 rounded-full shrink-0 ${pv.bar}`} />
                            <span className={`h-1.5 flex-1 rounded-full ${pv.line}`} />
                          </div>
                        </div>
                        <div className="px-0.5">
                          <p className="text-[12.5px] font-semibold text-[var(--text-primary)] leading-tight flex items-center gap-1 whitespace-nowrap">
                            <Icon className="w-3 h-3 shrink-0 opacity-80" />
                            <span>{opt.name}</span>
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)] leading-tight mt-0.5 truncate">
                            {opt.subtitle}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            );
          })()}

          {/* Curated Accent Palette (8 quiet tones) */}
          <div className="pt-2 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                Accent color
              </p>
              <span className="text-[12.5px] font-medium text-[var(--text-muted)]">
                {ACCENT_THEMES.find((t) => t.id === (settings.accentTheme || 'graphite'))?.name || 'Graphite'}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {ACCENT_THEMES.map((theme) => {
                const active = (settings.accentTheme || 'graphite') === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => onChange({ ...settings, accentTheme: theme.id })}
                    title={theme.name}
                    className={`rounded-[14px] p-2.5 flex flex-col items-center gap-1.5 border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--bg-fill-hover)] border-[var(--accent)]'
                        : 'bg-[var(--bg-fill)] border-transparent hover:bg-[var(--bg-fill-hover)]'
                    }`}
                  >
                    <span
                      className="w-7 h-7 rounded-full flex items-center justify-center"
                      style={{ background: theme.swatch }}
                    >
                      {active ? <Check className="w-3.5 h-3.5 text-white" /> : null}
                    </span>
                    <span className="text-[12px] font-medium text-[var(--text-secondary)] truncate max-w-full">
                      {theme.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div
          ref={notifSectionRef}
          id="settings-notifications"
          data-settings-section="notifications"
          className="flex flex-col gap-3 pt-3 border-t border-[var(--divider)]"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[12px] font-bold uppercase tracking-wide text-[var(--text-muted)] flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-[var(--accent)]" />
                Notifications
              </p>
              <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                Manage push alerts, email digests, mute switches, and per-category delivery channels.
              </p>
            </div>
            <div className="hidden sm:flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setActiveSection('general');
                  notifSectionRef.current?.closest('[role="dialog"]')?.querySelector('.overflow-y-auto')?.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                  activeSection === 'general' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-fill)] text-[var(--text-muted)]'
                }`}
              >
                General
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveSection('notifications');
                  notifSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                  activeSection === 'notifications' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-fill)] text-[var(--text-muted)]'
                }`}
              >
                Notifications
              </button>
            </div>
          </div>

          <PushPermissionPrompt isCloud={Boolean(isCloud)} variant="card" />

          <NotificationPreferencesPanel
            isCloud={Boolean(isCloud)}
            browserAlertsEnabled={settings.browserAlertsEnabled}
            onEnableAlerts={onRequestBrowserAlerts}
            onToast={onToast}
          />

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={onExportJson}
              className="glass-btn rounded-full px-4 min-h-[44px] sm:min-h-0 sm:px-3.5 sm:py-2 text-[13px] sm:text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export JSON Backup
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--divider)]">
          {isCloud ? (
            <div className="w-full mb-3 pb-3 border-b border-[var(--divider)] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                  Email preferences
                </p>
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--bg-fill)] text-[var(--text-secondary)]">
                  Billing &amp; security: Always on
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-[12.5px]">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={emailPrefs.onboardingEnabled}
                    onChange={(e) => void updateEmailPref({ onboardingEnabled: e.target.checked })}
                  />
                  <span>Onboarding sequence</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={emailPrefs.productTipsEnabled}
                    onChange={(e) => void updateEmailPref({ productTipsEnabled: e.target.checked })}
                  />
                  <span>Product tips</span>
                </label>
              </div>
              {emailPrefs.loaded && !emailPrefs.providerConfigured ? (
                <p className="text-[11.5px] text-[var(--text-muted)]">
                  Your preferences are saved and will apply as soon as email delivery is enabled.
                </p>
              ) : null}
            </div>
          ) : null}
          {!isCloud ? (
            <>
              <button
                type="button"
                onClick={onResetDemo}
                className="glass-btn rounded-full px-3.5 py-2 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Restore Demo Data
              </button>
              <button
                type="button"
                onClick={onClearAll}
                className="rounded-full px-3.5 py-2 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear All Data
              </button>
            </>
          ) : null}
          {onLogout ? (
            <button
              type="button"
              onClick={onLogout}
              className="glass-btn rounded-full px-4 min-h-[44px] sm:min-h-0 sm:py-2 text-[13px] sm:text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ml-auto text-[var(--status-danger)]"
            >
              <LogOut className="w-3.5 h-3.5" /> {isCloud ? 'Log Out' : 'Exit Demo'}
            </button>
          ) : null}
        </div>
      </GlassCard>
    </div>
  );
}
