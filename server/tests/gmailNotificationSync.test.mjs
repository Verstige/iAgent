import test from 'node:test';
import assert from 'node:assert/strict';
import { syncGmailNotifications } from '../mail.mjs';

function makeFakePool({ connections, emailInAppEnabled = true }) {
  const syncState = new Map();
  const seen = new Set();
  const notifications = [];

  return {
    syncState,
    seen,
    notifications,
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.includes('FROM composio_connections')) {
        return { rowCount: connections.length, rows: connections };
      }
      if (s.startsWith('INSERT INTO gmail_notification_sync')) {
        const [ownerId, connId] = params;
        if (syncState.has(ownerId)) return { rowCount: 0, rows: [] };
        syncState.set(ownerId, { connected_account_id: connId });
        return { rowCount: 1, rows: [{ owner_id: ownerId }] };
      }
      if (s.startsWith('SELECT connected_account_id FROM gmail_notification_sync')) {
        const cur = syncState.get(params[0]);
        return { rowCount: cur ? 1 : 0, rows: cur ? [cur] : [] };
      }
      if (s.startsWith('UPDATE gmail_notification_sync SET connected_account_id=')) {
        syncState.set(params[0], { connected_account_id: params[1] });
        return { rowCount: 1, rows: [] };
      }
      if (s.startsWith('UPDATE gmail_notification_sync SET last_sync_at=')) {
        return { rowCount: 1, rows: [] };
      }
      if (s.startsWith('INSERT INTO gmail_notified_messages')) {
        const key = `${params[0]}::${params[1]}`;
        if (seen.has(key)) return { rowCount: 0, rows: [] };
        seen.add(key);
        return { rowCount: 1, rows: [{ provider_message_id: params[1] }] };
      }
      if (s.includes('FROM notification_preferences')) {
        return {
          rowCount: 1,
          rows: [{
            user_id: params[0],
            muted_categories: emailInAppEnabled ? [] : ['email'],
            channels_json: { email: { inApp: emailInAppEnabled, push: false, email: false } },
            quiet_hours_start: '',
            quiet_hours_end: '',
            email_mode: 'off',
          }],
        };
      }
      if (s.startsWith('INSERT INTO notifications')) {
        const dedupeKey = params[10];
        if (dedupeKey && notifications.some((n) => n.dedupeKey === dedupeKey)) {
          return { rowCount: 0, rows: [] };
        }
        const row = {
          id: params[0],
          user_id: params[1],
          category: params[2],
          event_type: params[3],
          title: params[4],
          body: params[5],
          deep_link_tab: params[6],
          deep_link_entity_type: params[7],
          deep_link_entity_id: params[8],
          severity: params[9],
          dedupe_key: dedupeKey,
          dedupeKey,
          meta_json: JSON.parse(params[11] || '{}'),
          read_at: null,
          created_at: new Date().toISOString(),
        };
        notifications.push(row);
        return { rowCount: 1, rows: [row] };
      }
      if (s.includes('COUNT(*)::int AS unread')) {
        return { rowCount: 1, rows: [{ unread: notifications.length }] };
      }
      return { rowCount: 0, rows: [] };
    },
  };
}

function makeFakeComposio(getMessages) {
  return {
    async executeTool() {
      return { data: { messages: getMessages() } };
    },
  };
}

const msg = (id, subject, sender = 'Lead <lead@example.com>', labelIds = ['UNREAD', 'INBOX']) => ({
  messageId: id,
  threadId: `th_${id}`,
  subject,
  sender,
  preview: { body: `Preview for ${subject}` },
  labelIds,
  messageTimestamp: new Date().toISOString(),
});

test('syncGmailNotifications: first sync silent, only-new, no replay, dedupe, batch coalesce, reconnect silent', async () => {
  const prevKey = process.env.COMPOSIO_API_KEY;
  process.env.COMPOSIO_API_KEY = 'comp_test_key';
  try {
    const connections = [{ user_id: 'u1', connected_account_id: 'ca_1' }];
    const pool = makeFakePool({ connections, emailInAppEnabled: true });
    let inbox = [msg('m1', 'Old 1'), msg('m2', 'Old 2'), msg('m3', 'Old 3')];
    const composio = makeFakeComposio(() => inbox);

    // 1. First sync establishes silent baseline — zero notifications
    const r1 = await syncGmailNotifications(pool, composio);
    assert.equal(r1.notified, 0);
    assert.equal(pool.notifications.length, 0);

    // 2. Re-sync with same messages — zero replay
    const r2 = await syncGmailNotifications(pool, composio);
    assert.equal(r2.notified, 0);
    assert.equal(pool.notifications.length, 0);

    // 3. One genuinely new message -> 1 notification
    inbox = [...inbox, msg('m4', 'Quote Request')];
    const r3 = await syncGmailNotifications(pool, composio);
    assert.equal(r3.notified, 1);
    assert.equal(pool.notifications.length, 1);
    assert.match(pool.notifications[0].title, /Email from/);

    // 4. Three genuinely new messages -> coalesced into ONE summary notification
    inbox = [...inbox, msg('m5', 'New A'), msg('m6', 'New B'), msg('m7', 'New C')];
    const r4 = await syncGmailNotifications(pool, composio);
    assert.equal(r4.notified, 1);
    assert.equal(pool.notifications.length, 2);
    assert.equal(pool.notifications[1].title, '3 new emails');
    assert.equal(pool.notifications[1].meta_json.count, 3);

    // 5. Re-running same inbox dedupes completely
    const r5 = await syncGmailNotifications(pool, composio);
    assert.equal(r5.notified, 0);
    assert.equal(pool.notifications.length, 2);

    // 6. Reconnect with new connected_account_id re-baselines silently even with new mail present
    connections[0].connected_account_id = 'ca_2';
    inbox = [...inbox, msg('m8', 'Backfill on reconnect')];
    const r6 = await syncGmailNotifications(pool, composio);
    assert.equal(r6.notified, 0);
    assert.equal(pool.notifications.length, 2);
  } finally {
    if (prevKey === undefined) delete process.env.COMPOSIO_API_KEY;
    else process.env.COMPOSIO_API_KEY = prevKey;
  }
});

test('syncGmailNotifications respects disabled email in-app notification preference', async () => {
  const prevKey = process.env.COMPOSIO_API_KEY;
  process.env.COMPOSIO_API_KEY = 'comp_test_key';
  try {
    const connections = [{ user_id: 'u2', connected_account_id: 'ca_pref' }];
    const pool = makeFakePool({ connections, emailInAppEnabled: false });
    let inbox = [msg('p1', 'Baseline')];
    const composio = makeFakeComposio(() => inbox);

    await syncGmailNotifications(pool, composio);
    inbox = [...inbox, msg('p2', 'Should be muted')];
    await syncGmailNotifications(pool, composio);
    assert.equal(pool.notifications.length, 0);
  } finally {
    if (prevKey === undefined) delete process.env.COMPOSIO_API_KEY;
    else process.env.COMPOSIO_API_KEY = prevKey;
  }
});
