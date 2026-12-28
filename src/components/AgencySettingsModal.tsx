import { useState } from 'react';
import { useScrollResetOnChange } from '../hooks/useScrollReset';
import { Award, Gift, MessageSquare, Plus, RotateCcw, Save, Send, SlidersHorizontal, Target, Trash2, X } from 'lucide-react';
import {
  COMPENSATION_GRID,
  MONTHLY_BONUS_TIERS,
  type CompRankTier,
  type MonthlyBonusTier,
} from '../data/compensationData';
import { DEFAULT_AGENCY_SETTINGS, type AgencySettingsConfig } from '../types';
import { GlassCard } from './GlassUI';

export function AgencySettingsModal({
  agencyName,
  initialConfig,
  onClose,
  onSaved,
}: {
  agencyName: string;
  initialConfig: AgencySettingsConfig;
  onClose: () => void;
  onSaved: (config: AgencySettingsConfig, isCustomized: boolean) => void;
}) {
  const [tab, setTab] = useState<'goals' | 'commissions' | 'bonuses' | 'discord'>('goals');
  useScrollResetOnChange(tab);
  const [draft, setDraft] = useState<AgencySettingsConfig>(initialConfig);
  const [gridRows, setGridRows] = useState<CompRankTier[]>(
    initialConfig.customGrid && initialConfig.customGrid.length > 0
      ? initialConfig.customGrid
      : COMPENSATION_GRID
  );
  const [bonusRows, setBonusRows] = useState<MonthlyBonusTier[]>(
    initialConfig.customBonusTiers && initialConfig.customBonusTiers.length > 0
      ? initialConfig.customBonusTiers
      : MONTHLY_BONUS_TIERS
  );
  const [saving, setSaving] = useState(false);
  const [testingDiscord, setTestingDiscord] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const testDiscord = async () => {
    const url = (draft.discordPolicyWebhookUrl || '').trim();
    if (!url) {
      setError('Paste your Policy Wins Webhook URL first to send a test message.');
      return;
    }
    setTestingDiscord(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/agency-settings/test-discord', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: url,
          serverName: draft.discordServerName || agencyName,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not reach Discord webhook.');
      setNotice('Test message sent to your Discord server!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test failed.');
    } finally {
      setTestingDiscord(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload: AgencySettingsConfig = {
        ...draft,
        customGrid: gridRows.filter((r) => r.title.trim().length > 0),
        customBonusTiers: bonusRows.filter((b) => Number(b.volumeIP) > 0 && Number(b.bonus) > 0),
      };
      const res = await fetch('/api/agency-settings', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: payload }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not save agency settings.');
      }
      onSaved(data.config || payload, true);
      setNotice('Saved for your entire agency team.');
      setTimeout(() => onClose(), 550);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const resetDefaults = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await fetch('/api/agency-settings/reset', {
        method: 'POST',
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not reset agency settings.');
      }
      const next = data.config || DEFAULT_AGENCY_SETTINGS;
      setDraft(next);
      setGridRows(COMPENSATION_GRID);
      setBonusRows(MONTHLY_BONUS_TIERS);
      onSaved(next, false);
      setNotice('Reset to platform defaults.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Customize agency commissions and goals"
    >
      <GlassCard variant="strong" className="w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden border border-[var(--glass-border-outer)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 p-5 border-b border-[var(--divider)]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[var(--status-ok-bg)] border border-[var(--status-ok-border)] text-[var(--status-ok)] flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold leading-tight">
                Agency Commissions &amp; Team Goals
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Customizes targets, comp grid, and bonus tiers for <strong>{agencyName || 'your agency'}</strong>.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-btn rounded-full p-2 cursor-pointer"
            aria-label="Close agency settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap items-center gap-2 px-5 pt-4">
          {[
            { id: 'goals' as const, label: 'Team Goals', icon: Target },
            { id: 'commissions' as const, label: 'Commission Grid', icon: Award },
            { id: 'bonuses' as const, label: 'Monthly Bonuses', icon: Gift },
            { id: 'discord' as const, label: 'Discord Server', icon: MessageSquare },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold transition cursor-pointer ${
                  active
                    ? 'primary-glass-btn'
                    : 'bg-[var(--bg-fill)] border border-[var(--divider)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error ? (
            <div className="rounded-xl p-3 text-xs font-medium bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] text-[var(--status-danger)]">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div className="rounded-xl p-3 text-xs font-medium bg-[var(--status-ok-bg)] border border-[var(--status-ok-border)] text-[var(--status-ok)]">
              {notice}
            </div>
          ) : null}

          {tab === 'goals' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className="text-[12px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                    Monthly Team AP Goal ($)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    className="glass-input mt-1 tabular-nums"
                    value={draft.monthlyTeamApGoal}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, monthlyTeamApGoal: Number(e.target.value) || 0 }))
                    }
                  />
                </label>
                <label className="block">
                  <span className="text-[12px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                    Annual Team AP Goal ($)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={5000}
                    className="glass-input mt-1 tabular-nums"
                    value={draft.annualTeamApGoal}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, annualTeamApGoal: Number(e.target.value) || 0 }))
                    }
                  />
                </label>
                <label className="block">
                  <span className="text-[12px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                    Per-Agent Monthly Goal ($)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={500}
                    className="glass-input mt-1 tabular-nums"
                    value={draft.monthlyAgentApGoal}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, monthlyAgentApGoal: Number(e.target.value) || 0 }))
                    }
                  />
                </label>
              </div>

              <label className="block">
                <span className="text-[12px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                  Team Announcement / Comp Note (Optional)
                </span>
                <textarea
                  rows={3}
                  maxLength={600}
                  className="glass-input mt-1 resize-none"
                  placeholder="Example: Hit $20k Issued & Paid this month to unlock our agency bonus + fast-track promotion!"
                  value={draft.customNote}
                  onChange={(e) => setDraft((d) => ({ ...d, customNote: e.target.value }))}
                />
              </label>
            </div>
          ) : null}

          {tab === 'commissions' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label className="block">
                  <span className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Start Comp %</span>
                  <input
                    type="number"
                    min={20}
                    max={200}
                    className="glass-input mt-1 tabular-nums"
                    value={draft.startingCompLevel}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, startingCompLevel: Number(e.target.value) || 80 }))
                    }
                  />
                </label>
                <label className="block">
                  <span className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Max Comp %</span>
                  <input
                    type="number"
                    min={20}
                    max={250}
                    className="glass-input mt-1 tabular-nums"
                    value={draft.maxCompLevel}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, maxCompLevel: Number(e.target.value) || 145 }))
                    }
                  />
                </label>
                <label className="block">
                  <span className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Advance %</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    className="glass-input mt-1 tabular-nums"
                    value={draft.advancePercent}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, advancePercent: Number(e.target.value) || 75 }))
                    }
                  />
                </label>
                <label className="block">
                  <span className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Advance Mos</span>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    className="glass-input mt-1 tabular-nums"
                    value={draft.advanceMonths}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, advanceMonths: Number(e.target.value) || 9 }))
                    }
                  />
                </label>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-[var(--text-secondary)]">
                    Rank &amp; Contract Tiers ({gridRows.length})
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setGridRows((prev) => [
                        ...prev,
                        {
                          level: (prev[prev.length - 1]?.level || 80) + 5,
                          title: 'New Tier',
                          track: 'producer_or_builder',
                          producerIP: 10000,
                          builderIP: 30000,
                        },
                      ])
                    }
                    className="glass-btn rounded-full px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Tier
                  </button>
                </div>

                <div className="space-y-2">
                  {gridRows.map((row, idx) => (
                    <div
                      key={`${row.level}-${idx}`}
                      className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-[var(--bg-fill)] border border-[var(--divider)]"
                    >
                      <input
                        type="number"
                        className="glass-input col-span-2 !py-1.5 !text-xs tabular-nums"
                        value={row.level}
                        aria-label="Level percent"
                        onChange={(e) =>
                          setGridRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, level: Number(e.target.value) || 0 } : r))
                          )
                        }
                      />
                      <input
                        type="text"
                        className="glass-input col-span-4 !py-1.5 !text-xs"
                        value={row.title}
                        aria-label="Rank title"
                        onChange={(e) =>
                          setGridRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, title: e.target.value } : r))
                          )
                        }
                      />
                      <input
                        type="number"
                        className="glass-input col-span-2 !py-1.5 !text-xs tabular-nums"
                        placeholder="Prod IP"
                        value={row.producerIP ?? ''}
                        aria-label="Producer IP"
                        onChange={(e) =>
                          setGridRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? { ...r, producerIP: e.target.value ? Number(e.target.value) : undefined }
                                : r
                            )
                          )
                        }
                      />
                      <input
                        type="number"
                        className="glass-input col-span-3 !py-1.5 !text-xs tabular-nums"
                        placeholder="Builder IP"
                        value={row.builderIP ?? ''}
                        aria-label="Builder IP"
                        onChange={(e) =>
                          setGridRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? { ...r, builderIP: e.target.value ? Number(e.target.value) : undefined }
                                : r
                            )
                          )
                        }
                      />
                      <button
                        type="button"
                        onClick={() => setGridRows((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 flex items-center justify-center p-1.5 rounded-lg text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
                        aria-label="Remove tier"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {tab === 'bonuses' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-[var(--text-secondary)]">
                  Monthly Volume Bonus Tiers ({bonusRows.length})
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setBonusRows((prev) => [...prev, { volumeIP: 50000, bonus: 2500, note: '' }])
                  }
                  className="glass-btn rounded-full px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Bonus Tier
                </button>
              </div>
              {bonusRows.map((row, idx) => (
                <div
                  key={`${row.volumeIP}-${idx}`}
                  className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-[var(--bg-fill)] border border-[var(--divider)]"
                >
                  <input
                    type="number"
                    className="glass-input col-span-3 !py-1.5 !text-xs tabular-nums"
                    placeholder="Volume IP ($)"
                    value={row.volumeIP}
                    aria-label="Volume IP threshold"
                    onChange={(e) =>
                      setBonusRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, volumeIP: Number(e.target.value) || 0 } : r))
                      )
                    }
                  />
                  <input
                    type="number"
                    className="glass-input col-span-3 !py-1.5 !text-xs tabular-nums"
                    placeholder="Bonus ($)"
                    value={row.bonus}
                    aria-label="Bonus amount"
                    onChange={(e) =>
                      setBonusRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, bonus: Number(e.target.value) || 0 } : r))
                      )
                    }
                  />
                  <input
                    type="text"
                    className="glass-input col-span-5 !py-1.5 !text-xs"
                    placeholder="Optional note"
                    value={row.note || ''}
                    aria-label="Bonus note"
                    onChange={(e) =>
                      setBonusRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, note: e.target.value } : r))
                      )
                    }
                  />
                  <button
                    type="button"
                    onClick={() => setBonusRows((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 flex items-center justify-center p-1.5 rounded-lg text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
                    aria-label="Remove bonus tier"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          {tab === 'discord' ? (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[var(--bg-fill)] border border-[var(--divider)] p-3.5 text-xs space-y-1">
                <p className="font-bold text-indigo-700 dark:text-indigo-300">Connect your own agency Discord server</p>
                <p className="text-[var(--text-secondary)]">
                  When connected, all <strong>Post Win to Discord</strong>, <strong>Leaderboard</strong>, and{' '}
                  <strong>Huddle</strong> buttons from your team route exclusively to your server under your agency name.
                  To get a webhook: open Discord → Channel Settings → Integrations → Webhooks → Copy Webhook URL.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[12px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                    Display Name in Discord
                  </span>
                  <input
                    type="text"
                    className="glass-input mt-1"
                    placeholder={agencyName || 'Your Agency Name'}
                    value={draft.discordServerName || ''}
                    onChange={(e) => setDraft((d) => ({ ...d, discordServerName: e.target.value }))}
                  />
                </label>
                <label className="block">
                  <span className="text-[12px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                    Server Invite Link (Optional)
                  </span>
                  <input
                    type="url"
                    className="glass-input mt-1"
                    placeholder="https://discord.gg/your-invite"
                    value={draft.discordInviteUrl || ''}
                    onChange={(e) => setDraft((d) => ({ ...d, discordInviteUrl: e.target.value }))}
                  />
                </label>
              </div>

              <label className="block">
                <span className="text-[12px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                  Policy Wins Webhook URL (Required for Discord buttons)
                </span>
                <div className="flex flex-col sm:flex-row gap-2 mt-1">
                  <input
                    type="url"
                    className="glass-input flex-1 text-xs"
                    placeholder="https://discord.com/api/webhooks/..."
                    value={draft.discordPolicyWebhookUrl || ''}
                    onChange={(e) => setDraft((d) => ({ ...d, discordPolicyWebhookUrl: e.target.value }))}
                  />
                  <button
                    type="button"
                    disabled={testingDiscord}
                    onClick={() => void testDiscord()}
                    className="glass-btn rounded-xl px-3.5 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer border border-[var(--status-ok-border)] text-[var(--status-ok)]"
                  >
                    <Send className="w-3.5 h-3.5" /> {testingDiscord ? 'Sending…' : 'Send Test'}
                  </button>
                </div>
              </label>

              <label className="block">
                <span className="text-[12px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                  Leaderboard Channel Webhook (Optional — defaults to Policy Wins)
                </span>
                <input
                  type="url"
                  className="glass-input mt-1 text-xs"
                  placeholder="https://discord.com/api/webhooks/..."
                  value={draft.discordLeaderboardWebhookUrl || ''}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, discordLeaderboardWebhookUrl: e.target.value }))
                  }
                />
              </label>

              <label className="block">
                <span className="text-[12px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                  Announcements / Huddle Webhook (Optional — defaults to Policy Wins)
                </span>
                <input
                  type="url"
                  className="glass-input mt-1 text-xs"
                  placeholder="https://discord.com/api/webhooks/..."
                  value={draft.discordAnnouncementsWebhookUrl || ''}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, discordAnnouncementsWebhookUrl: e.target.value }))
                  }
                />
              </label>
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 p-4 border-t border-[var(--divider)] bg-[var(--glass-bg-subtle)]">
          <button
            type="button"
            disabled={saving}
            onClick={() => void resetDefaults()}
            className="glass-btn rounded-full px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Defaults
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="glass-btn rounded-full px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void save()}
              className="primary-glass-btn rounded-full px-5 py-2 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Save Agency Settings'}
            </button>
          </div>
        </div>
      </GlassCard>
    </div>
  );
}
