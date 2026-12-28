const CACHE = 'iagent-shell-v4';
const OFFLINE_URL = '/offline-reference.html';
const DEFAULT_ICON = '/brand/iagent-icon-192-v3.png';
const PRECACHE_ASSETS = [
  '/manifest.webmanifest',
  '/brand/iagent-mark-v4.svg',
  '/brand/iagent-icon-192-v3.png',
  '/brand/iagent-icon-512-v3.png',
  '/brand/iagent-icon-192-maskable.png',
  '/brand/iagent-icon-512-maskable.png',
  '/brand/apple-touch-icon-180.png',
];

async function updateAppBadge(count) {
  try {
    if (typeof count !== 'number' || !Number.isFinite(count)) return;
    const n = Math.max(0, Math.floor(count));
    if (n > 0 && self.navigator && typeof self.navigator.setAppBadge === 'function') {
      await self.navigator.setAppBadge(n);
    } else if (n === 0 && self.navigator && typeof self.navigator.clearAppBadge === 'function') {
      await self.navigator.clearAppBadge();
    }
  } catch {
    // Badge API is optional and may throw when denied/unsupported
  }
}

function safeParsePushPayload(event) {
  if (!event.data) {
    return {
      title: 'iAgent Update',
      body: 'Open iAgent to view your latest activity.',
      tag: 'iagent-alert',
      url: '/',
      data: { url: '/', deepLink: { tab: 'home' } },
    };
  }
  try {
    const parsed = event.data.json();
    if (parsed && typeof parsed === 'object') {
      return {
        title: String(parsed.title || 'iAgent Update').slice(0, 120),
        body: String(parsed.body || 'Tap to open in iAgent.').slice(0, 240),
        icon: parsed.icon || DEFAULT_ICON,
        badge: parsed.badge || DEFAULT_ICON,
        tag: String(parsed.tag || 'iagent-alert').slice(0, 100),
        renotify: parsed.renotify !== false,
        requireInteraction: Boolean(parsed.requireInteraction),
        unreadCount: typeof parsed.unreadCount === 'number' ? parsed.unreadCount : undefined,
        url: String(parsed.url || parsed.data?.url || '/'),
        data: parsed.data && typeof parsed.data === 'object' ? parsed.data : { url: parsed.url || '/' },
        timestamp: typeof parsed.timestamp === 'number' ? parsed.timestamp : Date.now(),
      };
    }
  } catch {
    // Fall through to plain text fallback
  }
  try {
    const text = event.data.text();
    return {
      title: 'iAgent Update',
      body: String(text || 'Tap to open in iAgent.').slice(0, 240),
      icon: DEFAULT_ICON,
      badge: DEFAULT_ICON,
      tag: 'iagent-alert',
      renotify: true,
      url: '/',
      data: { url: '/', deepLink: { tab: 'home' } },
    };
  } catch {
    return {
      title: 'iAgent Update',
      body: 'Open iAgent to view your latest activity.',
      icon: DEFAULT_ICON,
      badge: DEFAULT_ICON,
      tag: 'iagent-alert',
      renotify: true,
      url: '/',
      data: { url: '/', deepLink: { tab: 'home' } },
    };
  }
}

function resolveSameOriginUrl(rawUrl) {
  try {
    const resolved = new URL(rawUrl || '/', self.location.origin);
    if (resolved.origin !== self.location.origin) {
      return `${self.location.origin}${resolved.pathname}${resolved.search}`;
    }
    return resolved.href;
  } catch {
    return `${self.location.origin}/`;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await cache.add(OFFLINE_URL);
      await Promise.allSettled(PRECACHE_ASSETS.map((url) => cache.add(url)));
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((k) => (k.startsWith('iagent-reference-') || k.startsWith('iagent-shell-')) && k !== CACHE)
            .map((k) => caches.delete(k))
        )
      ),
      self.clients.claim(),
    ])
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/ws' || url.pathname === '/sw.js') return;

  // Network-first for HTML navigations with offline reference fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match(OFFLINE_URL))
    );
    return;
  }

  // Cache-first for Vite content-hashed immutable assets
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        });
      })
    );
    return;
  }

  // Stale-while-revalidate for brand icons, splash screens, and manifest
  if (url.pathname.startsWith('/brand/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      caches.match(request).then((cached) => {
        const fresh = fetch(request)
          .then((res) => {
            if (res.ok && res.type === 'basic') {
              const copy = res.clone();
              caches.open(CACHE).then((cache) => cache.put(request, copy));
            }
            return res;
          })
          .catch(() => cached);
        return cached || fresh;
      })
    );
  }
});

// Web Push handler — ALWAYS calls showNotification (critical iOS Safari PWA requirement:
// iOS revokes push subscriptions after 3 silent pushes without displaying a notification)
self.addEventListener('push', (event) => {
  const payload = safeParsePushPayload(event);
  const notificationOptions = {
    body: payload.body,
    icon: payload.icon || DEFAULT_ICON,
    badge: payload.badge || DEFAULT_ICON,
    tag: payload.tag || 'iagent-alert',
    renotify: payload.renotify !== false,
    requireInteraction: Boolean(payload.requireInteraction),
    timestamp: payload.timestamp || Date.now(),
    data: {
      ...(payload.data || {}),
      url: payload.data?.url || payload.url || '/',
    },
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(payload.title || 'iAgent Update', notificationOptions),
      typeof payload.unreadCount === 'number' ? updateAppBadge(payload.unreadCount) : Promise.resolve(),
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
        for (const client of clientList) {
          client.postMessage({
            type: 'PUSH_RECEIVED',
            unreadCount: payload.unreadCount,
            data: notificationOptions.data,
          });
        }
      }),
    ])
  );
});

// Deep-link navigation on notification click (works closed, backgrounded, or foregrounded)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = resolveSameOriginUrl(data.url || '/');
  const deepLink = data.deepLink || null;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          await client.focus();
          client.postMessage({
            type: 'NOTIFICATION_DEEP_LINK',
            url: targetUrl,
            deepLink,
            notificationId: data.notificationId || '',
            category: data.category || '',
          });
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

// Handle browser-initiated push subscription rotation
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        client.postMessage({
          type: 'PUSH_SUBSCRIPTION_CHANGED',
          hasNewSubscription: Boolean(event.newSubscription),
        });
      }
    })
  );
});

// Allow client app to sync app icon badge through the SW when needed
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SET_BADGE') {
    event.waitUntil(updateAppBadge(Number(event.data.count) || 0));
  }
});
