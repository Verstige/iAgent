import type { AppTab } from '../types';

export interface IosPwaPushState {
  isIos: boolean;
  isIpados: boolean;
  isSafari: boolean;
  isStandalone: boolean;
  iosVersion: number | null;
  supportsNotificationApi: boolean;
  supportsServiceWorker: boolean;
  supportsPushManager: boolean;
  supportsWebPush: boolean;
  requiresHomeScreenInstall: boolean;
  needsIosUpgrade: boolean;
  permission: NotificationPermission | 'unsupported';
}

export interface NotificationDeepLink {
  tab: AppTab;
  entityType: string;
  entityId: string;
  subTab: string;
}

const VALID_TABS = new Set<string>([
  'home',
  'chat',
  'inbox',
  'walkthrough',
  'crm',
  'calendar',
  'tasks',
  'campaigns',
  'funnels',
  'workspace',
  'carriers',
  'payments',
  'affiliates',
  'leaderboard',
  'rankings',
  'demographics',
  'business',
  'downline',
  'onboarding',
  'education',
  'lookup',
  'social',
  'admin',
  'ai_outreach',
]);

export function detectIosPwaPushState(): IosPwaPushState {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isIos: false,
      isIpados: false,
      isSafari: false,
      isStandalone: false,
      iosVersion: null,
      supportsNotificationApi: false,
      supportsServiceWorker: false,
      supportsPushManager: false,
      supportsWebPush: false,
      requiresHomeScreenInstall: false,
      needsIosUpgrade: false,
      permission: 'unsupported',
    };
  }

  const ua = navigator.userAgent || '';
  const isIphoneOrIpod = /iPhone|iPod/i.test(ua);
  const isIpad =
    /iPad/i.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
  const isIos = isIphoneOrIpod || isIpad;
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);

  const isStandalone =
    Boolean(window.matchMedia?.('(display-mode: standalone)').matches) ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone === true);

  let iosVersion: number | null = null;
  if (isIos) {
    const match = ua.match(/OS (\d+)[_.](\d+)/i);
    if (match) {
      iosVersion = Number(`${match[1]}.${match[2]}`);
    }
  }

  const supportsNotificationApi = 'Notification' in window;
  const supportsServiceWorker = 'serviceWorker' in navigator;
  const supportsPushManager = 'PushManager' in window;

  const needsIosUpgrade = isIos && iosVersion !== null && iosVersion < 16.4;
  // On iOS 16.4+, Web Push ONLY works inside an installed Home Screen PWA (standalone mode)
  const requiresHomeScreenInstall = isIos && !isStandalone && !needsIosUpgrade;

  const supportsWebPush =
    supportsNotificationApi &&
    supportsServiceWorker &&
    supportsPushManager &&
    !requiresHomeScreenInstall &&
    !needsIosUpgrade;

  const permission: NotificationPermission | 'unsupported' = supportsNotificationApi
    ? Notification.permission
    : 'unsupported';

  return {
    isIos,
    isIpados: isIpad,
    isSafari,
    isStandalone,
    iosVersion,
    supportsNotificationApi,
    supportsServiceWorker,
    supportsPushManager,
    supportsWebPush,
    requiresHomeScreenInstall,
    needsIosUpgrade,
    permission,
  };
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function ensureServiceWorkerReady(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    let reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) {
      reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    }
    if (reg.installing) {
      await navigator.serviceWorker.ready;
    }
    return reg;
  } catch {
    return null;
  }
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg?.pushManager) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

/**
 * Must be called directly from a user gesture (click/tap) — required on iOS Safari PWA.
 */
export async function subscribeToWebPush(vapidPublicKey: string): Promise<{
  ok: boolean;
  permission: NotificationPermission | 'unsupported';
  subscription?: PushSubscriptionJSON;
  error?: string;
}> {
  const state = detectIosPwaPushState();
  if (state.requiresHomeScreenInstall) {
    return {
      ok: false,
      permission: state.permission,
      error: 'On iPhone/iPad, tap Share → Add to Home Screen first to enable push notifications.',
    };
  }
  if (state.needsIosUpgrade) {
    return {
      ok: false,
      permission: state.permission,
      error: 'Push notifications require iOS 16.4 or later.',
    };
  }
  if (!state.supportsNotificationApi || !state.supportsServiceWorker) {
    return {
      ok: false,
      permission: 'unsupported',
      error: 'This browser does not support Web Push notifications.',
    };
  }
  if (!vapidPublicKey) {
    return {
      ok: false,
      permission: state.permission,
      error: 'Push server key is unavailable right now.',
    };
  }

  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    return {
      ok: false,
      permission,
      error:
        permission === 'denied'
          ? 'Notifications are blocked. Enable them in your browser or iOS Settings → Notifications → iAgent.'
          : 'Notification permission was not granted.',
    };
  }

  const reg = await ensureServiceWorkerReady();
  if (!reg || !reg.pushManager) {
    return {
      ok: false,
      permission,
      error: 'Service worker push manager is unavailable.',
    };
  }

  try {
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }
    return {
      ok: true,
      permission,
      subscription: sub.toJSON(),
    };
  } catch (err) {
    return {
      ok: false,
      permission,
      error: err instanceof Error ? err.message : 'Could not subscribe to push notifications.',
    };
  }
}

export async function unsubscribeFromWebPush(): Promise<string | null> {
  const sub = await getExistingPushSubscription();
  if (!sub) return null;
  const endpoint = sub.endpoint;
  try {
    await sub.unsubscribe();
  } catch {
    // ignore browser unsubscribe error
  }
  return endpoint;
}

export async function setAppBadgeCount(count: number): Promise<void> {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    setAppBadge?: (c?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (n > 0 && typeof nav.setAppBadge === 'function') {
      await nav.setAppBadge(n);
    } else if (n === 0 && typeof nav.clearAppBadge === 'function') {
      await nav.clearAppBadge();
    }
  } catch {
    // Fallback to SW message if direct call fails
  }
  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'SET_BADGE', count: n });
    }
  } catch {
    // ignore
  }
}

export function parseDeepLinkFromSearch(search: string): NotificationDeepLink | null {
  try {
    const qs = new URLSearchParams(search || '');
    const rawTab = String(qs.get('ntfTab') || '').trim();
    if (!rawTab) return null;
    const tab = (VALID_TABS.has(rawTab) ? rawTab : 'home') as AppTab;
    return {
      tab,
      entityType: String(qs.get('ntfType') || '').trim(),
      entityId: String(qs.get('ntfId') || '').trim(),
      subTab: String(qs.get('ntfSub') || '').trim(),
    };
  } catch {
    return null;
  }
}

export function clearDeepLinkSearch(): void {
  try {
    const url = new URL(window.location.href);
    let changed = false;
    for (const key of ['ntfTab', 'ntfType', 'ntfId', 'ntfSub']) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    if (changed) {
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {
    // ignore
  }
}
