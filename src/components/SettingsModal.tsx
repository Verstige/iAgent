import { AiPermissions } from './AiPermissions';
import React, { useRef, useState } from 'react';
import { Bell, Camera, Check, ClipboardCopy, Download, LogOut, Moon, RefreshCw, RotateCcw, Sun, Trash2, X } from 'lucide-react';
import { ACCENT_THEMES } from '../data/accentThemes';
import type { AgentSettings } from '../types';
import { GlassCard } from './GlassUI';
import { PushPermissionPrompt } from './PushPermissionPrompt';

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
  agencyLogo,
  onSaveAgencyLogo,
  onLogout,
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
  agencyLogo?: string;
  onSaveAgencyLogo?: (dataUrl: string) => Promise<void> | void;
  onLogout?: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const agencyLogoRef = useRef<HTMLInputElement>(null);
  const [draftCode, setDraftCode] = useState(inviteCode || '');
  const [savingCode, setSavingCode] = useState(false);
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

        <AiPermissions />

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

        <section className="rounded-2xl border border-[var(--divider)] bg-[var(--glass)] p-4 space-y-3">
          <div>
            <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">White label branding</p>
            <p className="text-[12px] text-[var(--text-muted)] mt-1">Customize the name and logo shown in the app’s top-left menu.</p>
          </div>
          <div>
            <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">Agency name shown in app</label>
            <input className="glass-input" value={settings.agencyName} placeholder="Your agency name" maxLength={48} onChange={(e) => onChange({ ...settings, agencyName: e.target.value })} />
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-12 h-12 rounded-2xl overflow-hidden shrink-0 flex items-center justify-center bg-[var(--accent-soft)] text-[var(--accent)]">
            {agencyLogo ? <img src={agencyLogo} alt="Agency logo" className="w-full h-full object-cover" /> : <span className="text-lg font-bold">{(settings.agencyName || 'A').trim().slice(0, 1).toUpperCase()}</span>}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold">Agency logo</p>
            <p className="text-[12px] text-[var(--text-muted)]">Shown beside your agency name in the app menu.</p>
          </div>
          </div>
          <input ref={agencyLogoRef} type="file" accept="image/*" className="hidden" onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try { await onSaveAgencyLogo?.(await resizeAvatar(file, 360)); }
            catch { setCodeMsg({ type: 'err', text: 'Could not save that logo image.' }); }
            e.target.value = '';
          }} />
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" className="glass-btn rounded-full px-4 min-h-[44px] sm:min-h-0 sm:py-2 text-[13px] sm:text-xs font-semibold cursor-pointer" onClick={() => agencyLogoRef.current?.click()}>Upload</button>
            {agencyLogo ? <button type="button" className="glass-btn rounded-full px-4 min-h-[44px] sm:min-h-0 sm:py-2 text-[13px] sm:text-xs font-semibold cursor-pointer" onClick={() => void onSaveAgencyLogo?.('')}>Remove</button> : null}
          </div>
          </div>
        </section>

        <div className="flex flex-col gap-2.5 pt-2 border-t border-[var(--divider)]">
          <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Appearance</p>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onChange({ ...settings, appearance: 'light' })}
              className={`rounded-2xl min-h-[44px] py-2.5 px-3 text-[13px] font-semibold flex items-center justify-center gap-2 cursor-pointer ${
                settings.appearance === 'light' ? 'primary-glass-btn' : 'glass-subtle'
              }`}
            >
              <Sun className="w-4 h-4" /> Light Glass
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...settings, appearance: 'dark' })}
              className={`rounded-2xl min-h-[44px] py-2.5 px-3 text-[13px] font-semibold flex items-center justify-center gap-2 cursor-pointer ${
                settings.appearance === 'dark' ? 'primary-glass-btn' : 'glass-subtle'
              }`}
            >
              <Moon className="w-4 h-4" /> Dark Glass
            </button>
          </div>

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

        <div className="flex flex-col gap-3 pt-2 border-t border-[var(--divider)]">
          <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">
            Push Alerts &amp; Backup
          </p>
          <PushPermissionPrompt isCloud={Boolean(isCloud)} variant="card" />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onRequestBrowserAlerts}
              className="glass-btn rounded-full px-4 min-h-[44px] sm:min-h-0 sm:px-3.5 sm:py-2 text-[13px] sm:text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5 text-[var(--accent)]" />
              {settings.browserAlertsEnabled ? 'In-Tab Alerts Enabled' : 'Enable In-Tab Alerts'}
            </button>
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
