import { Bell, ClipboardCopy, Download, LogOut, Moon, RotateCcw, Sun, Trash2, X } from 'lucide-react';
import type { AgentSettings } from '../types';
import { GlassCard } from './GlassUI';

export function SettingsModal({
  settings,
  isCloud,
  inviteCode,
  onChange,
  onClose,
  onExportJson,
  onResetDemo,
  onClearAll,
  onRequestBrowserAlerts,
  onCopyInvite,
  onLogout,
}: {
  settings: AgentSettings;
  isCloud?: boolean;
  inviteCode?: string;
  onChange: (next: AgentSettings) => void;
  onClose: () => void;
  onExportJson: () => void;
  onResetDemo: () => void;
  onClearAll: () => void;
  onRequestBrowserAlerts: () => void;
  onCopyInvite?: () => void;
  onLogout?: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-950/55 backdrop-blur-sm" onClick={onClose} />
      <GlassCard
        variant="elevated"
        className="relative z-10 w-full max-w-[500px] p-6 flex flex-col gap-5 max-h-[90vh] overflow-y-auto animate-in"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold">Agent Profile &amp; Settings</h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              {isCloud ? 'Synced to your iAgent cloud account.' : 'Stored locally in demo mode.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-btn rounded-full p-2 cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {inviteCode && onCopyInvite ? (
          <div className="glass-subtle rounded-2xl px-4 py-3 flex items-center justify-between gap-2">
            <div>
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Your Team Invite Code
              </p>
              <p className="text-[15px] font-bold tracking-wider text-[var(--accent)] mt-0.5">
                {inviteCode}
              </p>
            </div>
            <button
              type="button"
              onClick={onCopyInvite}
              className="glass-btn rounded-full px-3 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ClipboardCopy className="w-3.5 h-3.5" /> Copy
            </button>
          </div>
        ) : null}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
              Agent Name
            </label>
            <input
              className="glass-input"
              value={settings.agentName}
              onChange={(e) => onChange({ ...settings, agentName: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
              NPN
            </label>
            <input
              className="glass-input"
              value={settings.npn}
              onChange={(e) => onChange({ ...settings, npn: e.target.value })}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
              Agency / Team
            </label>
            <input
              className="glass-input"
              value={settings.agencyName}
              onChange={(e) => onChange({ ...settings, agencyName: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
              Phone
            </label>
            <input
              className="glass-input"
              value={settings.phone}
              onChange={(e) => onChange({ ...settings, phone: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
              Email
            </label>
            <input
              className="glass-input"
              value={settings.email}
              onChange={(e) => onChange({ ...settings, email: e.target.value })}
            />
          </div>
        </div>

        <div className="flex flex-col gap-2.5 pt-2 border-t border-[var(--divider)]">
          <p className="text-[11px] font-bold uppercase text-[var(--text-muted)]">Appearance</p>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onChange({ ...settings, appearance: 'light' })}
              className={`rounded-2xl py-2.5 px-3 text-[13px] font-semibold flex items-center justify-center gap-2 cursor-pointer ${
                settings.appearance === 'light' ? 'primary-glass-btn' : 'glass-subtle'
              }`}
            >
              <Sun className="w-4 h-4" /> Light Glass
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...settings, appearance: 'dark' })}
              className={`rounded-2xl py-2.5 px-3 text-[13px] font-semibold flex items-center justify-center gap-2 cursor-pointer ${
                settings.appearance === 'dark' ? 'primary-glass-btn' : 'glass-subtle'
              }`}
            >
              <Moon className="w-4 h-4" /> Dark Glass
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 pt-2 border-t border-[var(--divider)]">
          <p className="text-[11px] font-bold uppercase text-[var(--text-muted)]">
            Alerts &amp; Backup
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onRequestBrowserAlerts}
              className="glass-btn rounded-full px-3.5 py-2 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5 text-[var(--accent)]" />
              {settings.browserAlertsEnabled ? 'Browser Alerts Enabled' : 'Enable Browser Alerts'}
            </button>
            <button
              type="button"
              onClick={onExportJson}
              className="glass-btn rounded-full px-3.5 py-2 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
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
              className="glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ml-auto text-rose-500"
            >
              <LogOut className="w-3.5 h-3.5" /> {isCloud ? 'Log Out' : 'Exit Demo'}
            </button>
          ) : null}
        </div>
      </GlassCard>
    </div>
  );
}
