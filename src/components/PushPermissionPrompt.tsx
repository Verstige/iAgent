import { useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  PlusSquare,
  Send,
  Share,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import {
  notificationsApi,
  type PushSubscriptionInfo,
} from '../services/notificationsApi';
import {
  detectIosPwaPushState,
  getExistingPushSubscription,
  subscribeToWebPush,
  unsubscribeFromWebPush,
  type IosPwaPushState,
} from '../utils/push';

const DISMISS_KEY = 'iagent_push_prompt_dismissed_at_v1';
const COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;

function isBannerDismissedRecently(): boolean {
  try {
    const raw = Number(window.localStorage.getItem(DISMISS_KEY) || 0);
    return Number.isFinite(raw) && raw > 0 && Date.now() - raw < COOLDOWN_MS;
  } catch {
    return false;
  }
}

export function PushPermissionPrompt({
  isCloud,
  variant = 'card',
  onStatusChange,
  onToast,
}: {
  isCloud: boolean;
  variant?: 'banner' | 'card';
  onStatusChange?: (subscribed: boolean) => void;
  onToast?: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [pwaState, setPwaState] = useState<IosPwaPushState>(() => detectIosPwaPushState());
  const [subscribed, setSubscribed] = useState(false);
  const [currentEndpoint, setCurrentEndpoint] = useState('');
  const [devices, setDevices] = useState<PushSubscriptionInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(() =>
    variant === 'banner' ? isBannerDismissedRecently() : false
  );
  const [showIosGuide, setShowIosGuide] = useState(false);

  const refresh = useCallback(async () => {
    const nextState = detectIosPwaPushState();
    setPwaState(nextState);
    const localSub = await getExistingPushSubscription();
    const hasLocal = Boolean(localSub);
    setSubscribed(hasLocal);
    setCurrentEndpoint(localSub?.endpoint || '');
    onStatusChange?.(hasLocal);

    if (isCloud && variant === 'card') {
      try {
        const res = await notificationsApi.listPushSubscriptions();
        setDevices(res.subscriptions || []);
      } catch {
        // ignore transient errors
      }
    }
  }, [isCloud, variant, onStatusChange]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void refresh();
    }, 0);
    return () => window.clearTimeout(t);
  }, [refresh]);

  const handleEnablePush = async () => {
    if (!isCloud) {
      onToast?.('Sign in required', 'Sign in to your iAgent account to enable phone push alerts.', 'info');
      return;
    }
    setBusy(true);
    try {
      const vapid = await notificationsApi.getVapidPublicKey();
      const result = await subscribeToWebPush(vapid.publicKey);
      if (!result.ok || !result.subscription) {
        setPwaState(detectIosPwaPushState());
        onToast?.('Could not enable push', result.error || 'Please try again.', 'warning');
        return;
      }
      await notificationsApi.subscribePush({
        subscription: result.subscription,
        isStandalone: pwaState.isStandalone,
        userAgent: navigator.userAgent,
      });
      await refresh();
      onToast?.(
        'Push alerts enabled',
        'You will now receive lock-screen alerts for DMs, chat, emails, bookings & policy closes.',
        'success'
      );
    } catch (err) {
      onToast?.('Push setup failed', err instanceof Error ? err.message : undefined, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleDisableThisDevice = async () => {
    setBusy(true);
    try {
      const endpoint = (await unsubscribeFromWebPush()) || currentEndpoint;
      if (isCloud && endpoint) {
        await notificationsApi.unsubscribePush({ endpoint });
      }
      await refresh();
      onToast?.('Push disabled on this device', 'You can turn it back on anytime.', 'info');
    } catch (err) {
      onToast?.('Could not disable push', err instanceof Error ? err.message : undefined, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveDevice = async (device: PushSubscriptionInfo) => {
    try {
      await notificationsApi.unsubscribePush({ id: device.id });
      if (device.endpoint === currentEndpoint) {
        await unsubscribeFromWebPush();
      }
      await refresh();
      onToast?.('Device removed', device.deviceLabel, 'info');
    } catch (err) {
      onToast?.('Could not remove device', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const handleTestPush = async () => {
    setTesting(true);
    try {
      const res = await notificationsApi.sendTestPush();
      if (res.sent > 0) {
        onToast?.(
          'Test push sent',
          `Delivered to ${res.sent} device${res.sent === 1 ? '' : 's'}. Check your lock screen or notification tray.`,
          'success'
        );
      } else {
        onToast?.(
          'No active push device',
          'Tap "Enable Push" on this device first.',
          'warning'
        );
      }
    } catch (err) {
      onToast?.('Test push failed', err instanceof Error ? err.message : undefined, 'danger');
    } finally {
      setTesting(false);
    }
  };

  const handleDismissBanner = () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore
    }
    setBannerDismissed(true);
  };

  // Banner variant: hide when dismissed, already subscribed, denied, or unsupported desktop
  if (variant === 'banner') {
    if (!isCloud || bannerDismissed) return null;
    if (subscribed && pwaState.permission === 'granted') return null;
    if (pwaState.permission === 'denied') return null;
    if (!pwaState.supportsWebPush && !pwaState.requiresHomeScreenInstall) return null;

    return (
      <div className="mb-4 rounded-[18px] glass-surface border border-[var(--glass-border-outer)] px-4 py-3 flex flex-col gap-2.5">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-[11px] bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0 mt-0.5">
            {pwaState.requiresHomeScreenInstall ? (
              <Smartphone className="w-[18px] h-[18px]" />
            ) : (
              <BellRing className="w-[18px] h-[18px]" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-semibold text-[var(--text-primary)] leading-snug">
              {pwaState.requiresHomeScreenInstall
                ? 'Install iAgent for iPhone push alerts'
                : 'Turn on real-time push notifications'}
            </p>
            <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5 leading-snug">
              {pwaState.requiresHomeScreenInstall
                ? 'iOS requires adding iAgent to your Home Screen for lock-screen alerts on DMs, chat, emails & policy closes.'
                : 'Get instant alerts with exact titles for DMs, agency chat, emails, bookings, tasks & policy closes.'}
            </p>
            <div className="flex flex-wrap items-center gap-2 mt-2.5">
              {pwaState.requiresHomeScreenInstall ? (
                <button
                  type="button"
                  onClick={() => setShowIosGuide((v) => !v)}
                  className="primary-glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-medium cursor-pointer"
                >
                  {showIosGuide ? 'Hide steps' : 'How to install'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleEnablePush}
                  disabled={busy}
                  className="primary-glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-medium cursor-pointer disabled:opacity-60"
                >
                  {busy ? 'Enabling…' : 'Enable Push'}
                </button>
              )}
              <button
                type="button"
                onClick={handleDismissBanner}
                className="rounded-full px-3 py-1.5 text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-fill)] cursor-pointer transition-colors"
              >
                Not now
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismissBanner}
            aria-label="Dismiss push prompt"
            className="w-7 h-7 rounded-full hover:bg-[var(--bg-fill)] flex items-center justify-center text-[var(--text-muted)] cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {showIosGuide && pwaState.requiresHomeScreenInstall ? (
          <div className="rounded-[14px] bg-[var(--bg-fill)] px-3.5 py-3 text-[12.5px] text-[var(--text-secondary)] flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <Share className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <span>1. Tap the <strong>Share</strong> button in Safari.</span>
            </div>
            <div className="flex items-center gap-2">
              <PlusSquare className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <span>2. Scroll down and tap <strong>Add to Home Screen</strong>.</span>
            </div>
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <span>3. Open iAgent from your Home Screen and tap <strong>Enable Push</strong>.</span>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  // Card variant (used in NotificationCenter Preferences & SettingsModal)
  return (
    <div className="rounded-[18px] bg-[var(--bg-fill)] p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
              Phone &amp; Desktop Push (PWA)
            </p>
            {subscribed && pwaState.permission === 'granted' ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-ok-bg)] text-[var(--status-ok)] px-2 py-0.5 text-[11px] font-semibold">
                <CheckCircle2 className="w-3 h-3" /> Active
              </span>
            ) : null}
          </div>
          <p className="text-[12px] text-[var(--text-muted)] mt-0.5 leading-snug">
            {pwaState.needsIosUpgrade
              ? 'Update to iOS 16.4 or newer to enable Home Screen push alerts.'
              : pwaState.requiresHomeScreenInstall
              ? 'On iPhone/iPad, add iAgent to your Home Screen first to enable lock-screen push alerts.'
              : pwaState.permission === 'denied'
              ? 'Blocked in browser/device settings. Enable notifications in Settings → Notifications → iAgent.'
              : !pwaState.supportsWebPush
              ? 'Web Push is not supported in this browser.'
              : subscribed
              ? 'This device receives dynamic VAPID push alerts with exact event titles and badge counts.'
              : 'Receive instant lock-screen alerts even when iAgent is closed.'}
          </p>
        </div>
      </div>

      {pwaState.requiresHomeScreenInstall ? (
        <div className="rounded-[13px] bg-[var(--bg-elevated)]/70 border border-[var(--glass-border-outer)] px-3 py-2.5 text-[12px] text-[var(--text-secondary)] flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <Share className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span>1. Tap <strong>Share</strong> in Safari</span>
          </div>
          <div className="flex items-center gap-2">
            <PlusSquare className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span>2. Choose <strong>Add to Home Screen</strong></span>
          </div>
          <div className="flex items-center gap-2">
            <BellRing className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span>3. Launch from your Home Screen &amp; tap <strong>Enable Push</strong></span>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {pwaState.supportsWebPush && !subscribed && pwaState.permission !== 'denied' ? (
          <button
            type="button"
            onClick={handleEnablePush}
            disabled={busy}
            data-testid="enable-push-btn"
            className="primary-glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <BellRing className="w-3.5 h-3.5" />
            {busy ? 'Enabling…' : 'Enable Push'}
          </button>
        ) : null}

        {subscribed ? (
          <>
            <button
              type="button"
              onClick={handleTestPush}
              disabled={testing}
              data-testid="test-push-btn"
              className="glass-btn rounded-full px-3 py-1.5 text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Send className="w-3 h-3" />
              {testing ? 'Sending…' : 'Send Test Push'}
            </button>
            <button
              type="button"
              onClick={handleDisableThisDevice}
              disabled={busy}
              className="rounded-full px-3 py-1.5 text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)] cursor-pointer transition-colors"
            >
              Disable on this device
            </button>
          </>
        ) : null}
      </div>

      {isCloud && devices.length > 0 ? (
        <div className="pt-2 border-t border-[var(--divider)] flex flex-col gap-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            Connected devices ({devices.length})
          </p>
          {devices.map((dev) => (
            <div
              key={dev.id}
              className="flex items-center justify-between gap-2 text-[12px] text-[var(--text-secondary)] py-1"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Smartphone className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                <span className="truncate">
                  {dev.deviceLabel}
                  {dev.isStandalone ? ' · Home Screen' : ''}
                  {dev.endpoint === currentEndpoint ? ' (This device)' : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleRemoveDevice(dev)}
                aria-label={`Remove ${dev.deviceLabel}`}
                className="w-6 h-6 rounded-full hover:bg-[var(--status-danger-bg)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer shrink-0"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
