import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  Calendar,
  Check,
  CreditCard,
  GitBranch,
  Handshake,
  Mail,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  Send,
  Smartphone,
  Users,
  Workflow,
} from 'lucide-react';
import {
  DEFAULT_NOTIFICATION_CATEGORIES,
  notificationsApi,
  type ChannelPrefsMap,
  type EmailDigestMode,
  type NotificationCategory,
  type NotificationCategoryMeta,
} from '../services/notificationsApi';
import { getNotificationPermission, showAppNotification } from '../utils/notifications';

export const DEMO_MUTED_KEY = 'iagent_demo_notif_muted_v1';
export const NOTIF_PREFS_CHANGED_EVENT = 'iagent:notif-prefs-changed';

function loadStringSet(key: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(key);
    const arr = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveStringSet(key: string, set: Set<string>) {
  try {
    window.localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch {
    // ignore storage errors
  }
}

function getCategoryIcon(category: NotificationCategory) {
  switch (category) {
    case 'crm':
      return Users;
    case 'tasks':
      return Check;
    case 'appointments':
      return Calendar;
    case 'inbox':
      return MessageSquare;
    case 'email':
      return Mail;
    case 'chat':
      return MessageCircle;
    case 'workflows':
      return Workflow;
    case 'affiliates':
      return Handshake;
    case 'billing':
      return CreditCard;
    case 'agency':
      return GitBranch;
    default:
      return Bell;
  }
}

export function NotificationPreferencesPanel({
  isCloud,
  browserAlertsEnabled,
  onEnableAlerts,
  onToast,
}: {
  isCloud: boolean;
  browserAlertsEnabled: boolean;
  onEnableAlerts: () => void;
  onToast?: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [cloudMuted, setCloudMuted] = useState<NotificationCategory[]>([]);
  const [demoMuted, setDemoMuted] = useState<NotificationCategory[]>(
    () => Array.from(loadStringSet(DEMO_MUTED_KEY)) as NotificationCategory[]
  );
  const [pushEnabled, setPushEnabled] = useState<boolean>(true);
  const [emailMode, setEmailMode] = useState<EmailDigestMode>('daily');
  const [chatAllMessages, setChatAllMessages] = useState<boolean>(true);
  const [channelPrefs, setChannelPrefs] = useState<ChannelPrefsMap>({});
  const [emailProviderConfigured, setEmailProviderConfigured] = useState<boolean>(false);
  const [testingEmail, setTestingEmail] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [categories, setCategories] = useState<NotificationCategoryMeta[]>(DEFAULT_NOTIFICATION_CATEGORIES);
  const [loaded, setLoaded] = useState<boolean>(!isCloud);

  const perm = getNotificationPermission();
  const mutedCategories = isCloud ? cloudMuted : demoMuted;

  const notify = (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => {
    onToast?.(title, subtitle, tone);
  };

  const broadcastChange = (nextMuted: NotificationCategory[]) => {
    try {
      window.dispatchEvent(
        new CustomEvent(NOTIF_PREFS_CHANGED_EVENT, { detail: { mutedCategories: nextMuted } })
      );
    } catch {
      // ignore event errors
    }
  };

  const fetchPreferences = useCallback(async () => {
    if (!isCloud) return;
    try {
      const p = await notificationsApi.getPreferences();
      setCloudMuted(p.mutedCategories || []);
      setPushEnabled(p.pushEnabled !== false);
      setEmailMode(p.emailMode || 'daily');
      setChatAllMessages(p.chatAllMessages !== false);
      setChannelPrefs(p.channelPrefs || {});
      setEmailProviderConfigured(Boolean(p.emailProviderConfigured));
      if (Array.isArray(p.categories) && p.categories.length > 0) {
        setCategories(p.categories);
      }
    } catch {
      // Keep existing state on transient error
    } finally {
      setLoaded(true);
    }
  }, [isCloud]);

  useEffect(() => {
    if (!isCloud) return;
    let active = true;
    notificationsApi
      .getPreferences()
      .then((p) => {
        if (!active) return;
        setCloudMuted(p.mutedCategories || []);
        setPushEnabled(p.pushEnabled !== false);
        setEmailMode(p.emailMode || 'daily');
        setChatAllMessages(p.chatAllMessages !== false);
        setChannelPrefs(p.channelPrefs || {});
        setEmailProviderConfigured(Boolean(p.emailProviderConfigured));
        if (Array.isArray(p.categories) && p.categories.length > 0) {
          setCategories(p.categories);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [isCloud]);

  const handleToggleMute = async (catId: NotificationCategory) => {
    const isMuted = mutedCategories.includes(catId);
    const next = isMuted
      ? mutedCategories.filter((c) => c !== catId)
      : [...mutedCategories, catId];
    if (isCloud) {
      setCloudMuted(next);
      broadcastChange(next);
      try {
        const res = await notificationsApi.savePreferences(next);
        setCloudMuted(res.mutedCategories);
        broadcastChange(res.mutedCategories);
      } catch (err) {
        notify('Could not save preferences', err instanceof Error ? err.message : undefined, 'danger');
        void fetchPreferences();
      }
    } else {
      setDemoMuted(next);
      saveStringSet(DEMO_MUTED_KEY, new Set(next));
      broadcastChange(next);
    }
  };

  const handleToggleChannelPref = async (
    catId: NotificationCategory,
    channel: 'inApp' | 'push' | 'email'
  ) => {
    const existing = channelPrefs[catId] || {
      inApp: !mutedCategories.includes(catId),
      push: !mutedCategories.includes(catId),
      email: !mutedCategories.includes(catId),
    };
    const nextEntry = { ...existing, [channel]: !existing[channel] };
    const nextMap: ChannelPrefsMap = { ...channelPrefs, [catId]: nextEntry };
    setChannelPrefs(nextMap);
    if (isCloud) {
      try {
        await notificationsApi.savePreferences({ channelPrefs: nextMap });
      } catch (err) {
        notify('Could not save channel preference', err instanceof Error ? err.message : undefined, 'danger');
        void fetchPreferences();
      }
    }
  };

  const handleSaveGlobalPref = async (patch: {
    pushEnabled?: boolean;
    emailMode?: EmailDigestMode;
    chatAllMessages?: boolean;
  }) => {
    if (patch.pushEnabled !== undefined) setPushEnabled(patch.pushEnabled);
    if (patch.emailMode !== undefined) setEmailMode(patch.emailMode);
    if (patch.chatAllMessages !== undefined) setChatAllMessages(patch.chatAllMessages);
    if (isCloud) {
      try {
        await notificationsApi.savePreferences(patch);
        notify('Preferences saved', undefined, 'success');
      } catch (err) {
        notify('Could not save preferences', err instanceof Error ? err.message : undefined, 'danger');
        void fetchPreferences();
      }
    }
  };

  const handleSendTestEmail = async () => {
    setTestingEmail(true);
    try {
      const res = await notificationsApi.sendTestEmail();
      if (res.ok) {
        notify('Test email sent', 'Check your inbox.', 'success');
      } else {
        notify(
          res.configured ? 'Could not send email' : 'Email delivery unavailable',
          res.error || 'Email is not set up yet — please contact support.',
          'warning'
        );
      }
    } catch (err) {
      notify('Test email failed', err instanceof Error ? err.message : undefined, 'danger');
    } finally {
      setTestingEmail(false);
    }
  };

  const handleTestNotification = async () => {
    const ok = await showAppNotification(
      'iAgent Notification Test',
      'Browser alerts are active for tasks, leads, bookings, and affiliate events.',
      'iagent-test'
    );
    if (ok) {
      notify('Test Notification Sent', 'Check your device notification banner.', 'success');
    } else {
      notify('Alerts Not Active Yet', 'Tap "Enable" first to grant browser permission.', 'warning');
    }
  };

  const handleSyncBackfill = async () => {
    if (!isCloud) {
      notify('Demo feed refreshed', undefined, 'info');
      return;
    }
    setSyncing(true);
    try {
      const res = await notificationsApi.backfill();
      broadcastChange(mutedCategories);
      notify(
        res.created > 0 ? `Synced ${res.created} new alert${res.created === 1 ? '' : 's'}` : 'Up to date',
        'Checked CRM, tasks, appointments, inbox, affiliates & billing.',
        'success'
      );
    } catch {
      notify('Sync failed', 'Please try again.', 'danger');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="flex flex-col gap-4" data-testid="settings-notifications-panel">
      {/* Global Delivery Controls */}
      <div className="rounded-[18px] bg-[var(--bg-fill)] p-4 flex flex-col gap-3.5 border border-[var(--divider)]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">Push alerts</p>
            <p className="text-[12px] text-[var(--text-muted)]">
              Deliver alerts to your connected phones &amp; browsers
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSaveGlobalPref({ pushEnabled: !pushEnabled })}
            className={`relative w-10 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
              pushEnabled ? 'bg-[var(--accent)]' : 'bg-[var(--bg-fill-hover)]'
            }`}
            aria-label="Toggle push alerts"
            aria-pressed={pushEnabled}
          >
            <span
              className={`absolute top-0.5 w-5 h-5 rounded-full bg-[var(--bg-elevated)] shadow-sm transition-transform ${
                pushEnabled ? 'left-[18px]' : 'left-0.5'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--divider)]">
          <div>
            <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
              All agency chat messages
            </p>
            <p className="text-[12px] text-[var(--text-muted)]">
              Notify for every channel message, not just @mentions &amp; DMs
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSaveGlobalPref({ chatAllMessages: !chatAllMessages })}
            className={`relative w-10 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
              chatAllMessages ? 'bg-[var(--accent)]' : 'bg-[var(--bg-fill-hover)]'
            }`}
            aria-label="Toggle all agency chat notifications"
            aria-pressed={chatAllMessages}
          >
            <span
              className={`absolute top-0.5 w-5 h-5 rounded-full bg-[var(--bg-elevated)] shadow-sm transition-transform ${
                chatAllMessages ? 'left-[18px]' : 'left-0.5'
              }`}
            />
          </button>
        </div>

        <div className="pt-3 border-t border-[var(--divider)] flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                Email alerts &amp; digests
              </p>
              <p className="text-[12px] text-[var(--text-muted)]">
                {emailProviderConfigured
                  ? 'Choose how often to receive email summaries'
                  : 'Choose your preferred frequency — email alerts activate once email is enabled'}
              </p>
            </div>
            {isCloud ? (
              <button
                type="button"
                onClick={handleSendTestEmail}
                disabled={testingEmail}
                className="glass-btn rounded-full px-3 py-1 text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
              >
                <Mail className="w-3 h-3" />
                {testingEmail ? 'Sending…' : 'Test'}
              </button>
            ) : null}
          </div>
          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Email digest frequency">
            {(
              [
                { id: 'instant', label: 'Instant' },
                { id: 'hourly', label: 'Hourly' },
                { id: 'daily', label: 'Daily' },
                { id: 'off', label: 'Off' },
              ] as Array<{ id: EmailDigestMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={emailMode === opt.id}
                onClick={() => void handleSaveGlobalPref({ emailMode: opt.id })}
                className={`rounded-full py-1.5 text-[12px] font-medium cursor-pointer transition-colors ${
                  emailMode === opt.id
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Local Browser Alert Fallback */}
      <div className="rounded-[18px] bg-[var(--bg-fill)] px-4 py-3 border border-[var(--divider)] flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
          In-tab browser alerts:{' '}
          <span
            className={
              perm === 'granted' && browserAlertsEnabled
                ? 'text-[var(--status-ok)]'
                : 'text-[var(--text-muted)]'
            }
          >
            {perm === 'unsupported'
              ? 'Unsupported'
              : perm === 'granted' && browserAlertsEnabled
              ? 'Active'
              : perm === 'denied'
              ? 'Blocked'
              : 'Off'}
          </span>
        </p>
        <div className="flex items-center gap-1.5">
          {perm !== 'granted' || !browserAlertsEnabled ? (
            <button
              type="button"
              onClick={onEnableAlerts}
              className="glass-btn rounded-full px-3 py-1 text-[11.5px] font-medium cursor-pointer"
            >
              Enable
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleTestNotification}
            className="glass-btn rounded-full px-3 py-1 text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <Send className="w-3 h-3" /> Test
          </button>
        </div>
      </div>

      {/* Per-Category Channel Switches (Mute + In-App / Push / Email) */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-1">
          <p className="text-[12px] font-semibold text-[var(--text-muted)]">
            Notification categories {!loaded ? '(loading…)' : ''}
          </p>
          <div className="flex items-center gap-3 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            <span title="In-app bell"><Bell className="w-3 h-3 inline" /></span>
            <span title="Push alert"><Smartphone className="w-3 h-3 inline" /></span>
            <span title="Email"><Mail className="w-3 h-3 inline" /></span>
          </div>
        </div>
        <div className="list-group">
          {categories.map((cat) => {
            const muted = mutedCategories.includes(cat.id);
            const chPref = channelPrefs[cat.id] || {
              inApp: !muted,
              push: !muted,
              email: !muted,
            };
            const Icon = getCategoryIcon(cat.id);
            return (
              <div
                key={cat.id}
                className="w-full px-3.5 sm:px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[var(--bg-fill)] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => void handleToggleMute(cat.id)}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                  title={muted ? `Unmute ${cat.label}` : `Mute ${cat.label}`}
                >
                  <div
                    className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${
                      muted
                        ? 'bg-[var(--bg-fill)] text-[var(--text-muted)]'
                        : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    }`}
                  >
                    {muted ? <BellOff className="w-4 h-4" /> : <Icon className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <p
                      className={`text-[13px] font-medium truncate ${
                        muted ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {cat.label}
                    </p>
                    <p className="text-[11.5px] text-[var(--text-muted)] truncate">
                      {cat.description}
                    </p>
                  </div>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  {(['inApp', 'push', 'email'] as const).map((chKey) => {
                    const enabled = !muted && chPref[chKey] !== false;
                    const ChIcon = chKey === 'inApp' ? Bell : chKey === 'push' ? Smartphone : Mail;
                    return (
                      <button
                        key={chKey}
                        type="button"
                        onClick={() => void handleToggleChannelPref(cat.id, chKey)}
                        disabled={muted}
                        aria-label={`Toggle ${chKey} for ${cat.label}`}
                        title={`${chKey === 'inApp' ? 'In-app' : chKey === 'push' ? 'Push' : 'Email'}: ${enabled ? 'On' : 'Off'}`}
                        className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors disabled:opacity-35 ${
                          enabled
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                            : 'bg-[var(--bg-fill)] text-[var(--text-muted)] hover:bg-[var(--bg-fill-hover)]'
                        }`}
                      >
                        <ChIcon className="w-3.5 h-3.5" />
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        onClick={handleSyncBackfill}
        disabled={syncing}
        className="glass-btn rounded-full px-4 py-2.5 text-[13px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
        {syncing ? 'Syncing recent activity…' : 'Sync recent activity'}
      </button>
    </div>
  );
}
