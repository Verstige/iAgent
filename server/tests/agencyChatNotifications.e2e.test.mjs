import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { rowToUser } from '../db.mjs';
import { mountChat } from '../chat.mjs';
import { buildPushPayload, buildDeepLinkPath } from '../push.mjs';

/**
 * Two-account end-to-end suite for Agency Chat + messaging notifications.
 *
 * Production fidelity rules this suite follows deliberately:
 *
 *  1. The auth middleware uses the REAL `rowToUser()` from db.mjs. A hand-rolled
 *     user double hid a live defect: `rowToUser` derives `isLeader` from
 *     `role === 'owner'`, which is true for every solo signup, so a mock that
 *     only set `isLeader: row.is_leader` could never reproduce production.
 *  2. Notification rows are produced by the REAL `createNotification()` inside
 *     chat.mjs — nothing about the chat -> notification contract is faked.
 *  3. Push payloads are produced by the REAL `buildPushPayload()`.
 *
 * Only the SQL transport is a double; every behavioural rule lives in the
 * production modules.
 */

function nowIso() {
  return new Date().toISOString();
}

function createMockPool({ users = [], billing = [] } = {}) {
  const state = {
    users,
    billing,
    workspaces: new Map(),
    channels: new Map(),
    members: new Map(),
    messages: new Map(),
    bans: new Map(),
    notifications: [],
    prefs: new Map(),
    pushSubs: new Map(),
    emailQueue: [],
    sql: [],
  };

  const prefRow = (userId) => {
    if (!state.prefs.has(userId)) {
      state.prefs.set(userId, {
        user_id: userId,
        muted_categories: [],
        push_enabled: true,
        email_mode: 'daily',
        chat_all_messages: true,
        channel_prefs: {},
        quiet_hours_start: '',
        quiet_hours_end: '',
      });
    }
    return state.prefs.get(userId);
  };

  const pool = {
    state,
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();
      state.sql.push({ sql: q, params });

      // ---------------------------------------------------------------- users
      if (q.startsWith('SELECT id, name, email, agency_name, role, upline_id')) {
        const rows = users.filter((u) => u.active !== false);
        return { rows, rowCount: rows.length };
      }
      if (q.startsWith('SELECT email, name FROM users WHERE id = $1')) {
        const u = users.find((x) => x.id === params[0]);
        return { rows: u ? [{ email: u.email, name: u.name }] : [], rowCount: u ? 1 : 0 };
      }

      // -------------------------------------------------------------- billing
      if (q.startsWith('SELECT plan_id, status, tier_override')) {
        const b = state.billing.find((r) => r.user_id === params[0]);
        return b ? { rows: [b], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      // --------------------------------------------------------------- workspaces
      if (q.startsWith('INSERT INTO agency_chat_workspaces')) {
        const [owner, agency] = params;
        if (!state.workspaces.has(owner)) {
          state.workspaces.set(owner, { owner_user_id: owner, agency_name: agency });
        }
        return { rows: [state.workspaces.get(owner)], rowCount: 1 };
      }

      // --------------------------------------------------------------- channels
      if (q.startsWith("SELECT id, slug FROM agency_chat_channels WHERE workspace_owner_id = $1 AND kind <> 'dm'")) {
        const rows = [...state.channels.values()].filter(
          (c) => c.workspace_owner_id === params[0] && c.kind !== 'dm'
        );
        return { rows, rowCount: rows.length };
      }
      if (q.startsWith('INSERT INTO agency_chat_channels')) {
        const hasDmKey = q.includes('dm_key');
        const row = hasDmKey
          ? {
              id: params[0],
              workspace_owner_id: params[1],
              slug: params[2],
              name: params[3],
              description: '',
              kind: 'dm',
              is_private: true,
              is_readonly: false,
              dm_key: params[4],
              created_by: params[5],
              archived_at: null,
              last_message_at: null,
              created_at: nowIso(),
              updated_at: nowIso(),
            }
          : {
              id: params[0],
              workspace_owner_id: params[1],
              slug: params[2],
              name: params[3],
              description: params[4],
              kind: params[5],
              is_private: Boolean(params[6]),
              is_readonly: Boolean(params[7]),
              dm_key: null,
              created_by: params[8],
              archived_at: null,
              last_message_at: null,
              created_at: nowIso(),
              updated_at: nowIso(),
            };
        state.channels.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (q.startsWith('SELECT * FROM agency_chat_channels WHERE workspace_owner_id = $1 AND dm_key = $2')) {
        const found = [...state.channels.values()].find(
          (c) => c.workspace_owner_id === params[0] && c.dm_key === params[1]
        );
        return found ? { rows: [found], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      if (q.startsWith('SELECT * FROM agency_chat_channels WHERE workspace_owner_id = $1 AND archived_at IS NULL')) {
        const rows = [...state.channels.values()].filter(
          (c) => c.workspace_owner_id === params[0] && !c.archived_at
        );
        return { rows, rowCount: rows.length };
      }
      if (q.startsWith('SELECT * FROM agency_chat_channels WHERE id = $1')) {
        const found = state.channels.get(params[0]);
        return found ? { rows: [found], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      if (q.startsWith('UPDATE agency_chat_channels SET last_message_at = NOW()')) {
        const ch = state.channels.get(params[0]);
        if (ch) {
          ch.last_message_at = nowIso();
          ch.updated_at = ch.last_message_at;
        }
        return { rows: [], rowCount: ch ? 1 : 0 };
      }
      if (q.startsWith('UPDATE agency_chat_channels SET name = $1')) {
        const [name, slug, description, isPrivate, isReadonly, archive, id, ws] = params;
        const ch = state.channels.get(id);
        if (!ch || ch.workspace_owner_id !== ws) return { rows: [], rowCount: 0 };
        ch.name = name;
        ch.slug = slug;
        ch.description = description;
        ch.is_private = Boolean(isPrivate);
        ch.is_readonly = Boolean(isReadonly);
        if (archive === true) ch.archived_at = nowIso();
        if (archive === false) ch.archived_at = null;
        return { rows: [ch], rowCount: 1 };
      }

      // ---------------------------------------------------------------- members
      if (q.startsWith('SELECT channel_id, user_id, role, muted, last_read_at, joined_at FROM agency_chat_members') && !q.includes('WHERE')) {
        const rows = [...state.members.values()];
        return { rows, rowCount: rows.length };
      }
      if (q.startsWith('SELECT channel_id, user_id, role, muted, last_read_at, joined_at FROM agency_chat_members WHERE channel_id = $1 AND user_id = $2')) {
        const m = state.members.get(`${params[0]}::${params[1]}`);
        return m ? { rows: [m], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      if (q.startsWith('SELECT user_id FROM agency_chat_members WHERE channel_id = $1 AND muted = TRUE')) {
        const rows = [...state.members.values()].filter(
          (m) => m.channel_id === params[0] && m.muted
        );
        return { rows, rowCount: rows.length };
      }
      if (q.startsWith('SELECT user_id FROM agency_chat_members WHERE channel_id = $1')) {
        const rows = [...state.members.values()].filter((m) => m.channel_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (q.startsWith('INSERT INTO agency_chat_members')) {
        const key = `${params[0]}::${params[1]}`;
        const existing = state.members.get(key);
        let next;
        if (q.includes('DO UPDATE SET muted = EXCLUDED.muted')) {
          next = existing
            ? { ...existing, muted: Boolean(params[3]) }
            : {
                channel_id: params[0],
                user_id: params[1],
                role: params[2],
                muted: Boolean(params[3]),
                last_read_at: nowIso(),
                joined_at: nowIso(),
              };
        } else if (q.includes('DO UPDATE SET last_read_at = NOW()')) {
          next = existing
            ? { ...existing, last_read_at: nowIso() }
            : {
                channel_id: params[0],
                user_id: params[1],
                role: params[2],
                muted: false,
                last_read_at: nowIso(),
                joined_at: nowIso(),
              };
        } else {
          next = existing || {
            channel_id: params[0],
            user_id: params[1],
            role: params[2] || 'member',
            muted: false,
            last_read_at: q.includes('NOW()') ? nowIso() : null,
            joined_at: nowIso(),
          };
        }
        state.members.set(key, next);
        return { rows: [next], rowCount: 1 };
      }
      if (q.startsWith('DELETE FROM agency_chat_members')) {
        state.members.delete(`${params[0]}::${params[1]}`);
        return { rows: [], rowCount: 1 };
      }

      // --------------------------------------------------------------- messages
      if (q.startsWith('SELECT channel_id, sender_id, created_at FROM agency_chat_messages')) {
        const rows = [...state.messages.values()].filter(
          (m) => m.workspace_owner_id === params[0] && !m.deleted_at
        );
        return { rows, rowCount: rows.length };
      }
      if (q.startsWith('SELECT id, sender_id FROM agency_chat_messages')) {
        const m = state.messages.get(params[0]);
        if (m && m.channel_id === params[1] && !m.deleted_at) {
          return { rows: [{ id: m.id, sender_id: m.sender_id }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (q.startsWith('INSERT INTO agency_chat_messages')) {
        const row = {
          id: params[0],
          channel_id: params[1],
          workspace_owner_id: params[2],
          sender_id: params[3],
          sender_name: params[4],
          sender_role: params[5],
          parent_id: params[6],
          body: params[7],
          reactions_json: {},
          is_pinned: false,
          pinned_by: null,
          pinned_at: null,
          edited_at: null,
          deleted_at: null,
          deleted_by: null,
          created_at: nowIso(),
        };
        state.messages.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (q.startsWith('SELECT * FROM agency_chat_messages WHERE channel_id = $1')) {
        const [channelId, ws] = params;
        let rows = [...state.messages.values()].filter(
          (m) => m.channel_id === channelId && m.workspace_owner_id === ws && !m.deleted_at
        );
        rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
        const limit = params[params.length - 1];
        return { rows: rows.slice(0, limit), rowCount: Math.min(rows.length, limit) };
      }

      // ------------------------------------------------------------------- bans
      if (q.startsWith('SELECT workspace_owner_id, user_id, muted_until, reason, created_by, created_at FROM agency_chat_bans WHERE workspace_owner_id = $1 AND user_id = $2')) {
        const b = state.bans.get(`${params[0]}::${params[1]}`);
        return b ? { rows: [b], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      if (q.startsWith('SELECT workspace_owner_id, user_id, muted_until, reason, created_by, created_at FROM agency_chat_bans WHERE workspace_owner_id = $1')) {
        const rows = [...state.bans.values()].filter((b) => b.workspace_owner_id === params[0]);
        return { rows, rowCount: rows.length };
      }

      // ---------------------------------------------------------- notifications
      if (q.startsWith('SELECT muted_categories, push_enabled, email_mode, chat_all_messages')) {
        const row = state.prefs.get(params[0]);
        return row ? { rows: [row], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      if (q.startsWith('SELECT muted_categories FROM notification_preferences')) {
        const row = state.prefs.get(params[0]);
        return row ? { rows: [row], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      if (q.startsWith('SELECT user_id FROM notification_preferences WHERE user_id = ANY')) {
        const ids = params[0] || [];
        const rows = [...state.prefs.values()]
          .filter((p) => ids.includes(p.user_id) && p.chat_all_messages === false)
          .map((p) => ({ user_id: p.user_id }));
        return { rows, rowCount: rows.length };
      }
      if (q.startsWith('INSERT INTO notification_preferences')) {
        const row = prefRow(params[0]);
        row.muted_categories = params[1];
        if (params.length > 2) {
          row.push_enabled = params[2];
          row.email_mode = params[3];
          row.chat_all_messages = params[4];
          row.channel_prefs = params[5];
          row.quiet_hours_start = params[6];
          row.quiet_hours_end = params[7];
        }
        return { rows: [row], rowCount: 1 };
      }
      if (q.startsWith('INSERT INTO notifications')) {
        const [
          id,
          userId,
          category,
          eventType,
          title,
          body,
          deepLinkTab,
          deepLinkEntityType,
          deepLinkEntityId,
          severity,
          dedupeKey,
          metaJson,
        ] = params;
        if (dedupeKey && state.notifications.some((n) => n.user_id === userId && n.dedupe_key === dedupeKey)) {
          return { rows: [], rowCount: 0 };
        }
        const row = {
          id,
          user_id: userId,
          category,
          event_type: eventType,
          title,
          body,
          deep_link_tab: deepLinkTab,
          deep_link_entity_type: deepLinkEntityType,
          deep_link_entity_id: deepLinkEntityId,
          severity,
          dedupe_key: dedupeKey,
          meta_json: JSON.parse(metaJson || '{}'),
          read_at: null,
          created_at: nowIso(),
        };
        state.notifications.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (q.startsWith('SELECT COUNT(*)::int AS cnt FROM notifications')) {
        const [userId, muted] = params;
        const rows = state.notifications.filter(
          (n) =>
            n.user_id === userId &&
            !n.read_at &&
            (!Array.isArray(muted) || muted.length === 0 || !muted.includes(n.category))
        );
        return { rows: [{ cnt: rows.length }], rowCount: 1 };
      }
      if (q.startsWith('SELECT * FROM notifications WHERE id = $1')) {
        const n = state.notifications.find((x) => x.id === params[0] && x.user_id === params[1]);
        return n ? { rows: [n], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      if (q.startsWith('SELECT * FROM notifications WHERE user_id = $1')) {
        const rows = state.notifications
          .filter((n) => n.user_id === params[0])
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        return { rows, rowCount: rows.length };
      }
      if (q.startsWith('UPDATE notifications SET read_at = NOW() WHERE id = $1')) {
        const n = state.notifications.find((x) => x.id === params[0] && x.user_id === params[1]);
        if (n) n.read_at = nowIso();
        return { rows: [n], rowCount: n ? 1 : 0 };
      }
      if (q.startsWith('UPDATE notifications SET read_at = NOW() WHERE user_id = $1')) {
        const rows = state.notifications.filter((n) => n.user_id === params[0] && !n.read_at);
        for (const n of rows) n.read_at = nowIso();
        return { rows, rowCount: rows.length };
      }
      if (q.startsWith('DELETE FROM notifications WHERE id = $1')) {
        const idx = state.notifications.findIndex((x) => x.id === params[0] && x.user_id === params[1]);
        if (idx >= 0) state.notifications.splice(idx, 1);
        return { rows: [], rowCount: idx >= 0 ? 1 : 0 };
      }

      // ------------------------------------------------------------------ push
      if (q.startsWith('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1')) {
        const rows = state.pushSubs.get(params[0]) || [];
        return { rows, rowCount: rows.length };
      }
      if (q.startsWith('SELECT public_key, private_key, subject FROM notification_vapid_keys')) {
        return { rows: [], rowCount: 0 };
      }
      if (q.startsWith('INSERT INTO notification_vapid_keys')) {
        return { rows: [{ public_key: params[0], private_key: params[1], subject: params[2] }], rowCount: 1 };
      }
      if (q.startsWith('UPDATE push_subscriptions SET last_sent_at = NOW()')) {
        return { rows: [], rowCount: 1 };
      }
      if (q.startsWith('UPDATE push_subscriptions SET last_error = $1')) {
        return { rows: [], rowCount: 1 };
      }
      if (q.startsWith('DELETE FROM push_subscriptions WHERE id = $1')) {
        return { rows: [], rowCount: 1 };
      }

      // ----------------------------------------------------------------- email
      if (q.startsWith('INSERT INTO notification_email_queue')) {
        state.emailQueue.push({ user_id: params[0], notification_id: params[1] });
        return { rows: [], rowCount: 1 };
      }

      return { rows: [], rowCount: 0 };
    },
  };
  return pool;
}

function makeTestApp(pool) {
  const app = express();
  app.use(express.json());
  const requireDb = (_req, _res, next) => next();
  // PRODUCTION FIDELITY: use the real rowToUser() so derived flags (notably
  // `isLeader`, which rowToUser derives from role === 'owner') match production.
  const requireAuth = (req, res, next) => {
    const uid = req.headers['x-test-user'];
    const row = pool.state.users.find((u) => u.id === uid && u.active !== false);
    if (!row) return res.status(401).json({ error: 'Unauthorized' });
    req.user = rowToUser(row);
    next();
  };
  mountChat(app, pool, requireDb, requireAuth);
  return app;
}

async function reqJson(server, method, path, userId, body) {
  const port = server.address().port;
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(userId ? { 'x-test-user': userId } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

/** Notifications are created fire-and-forget server side; poll briefly. */
async function waitFor(predicate, tries = 40, delay = 25) {
  for (let i = 0; i < tries; i += 1) {
    const hit = predicate();
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, delay));
  }
  return null;
}

const users = [
  {
    id: 'ownerA',
    name: 'Alice Owner',
    email: 'alice@example.invalid',
    agency_name: 'Alpha Agency',
    role: 'owner',
    comp_level: 80,
    upline_id: null,
    invite_code: 'IAG-AO',
    active: true,
    appearance: 'standard',
    default_mode: 'agent',
    is_admin: false,
    is_leader: false,
    affiliate_only: false,
    onboarding_completed: true,
    onboarding_progress: { checkedIds: [] },
    lifecycle_stage: 'active',
    writing_numbers: {},
    carrier_config: {},
    agency_logo: '',
    avatar_data: '',
    carrier_contacts: [],
    study_progress: {},
  },
  {
    id: 'agentA1',
    name: 'Aaron Agent',
    email: 'aaron@example.invalid',
    agency_name: 'Alpha Agency',
    role: 'agent',
    comp_level: 80,
    upline_id: 'ownerA',
    invite_code: 'IAG-AA',
    active: true,
    appearance: 'standard',
    default_mode: 'agent',
    is_admin: false,
    is_leader: false,
    affiliate_only: false,
    onboarding_completed: true,
    onboarding_progress: { checkedIds: [] },
    lifecycle_stage: 'active',
    writing_numbers: {},
    carrier_config: {},
    agency_logo: '',
    avatar_data: '',
    carrier_contacts: [],
    study_progress: {},
  },
  {
    id: 'solo',
    name: 'Solo Signup',
    email: 'solo@example.invalid',
    agency_name: 'Independent Agency',
    role: 'owner',
    comp_level: 80,
    upline_id: null,
    invite_code: 'IAG-SO',
    active: true,
    appearance: 'standard',
    default_mode: 'agent',
    is_admin: false,
    is_leader: false,
    affiliate_only: false,
    onboarding_completed: false,
    onboarding_progress: { checkedIds: [] },
    lifecycle_stage: 'onboarding',
    writing_numbers: {},
    carrier_config: {},
    agency_logo: '',
    avatar_data: '',
    carrier_contacts: [],
    study_progress: {},
  },
  {
    id: 'outsider',
    name: 'Otto Outsider',
    email: 'otto@example.invalid',
    agency_name: 'Other Agency',
    role: 'owner',
    comp_level: 80,
    upline_id: null,
    invite_code: 'IAG-OS',
    active: true,
    appearance: 'standard',
    default_mode: 'agent',
    is_admin: false,
    is_leader: false,
    affiliate_only: false,
    onboarding_completed: true,
    onboarding_progress: { checkedIds: [] },
    lifecycle_stage: 'active',
    writing_numbers: {},
    carrier_config: {},
    agency_logo: '',
    avatar_data: '',
    carrier_contacts: [],
    study_progress: {},
  },
  {
    id: 'outsiderAgent',
    name: 'Opal Outsider Agent',
    email: 'opal@example.invalid',
    agency_name: 'Other Agency',
    role: 'agent',
    comp_level: 80,
    upline_id: 'outsider',
    invite_code: 'IAG-OA',
    active: true,
    appearance: 'standard',
    default_mode: 'agent',
    is_admin: false,
    is_leader: false,
    affiliate_only: false,
    onboarding_completed: true,
    onboarding_progress: { checkedIds: [] },
    lifecycle_stage: 'active',
    writing_numbers: {},
    carrier_config: {},
    agency_logo: '',
    avatar_data: '',
    carrier_contacts: [],
    study_progress: {},
  },
];

test('solo signups are NOT eligible for agency chat even though rowToUser derives isLeader from role=owner', async () => {
  const pool = createMockPool({ users, billing: [] });
  const app = makeTestApp(pool);
  const server = app.listen(0);
  try {
    const access = await reqJson(server, 'GET', '/api/chat/access', 'solo');
    assert.equal(access.status, 200);
    assert.equal(access.data.eligible, false, 'a solo signup must not get an agency chat workspace');
    assert.equal(access.data.reason, 'solo_account');

    const boot = await reqJson(server, 'GET', '/api/chat/bootstrap', 'solo');
    assert.equal(boot.status, 403, 'agency chat routes must stay closed to solo signups');
  } finally {
    server.close();
  }
});

test('two-account agency chat delivers group, DM, mention, badge, read state, prefs and mute', async () => {
  const pool = createMockPool({ users, billing: [] });
  const app = makeTestApp(pool);
  const server = app.listen(0);

  const notificationsFor = (userId, eventType) =>
    pool.state.notifications.filter(
      (n) => n.user_id === userId && (!eventType || n.event_type === eventType)
    );

  try {
    // ------------------------------------------------------------------ access
    const ownerAccess = await reqJson(server, 'GET', '/api/chat/access', 'ownerA');
    assert.equal(ownerAccess.data.eligible, true);
    assert.equal(ownerAccess.data.workspaceOwnerId, 'ownerA');

    const agentAccess = await reqJson(server, 'GET', '/api/chat/access', 'agentA1');
    assert.equal(agentAccess.data.eligible, true);
    assert.equal(agentAccess.data.workspaceOwnerId, 'ownerA');

    const boot = await reqJson(server, 'GET', '/api/chat/bootstrap', 'ownerA');
    assert.equal(boot.status, 200);
    const general = boot.data.channels.find((c) => c.slug === 'general');
    assert.ok(general, '#general must exist');
    const genId = general.id;

    // ------------------------------------------------- 1. group chat message
    const post = await reqJson(server, 'POST', `/api/chat/channels/${genId}/messages`, 'ownerA', {
      body: 'policies closed today',
    });
    assert.equal(post.status, 201);

    const groupNotif = await waitFor(() => notificationsFor('agentA1', 'chat.message')[0]);
    assert.ok(groupNotif, 'the other member must receive a chat.message notification');
    assert.equal(groupNotif.category, 'chat');
    assert.equal(groupNotif.deep_link_tab, 'chat');
    assert.equal(groupNotif.deep_link_entity_type, 'channel');
    assert.equal(groupNotif.deep_link_entity_id, genId);
    assert.equal(
      notificationsFor('ownerA').length,
      0,
      'the sender must never be notified about their own message'
    );

    // The push payload for that notification carries a dynamic, channel-specific title.
    const groupPush = buildPushPayload({
      id: groupNotif.id,
      category: groupNotif.category,
      eventType: groupNotif.event_type,
      title: groupNotif.title,
      body: groupNotif.body,
      deepLinkTab: groupNotif.deep_link_tab,
      deepLinkEntityType: groupNotif.deep_link_entity_type,
      deepLinkEntityId: groupNotif.deep_link_entity_id,
      meta: groupNotif.meta_json,
    });
    assert.equal(groupPush.title, 'Alice Owner in #general');
    assert.ok(groupPush.url.includes(`ntfId=${genId}`), 'push payload must deep link to the channel');

    // --------------------------------------------------------------- 2. @mention
    await reqJson(server, 'POST', `/api/chat/channels/${genId}/messages`, 'ownerA', {
      body: 'hey @Aaron please review this case',
    });
    const mention = await waitFor(() => notificationsFor('agentA1', 'chat.mention')[0]);
    assert.ok(mention, 'an @mention must raise a chat.mention notification');
    const mentionPush = buildPushPayload({
      category: mention.category,
      eventType: mention.event_type,
      title: mention.title,
      body: mention.body,
      deepLinkTab: mention.deep_link_tab,
      deepLinkEntityType: mention.deep_link_entity_type,
      deepLinkEntityId: mention.deep_link_entity_id,
      meta: mention.meta_json,
    });
    assert.equal(mentionPush.title, 'Alice Owner mentioned you in #general');
    assert.equal(mentionPush.urgency, 'high');

    // ------------------------------------------------------------------- 3. DM
    const dm = await reqJson(server, 'POST', '/api/chat/dm', 'agentA1', { userId: 'ownerA' });
    assert.equal(dm.status, 201);
    const dmId = dm.data.channel.id;
    await reqJson(server, 'POST', `/api/chat/channels/${dmId}/messages`, 'ownerA', {
      body: 'private note for the agent',
    });
    const dmNotif = await waitFor(() => notificationsFor('agentA1', 'chat.dm')[0]);
    assert.ok(dmNotif, 'a DM must raise a chat.dm notification');
    const dmPush = buildPushPayload({
      category: dmNotif.category,
      eventType: dmNotif.event_type,
      title: dmNotif.title,
      body: dmNotif.body,
      deepLinkTab: dmNotif.deep_link_tab,
      deepLinkEntityType: dmNotif.deep_link_entity_type,
      deepLinkEntityId: dmNotif.deep_link_entity_id,
      meta: dmNotif.meta_json,
    });
    assert.equal(dmPush.title, 'Direct message from Alice Owner');
    assert.equal(dmPush.urgency, 'high');
    assert.equal(dmPush.tag, `iagent-dm-${dmId}`);

    // DM privacy: the workspace owner is a participant here, so use a DM the
    // owner is NOT part of by asking the agent to DM nobody else — instead the
    // outsider must never see the DM channel.
    const outsiderRead = await reqJson(server, 'GET', `/api/chat/channels/${dmId}/messages`, 'outsider');
    assert.equal(outsiderRead.status, 404);

    // ---------------------------------------------- 4. badge / unread / read
    const agentBoot = await reqJson(server, 'GET', '/api/chat/bootstrap', 'agentA1');
    assert.ok(agentBoot.data.totalUnread > 0, 'unread messages must show on the agent');
    const unreadBefore = agentBoot.data.channels.find((c) => c.id === genId).unreadCount;
    assert.ok(unreadBefore > 0);

    const read = await reqJson(server, 'POST', `/api/chat/channels/${genId}/read`, 'agentA1');
    assert.equal(read.status, 200);
    const agentBoot2 = await reqJson(server, 'GET', '/api/chat/bootstrap', 'agentA1');
    assert.equal(
      agentBoot2.data.channels.find((c) => c.id === genId).unreadCount,
      0,
      'marking a channel read must clear its unread badge'
    );

    // ---------------------------------------------------------- 5. deep link
    const deepLink = buildDeepLinkPath({
      deepLinkTab: dmNotif.deep_link_tab,
      deepLinkEntityType: dmNotif.deep_link_entity_type,
      deepLinkEntityId: dmNotif.deep_link_entity_id,
    });
    assert.ok(deepLink.startsWith('/?ntfTab=chat'));
    assert.ok(deepLink.includes(`ntfType=channel`));
    assert.ok(deepLink.includes(`ntfId=${dmId}`));

    // -------------------------------------------------------- 6. channel mute
    const mute = await reqJson(server, 'PATCH', `/api/chat/channels/${genId}/mute`, 'agentA1', {
      muted: true,
    });
    assert.equal(mute.status, 200);
    const beforeMuteCount = notificationsFor('agentA1').length;
    await reqJson(server, 'POST', `/api/chat/channels/${genId}/messages`, 'ownerA', {
      body: 'this must not ping the muted channel',
    });
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(
      notificationsFor('agentA1').length,
      beforeMuteCount,
      'a muted channel must not raise notifications'
    );
    const mutedBoot = await reqJson(server, 'GET', '/api/chat/bootstrap', 'agentA1');
    assert.equal(mutedBoot.data.channels.find((c) => c.id === genId).muted, true);
    const expectedTotal = mutedBoot.data.channels
      .filter((c) => !c.muted)
      .reduce((sum, c) => sum + (c.unreadCount || 0), 0);
    assert.equal(
      mutedBoot.data.totalUnread,
      expectedTotal,
      'a muted channel must be excluded from the total unread badge'
    );
    await reqJson(server, 'PATCH', `/api/chat/channels/${genId}/mute`, 'agentA1', { muted: false });

    // ------------------------------------------- 7. chatAllMessages preference
    if (!pool.state.prefs.has('agentA1')) {
      pool.state.prefs.set('agentA1', {
        user_id: 'agentA1',
        muted_categories: [],
        quiet_hours_enabled: false,
        browser_alerts_enabled: false,
        chat_all_messages: true,
        channel_prefs: {},
      });
    }
    const pref = pool.state.prefs.get('agentA1');
    pref.chat_all_messages = false;
    await reqJson(server, 'POST', `/api/chat/channels/${genId}/messages`, 'ownerA', {
      body: 'bulk chatter nobody asked for',
    });
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(
      notificationsFor('agentA1', 'chat.message').filter((n) => n.body.includes('bulk chatter')).length,
      0,
      'chatAllMessages=false must suppress ordinary group notifications'
    );

    await reqJson(server, 'POST', `/api/chat/channels/${genId}/messages`, 'ownerA', {
      body: 'hey @Aaron direct question',
    });
    const mentionWhileOptedOut = await waitFor(() =>
      notificationsFor('agentA1', 'chat.mention').find((n) => n.body.includes('direct question'))
    );
    assert.ok(
      mentionWhileOptedOut,
      'chatAllMessages=false must still deliver @mentions'
    );
    pref.chat_all_messages = true;

    // ------------------------------------------- 8. muted chat category
    pref.muted_categories = ['chat'];
    const beforeCatMute = notificationsFor('agentA1').length;
    await reqJson(server, 'POST', `/api/chat/channels/${genId}/messages`, 'ownerA', {
      body: 'category muted chatter',
    });
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(
      notificationsFor('agentA1').length,
      beforeCatMute,
      'muting the chat category must suppress chat notifications entirely'
    );
    pref.muted_categories = [];

    // ---------------------------------------------- 9. agency-only visibility
    const outsiderBoot = await reqJson(server, 'GET', '/api/chat/bootstrap', 'outsider');
    assert.equal(
      outsiderBoot.status,
      200,
      'the outsider is a legitimate agency owner — in a different agency'
    );
    assert.equal(
      outsiderBoot.data.workspace.ownerUserId,
      'outsider',
      'each agency must resolve to its own workspace'
    );
    assert.ok(
      !outsiderBoot.data.channels.some((c) => c.id === genId),
      'another agency must never see the Alpha workspace channels'
    );
    const outsiderMessages = await reqJson(server, 'GET', `/api/chat/channels/${genId}/messages`, 'outsider');
    assert.equal(outsiderMessages.status, 404);
    const outsiderPost = await reqJson(server, 'POST', `/api/chat/channels/${genId}/messages`, 'outsider', {
      body: 'intrusion',
    });
    assert.equal(outsiderPost.status, 404);
    const outsiderDm = await reqJson(server, 'POST', '/api/chat/dm', 'outsider', { userId: 'agentA1' });
    assert.equal(outsiderDm.status, 403);
    assert.equal(
      notificationsFor('outsider').length,
      0,
      'a different agency must never receive agency chat notifications'
    );
    assert.equal(
      notificationsFor('outsiderAgent').length,
      0,
      'a different agency must never receive agency chat notifications'
    );
  } finally {
    server.close();
  }
});
