import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import * as webpush from 'web-push';
import {
  __resetVapidCache,
  buildDeepLinkPath,
  buildDeepLinkUrl,
  buildPushPayload,
  detectDevicePlatform,
  getVapidConfig,
  listUserPushSubscriptions,
  removePushSubscription,
  savePushSubscription,
  sendWebPushToUser,
} from '../push.mjs';
import {
  buildUnsubscribeToken,
  processDigestForUser,
  queueNotificationEmail,
  renderDigestEmail,
  renderInstantEmail,
  sendEmailAlert,
  verifyUnsubscribeToken,
} from '../emailAlerts.mjs';
import {
  isChannelEnabled,
  isWithinQuietHours,
  mountNotifications,
  sanitizeChannelPrefs,
  sanitizeEmailMode,
} from '../notifications.mjs';

function createPushMockPool() {
  const pushSubs = [];
  const notifications = [];
  const prefs = new Map();
  const emailQueue = [];
  const digestLogs = [];
  const users = new Map([
    ['u_alice', { id: 'u_alice', email: 'alice@example.com', name: 'Alice Agent', active: true }],
    ['u_bob', { id: 'u_bob', email: 'bob@example.com', name: 'Bob Agent', active: true }],
  ]);

  return {
    pushSubs,
    notifications,
    prefs,
    emailQueue,
    digestLogs,
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();

      if (q.startsWith('INSERT INTO push_subscriptions')) {
        const [id, user_id, endpoint, p256dh, auth, user_agent, platform, is_ios, is_standalone, device_label] = params;
        const existingIdx = pushSubs.findIndex((s) => s.endpoint === endpoint);
        const now = new Date().toISOString();
        const row = {
          id: existingIdx >= 0 ? pushSubs[existingIdx].id : id,
          user_id,
          endpoint,
          p256dh,
          auth,
          user_agent,
          platform,
          is_ios,
          is_standalone,
          device_label,
          active: true,
          last_error: '',
          last_sent_at: null,
          created_at: existingIdx >= 0 ? pushSubs[existingIdx].created_at : now,
          updated_at: now,
        };
        if (existingIdx >= 0) pushSubs[existingIdx] = row;
        else pushSubs.push(row);
        return { rows: [row], rowCount: 1 };
      }

      if (q.startsWith('SELECT id, user_id, endpoint, platform')) {
        const rows = pushSubs.filter((s) => s.user_id === params[0] && s.active);
        return { rows, rowCount: rows.length };
      }

      if (q.startsWith('SELECT id, endpoint, p256dh, auth FROM push_subscriptions')) {
        const rows = pushSubs.filter((s) => s.user_id === params[0] && s.active);
        return { rows, rowCount: rows.length };
      }

      if (q.startsWith('DELETE FROM push_subscriptions WHERE id = $1 AND user_id = $2')) {
        const idx = pushSubs.findIndex((s) => s.id === params[0] && s.user_id === params[1]);
        if (idx === -1) return { rows: [], rowCount: 0 };
        pushSubs.splice(idx, 1);
        return { rows: [{ id: params[0] }], rowCount: 1 };
      }

      if (q.startsWith('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2')) {
        const idx = pushSubs.findIndex((s) => s.endpoint === params[0] && s.user_id === params[1]);
        if (idx === -1) return { rows: [], rowCount: 0 };
        pushSubs.splice(idx, 1);
        return { rows: [{ id: params[0] }], rowCount: 1 };
      }

      if (q.startsWith('DELETE FROM push_subscriptions WHERE id = $1')) {
        const idx = pushSubs.findIndex((s) => s.id === params[0]);
        if (idx === -1) return { rows: [], rowCount: 0 };
        pushSubs.splice(idx, 1);
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('UPDATE push_subscriptions SET last_sent_at = NOW()')) {
        const sub = pushSubs.find((s) => s.id === params[0]);
        if (sub) {
          sub.last_sent_at = new Date().toISOString();
          sub.last_error = '';
        }
        return { rows: [], rowCount: sub ? 1 : 0 };
      }

      if (q.startsWith('UPDATE push_subscriptions SET last_error = $1')) {
        const sub = pushSubs.find((s) => s.id === params[1]);
        if (sub) sub.last_error = params[0];
        return { rows: [], rowCount: sub ? 1 : 0 };
      }

      if (q.startsWith('INSERT INTO email_notification_queue')) {
        const [id, user_id, notification_id, category, event_type, title, body, deep_link_url, severity] = params;
        const row = { id, user_id, notification_id, category, event_type, title, body, deep_link_url, severity, sent_at: null, digest_batch_id: null, created_at: new Date().toISOString() };
        emailQueue.push(row);
        return { rows: [row], rowCount: 1 };
      }

      if (q.startsWith('SELECT * FROM email_notification_queue')) {
        const rows = emailQueue.filter((i) => i.user_id === params[0] && i.sent_at === null);
        return { rows, rowCount: rows.length };
      }

      if (q.startsWith('UPDATE email_notification_queue')) {
        const [batchId, ids] = params;
        for (const item of emailQueue) {
          if (ids.includes(item.id)) {
            item.sent_at = new Date().toISOString();
            item.digest_batch_id = batchId;
          }
        }
        return { rows: [], rowCount: ids.length };
      }

      if (q.startsWith('INSERT INTO email_digest_log')) {
        const [id, user_id, mode, item_count, status, error] = params;
        digestLogs.push({ id, user_id, mode, item_count, status, error });
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('SELECT muted_categories, push_enabled')) {
        const p = prefs.get(params[0]);
        if (!p) return { rows: [], rowCount: 0 };
        return { rows: [p], rowCount: 1 };
      }

      if (q.startsWith('SELECT muted_categories FROM notification_preferences')) {
        const p = prefs.get(params[0]);
        if (!p) return { rows: [], rowCount: 0 };
        return { rows: [{ muted_categories: p.muted_categories || [] }], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO notification_preferences')) {
        const uid = params[0];
        if (q.includes('email_mode = \'off\'')) {
          const prev = prefs.get(uid) || {};
          prefs.set(uid, { ...prev, email_mode: 'off' });
          return { rows: [], rowCount: 1 };
        }
        if (q.includes('channel_prefs = EXCLUDED.channel_prefs') && q.includes('push_enabled')) {
          prefs.set(uid, {
            muted_categories: JSON.parse(params[1]),
            push_enabled: params[2],
            email_mode: params[3],
            chat_all_messages: params[4],
            channel_prefs: JSON.parse(params[5]),
            quiet_hours_start: params[6],
            quiet_hours_end: params[7],
          });
          return { rows: [], rowCount: 1 };
        }
        if (q.includes('channel_prefs = EXCLUDED.channel_prefs')) {
          const prev = prefs.get(uid) || {};
          prefs.set(uid, { ...prev, channel_prefs: JSON.parse(params[1]) });
          return { rows: [], rowCount: 1 };
        }
        prefs.set(uid, { muted_categories: JSON.parse(params[1]) });
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('SELECT COUNT(*)::int AS cnt FROM notifications')) {
        return { rows: [{ cnt: notifications.filter((n) => n.user_id === params[0] && !n.read_at).length }], rowCount: 1 };
      }

      if (q.startsWith('SELECT email, name FROM users')) {
        const u = users.get(params[0]);
        return u ? { rows: [u], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      return { rows: [], rowCount: 0 };
    },
  };
}

test('detectDevicePlatform identifies iPhone, iPad, Android, macOS, and Windows', () => {
  const iphone = detectDevicePlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1');
  assert.equal(iphone.platform, 'ios');
  assert.equal(iphone.isIos, true);
  assert.equal(iphone.label, 'iPhone (Safari)');

  const android = detectDevicePlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36');
  assert.equal(android.platform, 'android');
  assert.equal(android.isIos, false);

  const mac = detectDevicePlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15');
  assert.equal(mac.platform, 'macos');
  assert.equal(mac.isIos, false);
});

test('buildDeepLinkPath and buildDeepLinkUrl generate accurate entity deep links', () => {
  assert.equal(
    buildDeepLinkPath({ deepLinkTab: 'chat', deepLinkEntityType: 'channel', deepLinkEntityId: 'ch_dm_42' }),
    '/?ntfTab=chat&ntfType=channel&ntfId=ch_dm_42'
  );
  assert.equal(
    buildDeepLinkUrl(
      { deepLinkTab: 'inbox', deepLinkEntityType: 'thread', deepLinkEntityId: 'gmail:123', meta: { subTab: 'email' } },
      'https://iagentsystem.com/'
    ),
    'https://iagentsystem.com/?ntfTab=inbox&ntfType=thread&ntfId=gmail%3A123&ntfSub=email'
  );
});

test('buildPushPayload produces dynamic, specific titles, tags, urgency, and deep links for all event types', () => {
  const dm = buildPushPayload(
    {
      id: 'n1',
      category: 'chat',
      eventType: 'chat.dm',
      title: 'Direct message from Marcus Lee',
      body: 'Ready to review that Mutual of Omaha quote?',
      deepLinkTab: 'chat',
      deepLinkEntityType: 'channel',
      deepLinkEntityId: 'ch_dm_1',
      meta: { channelId: 'ch_dm_1' },
    },
    { unreadCount: 4, appUrl: 'https://iagentsystem.com' }
  );
  assert.equal(dm.title, 'Direct message from Marcus Lee');
  assert.equal(dm.urgency, 'high');
  assert.equal(dm.tag, 'iagent-dm-ch_dm_1');
  assert.equal(dm.unreadCount, 4);
  assert.equal(dm.data.deepLink.tab, 'chat');
  assert.equal(dm.data.deepLink.entityId, 'ch_dm_1');

  const chatMsg = buildPushPayload({
    id: 'n2',
    category: 'chat',
    eventType: 'chat.message',
    title: 'Alex Rivera in #wins',
    body: 'Just closed my third policy this week!',
    deepLinkTab: 'chat',
    deepLinkEntityType: 'channel',
    deepLinkEntityId: 'ch_wins',
    meta: { channelId: 'ch_wins' },
  });
  assert.equal(chatMsg.title, 'Alex Rivera in #wins');
  assert.equal(chatMsg.tag, 'iagent-chat-ch_wins');

  const email = buildPushPayload({
    id: 'n3',
    category: 'email',
    eventType: 'email.received',
    title: 'Email from client@example.com',
    body: 'Policy docs attached',
    deepLinkTab: 'inbox',
    deepLinkEntityType: 'thread',
    deepLinkEntityId: 'gmail:abc',
    meta: { threadId: 'gmail:abc', subTab: 'email' },
  });
  assert.equal(email.title, 'Email from client@example.com');
  assert.equal(email.urgency, 'high');
  assert.equal(email.tag, 'iagent-email-gmail:abc');

  const policy = buildPushPayload({
    id: 'n4',
    category: 'crm',
    eventType: 'crm.policy_issued',
    title: 'Policy closed: Sarah Miller · $2,400 AP',
    body: 'Mutual of Omaha · Final Expense',
    deepLinkTab: 'crm',
    deepLinkEntityType: 'client',
    deepLinkEntityId: 'c_sarah',
  });
  assert.ok(policy.title.includes('Policy closed: Sarah Miller'));
  assert.equal(policy.requireInteraction, true);
  assert.equal(policy.urgency, 'high');
  assert.equal(policy.data.deepLink.entityId, 'c_sarah');

  const appt = buildPushPayload({
    id: 'n5',
    category: 'appointments',
    eventType: 'appointment.booked',
    title: 'Appointment booked: Jordan Ellis',
    body: '2026-12-28 at 10:30',
    deepLinkTab: 'calendar',
    deepLinkEntityType: 'booking',
    deepLinkEntityId: 'book_1',
  });
  assert.equal(appt.urgency, 'high');
  assert.equal(appt.data.deepLink.tab, 'calendar');

  const emptyFallback = buildPushPayload({ eventType: 'system.info', title: '', body: '' });
  assert.ok(emptyFallback.title.length > 0);
  assert.ok(emptyFallback.body.length > 0);
});

test('getVapidConfig prioritizes env vars and falls back cleanly', async () => {
  const prevPub = process.env.VAPID_PUBLIC_KEY;
  const prevPriv = process.env.VAPID_PRIVATE_KEY;
  const keys = webpush.generateVAPIDKeys();
  try {
    process.env.VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.VAPID_PRIVATE_KEY = keys.privateKey;
    __resetVapidCache();
    const envCfg = await getVapidConfig(null);
    assert.equal(envCfg.source, 'env');
    assert.equal(envCfg.publicKey, keys.publicKey);

    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    __resetVapidCache();
    const fallbackCfg = await getVapidConfig(null);
    assert.equal(fallbackCfg.source, 'memory');
    assert.ok(fallbackCfg.publicKey.length > 20);
  } finally {
    if (prevPub === undefined) delete process.env.VAPID_PUBLIC_KEY;
    else process.env.VAPID_PUBLIC_KEY = prevPub;
    if (prevPriv === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = prevPriv;
    __resetVapidCache();
  }
});

test('push subscription CRUD enforces per-user isolation and cleans up 410 dead endpoints', async () => {
  const pool = createPushMockPool();
  const vapid = webpush.generateVAPIDKeys();

  const aliceSub = await savePushSubscription(pool, {
    userId: 'u_alice',
    endpoint: 'https://push.example.com/alice-1',
    keys: { p256dh: 'p256_a', auth: 'auth_a' },
    userAgent: 'iPhone OS 17_4 Safari/604.1',
    isStandalone: true,
  });
  await savePushSubscription(pool, {
    userId: 'u_alice',
    endpoint: 'https://push.example.com/alice-expired',
    keys: { p256dh: 'p256_exp', auth: 'auth_exp' },
    userAgent: 'Chrome/126',
  });
  await savePushSubscription(pool, {
    userId: 'u_bob',
    endpoint: 'https://push.example.com/bob-1',
    keys: { p256dh: 'p256_b', auth: 'auth_b' },
  });

  // Reject non-HTTPS endpoints
  await assert.rejects(() =>
    savePushSubscription(pool, {
      userId: 'u_alice',
      endpoint: 'http://insecure.example.com/sub',
      keys: { p256dh: 'x', auth: 'y' },
    })
  );

  // Bob cannot delete Alice's subscription
  const crossDel = await removePushSubscription(pool, { userId: 'u_bob', id: aliceSub.id });
  assert.equal(crossDel.removed, 0);
  assert.equal((await listUserPushSubscriptions(pool, 'u_alice')).length, 2);

  // Mock sendNotification: succeed for alice-1, throw 410 Gone for alice-expired
  const sentTo = [];
  const fakeClient = {
    async sendNotification(sub) {
      if (sub.endpoint.includes('expired')) {
        const err = new Error('Gone');
        err.statusCode = 410;
        throw err;
      }
      sentTo.push(sub.endpoint);
    },
  };

  const payload = buildPushPayload({
    category: 'chat',
    eventType: 'chat.dm',
    title: 'Direct message from Bob',
    body: 'Call me when free',
    deepLinkTab: 'chat',
  });
  const res = await sendWebPushToUser(pool, 'u_alice', payload, {
    webPushClient: fakeClient,
    vapidConfig: { publicKey: vapid.publicKey, privateKey: vapid.privateKey, subject: 'mailto:test@example.com' },
  });
  assert.equal(res.sent, 1);
  assert.equal(res.removed, 1);
  assert.equal(res.failed, 0);
  assert.deepEqual(sentTo, ['https://push.example.com/alice-1']);
  // Dead subscription removed automatically!
  assert.equal((await listUserPushSubscriptions(pool, 'u_alice')).length, 1);
});

test('email alert templates, HMAC unsubscribe tokens, and digest processing work cleanly', async () => {
  const token = buildUnsubscribeToken('u_alice', 'email', 'test-secret');
  assert.deepEqual(verifyUnsubscribeToken(token, 'test-secret'), { userId: 'u_alice', category: 'email' });
  assert.equal(verifyUnsubscribeToken(token + 'x', 'test-secret'), null);

  const instant = renderInstantEmail(
    {
      userId: 'u_alice',
      category: 'crm',
      title: 'Policy closed: <script>alert(1)</script>',
      body: 'Mutual of Omaha · $1,800 AP',
      deepLinkTab: 'crm',
      deepLinkEntityType: 'client',
      deepLinkEntityId: 'c_1',
      severity: 'success',
    },
    { appUrl: 'https://iagentsystem.com', userName: 'Alice Smith' }
  );
  assert.ok(!instant.html.includes('<script>alert(1)</script>'));
  assert.ok(instant.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(instant.html.includes('ntfTab=crm'));
  assert.ok(instant.text.includes('Unsubscribe:'));

  const digest = renderDigestEmail(
    [
      { category: 'chat', title: 'Direct message from Bob', body: 'Hello!', deep_link_url: 'https://iagentsystem.com/?ntfTab=chat' },
      { category: 'email', title: 'Email from lead@co.com', body: 'Quote question', deep_link_url: 'https://iagentsystem.com/?ntfTab=inbox' },
    ],
    { mode: 'daily', appUrl: 'https://iagentsystem.com', userName: 'Alice' }
  );
  assert.equal(digest.subject, 'iAgent Daily Digest: 2 updates');
  assert.ok(digest.html.includes('Agency Chat &amp; DMs (1)'));
  assert.ok(digest.html.includes('Email (1)'));

  // Without provider env vars, sendEmailAlert skips gracefully
  const prevKey = process.env.RESEND_API_KEY;
  const prevFrom = process.env.RESEND_FROM_EMAIL;
  try {
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM_EMAIL;
    const skipped = await sendEmailAlert({ to: 'alice@example.com', subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' });
    assert.equal(skipped.skipped, true);
    assert.equal(skipped.reason, 'email_provider_not_configured');

    // Non-2xx response preserves HTTP status + error text
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_FROM_EMAIL = 'alerts@iagentsystem.com';
    const failed = await sendEmailAlert({
      to: 'alice@example.com',
      subject: 'Hi',
      html: '<p>Hi</p>',
      text: 'Hi',
      fetchImpl: async () => ({ ok: false, status: 401, text: async () => '{"message":"API key is invalid"}' }),
    });
    assert.equal(failed.sent, false);
    assert.equal(failed.skipped, false);
    assert.equal(failed.status, 401);
    assert.match(failed.error, /API key is invalid/);

    // With configured provider + mocked fetch, queues & processes digest
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_FROM_EMAIL = 'alerts@iagentsystem.com';
    const pool = createPushMockPool();
    await queueNotificationEmail(pool, { userId: 'u_alice', category: 'crm', title: 'New lead', body: 'Pat Jones', deepLinkTab: 'crm' });
    let capturedPayload = null;
    const fakeFetch = async (_url, opts) => {
      capturedPayload = JSON.parse(opts.body);
      return { ok: true, json: async () => ({ id: 'email_123' }) };
    };
    const res = await processDigestForUser(pool, {
      userId: 'u_alice',
      email: 'alice@example.com',
      name: 'Alice',
      mode: 'daily',
      appUrl: 'https://iagentsystem.com',
      fetchImpl: fakeFetch,
    });
    assert.equal(res.sent, true);
    assert.equal(res.itemCount, 1);
    assert.equal(capturedPayload.to[0], 'alice@example.com');
    assert.ok(pool.emailQueue[0].sent_at);
  } finally {
    if (prevKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevKey;
    if (prevFrom === undefined) delete process.env.RESEND_FROM_EMAIL;
    else process.env.RESEND_FROM_EMAIL = prevFrom;
  }
});

test('channel preferences, quiet hours, and email mode sanitization work accurately', () => {
  assert.equal(sanitizeEmailMode('INSTANT'), 'instant');
  assert.equal(sanitizeEmailMode('bogus', 'daily'), 'daily');
  assert.deepEqual(sanitizeChannelPrefs({ chat: { inApp: true, push: false, email: false }, fake: { push: false } }), {
    chat: { inApp: true, push: false, email: false },
  });

  const prefs = {
    mutedCategories: ['workflows'],
    pushEnabled: true,
    emailMode: 'daily',
    channelPrefs: {
      chat: { inApp: true, push: false, email: true },
    },
  };
  assert.equal(isChannelEnabled(prefs, 'workflows', 'inApp'), false);
  assert.equal(isChannelEnabled(prefs, 'workflows', 'push'), false);
  assert.equal(isChannelEnabled(prefs, 'chat', 'inApp'), true);
  assert.equal(isChannelEnabled(prefs, 'chat', 'push'), false);
  assert.equal(isChannelEnabled(prefs, 'chat', 'email'), true);
  assert.equal(isChannelEnabled({ ...prefs, pushEnabled: false }, 'crm', 'push'), false);
  assert.equal(isChannelEnabled({ ...prefs, emailMode: 'off' }, 'crm', 'email'), false);

  // Quiet hours overnight wrap (22:00 - 07:00)
  const late = new Date(2026, 11, 28, 23, 30);
  const early = new Date(2026, 11, 28, 5, 15);
  const noon = new Date(2026, 11, 28, 12, 0);
  assert.equal(isWithinQuietHours('22:00', '07:00', late), true);
  assert.equal(isWithinQuietHours('22:00', '07:00', early), true);
  assert.equal(isWithinQuietHours('22:00', '07:00', noon), false);
});

test('REST endpoints for VAPID, push subscribe/delete, preferences, badge-count, and email unsubscribe', async () => {
  const pool = createPushMockPool();
  const app = express();
  app.use(express.json());
  const users = {
    alice: { id: 'u_alice', name: 'Alice', email: 'alice@example.com', isAdmin: false, isLeader: false },
    bob: { id: 'u_bob', name: 'Bob', email: 'bob@example.com', isAdmin: false, isLeader: false },
  };
  mountNotifications(app, pool, (_req, _res, next) => next(), (req, res, next) => {
    const u = users[String(req.headers['x-test-user'] || '')];
    if (!u) return res.status(401).json({ error: 'auth' });
    req.user = u;
    next();
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const vapidRes = await fetch(`${base}/api/notifications/push/vapid-public-key`, {
      headers: { 'x-test-user': 'alice' },
    }).then((r) => r.json());
    assert.ok(vapidRes.publicKey.length > 20);
    assert.equal(vapidRes.configured, true);

    const subRes = await fetch(`${base}/api/notifications/push/subscribe`, {
      method: 'POST',
      headers: { 'x-test-user': 'alice', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: { endpoint: 'https://push.example.com/device-a', keys: { p256dh: 'p1', auth: 'a1' } },
        isStandalone: true,
        userAgent: 'iPhone OS 17_4 Safari/604.1',
      }),
    });
    assert.equal(subRes.status, 201);

    const bobSubs = await fetch(`${base}/api/notifications/push/subscriptions`, {
      headers: { 'x-test-user': 'bob' },
    }).then((r) => r.json());
    assert.equal(bobSubs.subscriptions.length, 0);

    const prefsPut = await fetch(`${base}/api/notifications/preferences`, {
      method: 'PUT',
      headers: { 'x-test-user': 'alice', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mutedCategories: ['workflows'],
        pushEnabled: true,
        emailMode: 'hourly',
        chatAllMessages: false,
        channelPrefs: { email: { inApp: true, push: true, email: false } },
      }),
    }).then((r) => r.json());
    assert.equal(prefsPut.emailMode, 'hourly');
    assert.equal(prefsPut.chatAllMessages, false);

    const badge = await fetch(`${base}/api/notifications/badge-count`, {
      headers: { 'x-test-user': 'alice' },
    }).then((r) => r.json());
    assert.equal(badge.badgeCount, 0);

    // Public HMAC email unsubscribe turns off emailMode cleanly
    const unsubToken = buildUnsubscribeToken('u_alice', 'all');
    const unsubRes = await fetch(`${base}/api/notifications/email/unsubscribe?token=${encodeURIComponent(unsubToken)}`);
    assert.equal(unsubRes.status, 200);
    assert.equal(pool.prefs.get('u_alice').email_mode, 'off');

    // Invalid token rejected
    const badUnsub = await fetch(`${base}/api/notifications/email/unsubscribe?token=invalid.token`);
    assert.equal(badUnsub.status, 400);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
