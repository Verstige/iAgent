import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import {
  makeDmKey,
  mountChat,
  resolveChatContext,
  sanitizeMessageBody,
  slugifyChannelName,
} from '../chat.mjs';

function createMockChatPool({ users = [], billing = [] } = {}) {
  const workspaces = new Map();
  const channels = new Map();
  const members = new Map(); // `${channelId}::${userId}` -> row
  const messages = new Map();
  const bans = new Map(); // `${workspaceOwnerId}::${userId}` -> row
  const modLog = [];
  const notifications = [];

  const pool = {
    users,
    workspaces,
    channels,
    members,
    messages,
    bans,
    modLog,
    notifications,
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();

      // Users lookup
      if (q.startsWith('SELECT id, name, email, agency_name, role, upline_id')) {
        return {
          rows: users.filter((u) => u.active !== false),
          rowCount: users.filter((u) => u.active !== false).length,
        };
      }

      // Billing tier check
      if (q.startsWith('SELECT plan_id, status, tier_override')) {
        const uid = params[0];
        const b = billing.find((r) => r.user_id === uid);
        return b ? { rows: [b], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      // Notifications mock
      if (q.startsWith('SELECT muted_categories FROM notification_preferences')) {
        return { rows: [], rowCount: 0 };
      }
      if (q.startsWith('INSERT INTO notifications')) {
        notifications.push({
          id: params[0],
          user_id: params[1],
          category: params[2],
          event_type: params[3],
          title: params[4],
          body: params[5],
          deep_link_tab: params[6],
        });
        return {
          rows: [{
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
            meta_json: {},
            read_at: null,
            created_at: new Date().toISOString(),
          }],
          rowCount: 1,
        };
      }
      if (q.startsWith('SELECT COUNT(*)::int AS cnt FROM notifications')) {
        return { rows: [{ cnt: notifications.filter((n) => n.user_id === params[0]).length }], rowCount: 1 };
      }

      // Workspaces upsert
      if (q.startsWith('INSERT INTO agency_chat_workspaces')) {
        const [owner_user_id, agency_name] = params;
        if (!workspaces.has(owner_user_id)) {
          workspaces.set(owner_user_id, { owner_user_id, agency_name, created_at: new Date().toISOString() });
        }
        return { rows: [workspaces.get(owner_user_id)], rowCount: 1 };
      }

      // Channels SELECT existing check
      if (q.startsWith("SELECT id, slug FROM agency_chat_channels WHERE workspace_owner_id = $1 AND kind <> 'dm'")) {
        const ws = params[0];
        const rows = Array.from(channels.values()).filter(
          (c) => c.workspace_owner_id === ws && c.kind !== 'dm'
        );
        return { rows, rowCount: rows.length };
      }
      if (q.startsWith("SELECT id FROM agency_chat_channels WHERE workspace_owner_id = $1 AND archived_at IS NULL AND kind <> 'dm' AND is_private = FALSE")) {
        const rows = Array.from(channels.values()).filter((c) => c.workspace_owner_id === params[0] && !c.archived_at && c.kind !== 'dm' && !c.is_private).map((c) => ({ id: c.id }));
        return { rows, rowCount: rows.length };
      }

      // Channels INSERT
      if (q.startsWith('INSERT INTO agency_chat_channels')) {
        const hasDmKey = q.includes('dm_key');
        const row = hasDmKey
          ? {
              id: params[0],
              workspace_owner_id: params[1],
              slug: params[2],
              name: params[3],
              description: params[4],
              kind: 'dm',
              is_private: true,
              is_readonly: false,
              dm_key: params[4] ? params[4] : null,
              created_by: params[5],
              archived_at: null,
              last_message_at: null,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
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
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
        if (hasDmKey) {
          row.description = '';
          row.dm_key = params[4];
        }
        // Check duplicate slug
        if (row.kind !== 'dm') {
          const dup = Array.from(channels.values()).find(
            (c) =>
              c.workspace_owner_id === row.workspace_owner_id &&
              c.kind !== 'dm' &&
              !c.archived_at &&
              c.slug === row.slug
          );
          if (dup) {
            const err = new Error('duplicate slug');
            err.code = '23505';
            throw err;
          }
        }
        channels.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }

      // Channels SELECT by workspace
      if (q.startsWith('SELECT * FROM agency_chat_channels WHERE workspace_owner_id = $1 AND archived_at IS NULL')) {
        const ws = params[0];
        const rows = Array.from(channels.values()).filter(
          (c) => c.workspace_owner_id === ws && !c.archived_at
        );
        return { rows, rowCount: rows.length };
      }

      // Channels SELECT by dm_key
      if (q.startsWith('SELECT * FROM agency_chat_channels WHERE workspace_owner_id = $1 AND dm_key = $2')) {
        const [ws, dmKey] = params;
        const found = Array.from(channels.values()).find(
          (c) => c.workspace_owner_id === ws && c.dm_key === dmKey
        );
        return found ? { rows: [found], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      // Channels SELECT by id
      if (q.startsWith('SELECT * FROM agency_chat_channels WHERE id = $1')) {
        const found = channels.get(params[0]);
        return found ? { rows: [found], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      // Channels UPDATE settings / archive
      if (q.startsWith('UPDATE agency_chat_channels SET name = $1')) {
        const [name, slug, description, is_private, is_readonly, archive, id, ws] = params;
        const ch = channels.get(id);
        if (!ch || ch.workspace_owner_id !== ws) return { rows: [], rowCount: 0 };
        ch.name = name;
        ch.slug = slug;
        ch.description = description;
        ch.is_private = Boolean(is_private);
        ch.is_readonly = Boolean(is_readonly);
        if (archive === true) ch.archived_at = new Date().toISOString();
        if (archive === false) ch.archived_at = null;
        ch.updated_at = new Date().toISOString();
        return { rows: [ch], rowCount: 1 };
      }

      // Channels UPDATE last_message_at
      if (q.startsWith('UPDATE agency_chat_channels SET last_message_at = NOW()')) {
        const ch = channels.get(params[0]);
        if (ch) {
          ch.last_message_at = new Date().toISOString();
          ch.updated_at = ch.last_message_at;
        }
        return { rows: [], rowCount: ch ? 1 : 0 };
      }

      // Members SELECT all
      if (q.startsWith('SELECT channel_id, user_id, role, muted, last_read_at, joined_at FROM agency_chat_members') && !q.includes('WHERE')) {
        const rows = Array.from(members.values());
        return { rows, rowCount: rows.length };
      }

      // Members SELECT single
      if (q.startsWith('SELECT channel_id, user_id, role, muted, last_read_at, joined_at FROM agency_chat_members WHERE channel_id = $1 AND user_id = $2')) {
        const m = members.get(`${params[0]}::${params[1]}`);
        return m ? { rows: [m], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      // Members SELECT audience
      if (q.startsWith('SELECT user_id FROM agency_chat_members WHERE channel_id = $1 AND muted = TRUE')) {
        const rows = Array.from(members.values()).filter(
          (m) => m.channel_id === params[0] && m.muted
        );
        return { rows, rowCount: rows.length };
      }
      if (q.startsWith('SELECT user_id FROM agency_chat_members WHERE channel_id = $1')) {
        const rows = Array.from(members.values()).filter((m) => m.channel_id === params[0]);
        return { rows, rowCount: rows.length };
      }

      // Members UPSERT
      if (q.startsWith('INSERT INTO agency_chat_members')) {
        const key = `${params[0]}::${params[1]}`;
        const existing = members.get(key);
        if (q.includes('DO UPDATE SET muted = EXCLUDED.muted')) {
          const next = existing
            ? { ...existing, muted: Boolean(params[3]) }
            : {
                channel_id: params[0],
                user_id: params[1],
                role: params[2],
                muted: Boolean(params[3]),
                last_read_at: new Date().toISOString(),
                joined_at: new Date().toISOString(),
              };
          members.set(key, next);
        } else if (q.includes('DO UPDATE SET last_read_at = NOW()')) {
          const next = existing
            ? { ...existing, last_read_at: new Date().toISOString() }
            : {
                channel_id: params[0],
                user_id: params[1],
                role: params[2],
                muted: false,
                last_read_at: new Date().toISOString(),
                joined_at: new Date().toISOString(),
              };
          members.set(key, next);
        } else if (q.includes('DO UPDATE SET role = EXCLUDED.role')) {
          const next = existing
            ? { ...existing, role: params[2] }
            : {
                channel_id: params[0],
                user_id: params[1],
                role: params[2],
                muted: false,
                last_read_at: new Date().toISOString(),
                joined_at: new Date().toISOString(),
              };
          members.set(key, next);
        } else if (!existing) {
          members.set(key, {
            channel_id: params[0],
            user_id: params[1],
            role: params[2] || 'member',
            muted: false,
            last_read_at: q.includes('NOW()') ? new Date().toISOString() : null,
            joined_at: new Date().toISOString(),
          });
        }
        return { rows: [members.get(key)], rowCount: 1 };
      }

      // Members DELETE
      if (q.startsWith('DELETE FROM agency_chat_members')) {
        members.delete(`${params[0]}::${params[1]}`);
        return { rows: [], rowCount: 1 };
      }

      // Bans SELECT
      if (q.startsWith('SELECT workspace_owner_id, user_id, muted_until, reason, created_by, created_at FROM agency_chat_bans WHERE workspace_owner_id = $1 AND user_id = $2')) {
        const b = bans.get(`${params[0]}::${params[1]}`);
        return b ? { rows: [b], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      if (q.startsWith('SELECT workspace_owner_id, user_id, muted_until, reason, created_by, created_at FROM agency_chat_bans WHERE workspace_owner_id = $1')) {
        const rows = Array.from(bans.values()).filter((b) => b.workspace_owner_id === params[0]);
        return { rows, rowCount: rows.length };
      }

      // Bans UPSERT / DELETE
      if (q.startsWith('INSERT INTO agency_chat_bans')) {
        const [workspace_owner_id, user_id, muted_until, reason, created_by] = params;
        const row = {
          workspace_owner_id,
          user_id,
          muted_until,
          reason,
          created_by,
          created_at: new Date().toISOString(),
        };
        bans.set(`${workspace_owner_id}::${user_id}`, row);
        return { rows: [row], rowCount: 1 };
      }
      if (q.startsWith('DELETE FROM agency_chat_bans')) {
        bans.delete(`${params[0]}::${params[1]}`);
        return { rows: [], rowCount: 1 };
      }

      // Messages SELECT unread scan
      if (q.startsWith('SELECT channel_id, sender_id, created_at FROM agency_chat_messages')) {
        const ws = params[0];
        const rows = Array.from(messages.values()).filter(
          (m) => m.workspace_owner_id === ws && !m.deleted_at
        );
        return { rows, rowCount: rows.length };
      }

      // Messages SELECT parent check
      if (q.startsWith('SELECT id, sender_id FROM agency_chat_messages')) {
        const m = messages.get(params[0]);
        if (m && m.channel_id === params[1] && !m.deleted_at) {
          return { rows: [{ id: m.id, sender_id: m.sender_id }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      // Messages SELECT single
      if (q.startsWith('SELECT * FROM agency_chat_messages WHERE id = $1 AND workspace_owner_id = $2')) {
        const m = messages.get(params[0]);
        if (m && m.workspace_owner_id === params[1] && !m.deleted_at) {
          return { rows: [m], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      // Messages SELECT list
      if (q.startsWith('SELECT * FROM agency_chat_messages WHERE channel_id = $1')) {
        const [channelId, ws] = params;
        let rows = Array.from(messages.values()).filter(
          (m) => m.channel_id === channelId && m.workspace_owner_id === ws && !m.deleted_at
        );
        if (q.includes('is_pinned = TRUE')) rows = rows.filter((m) => m.is_pinned);
        rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
        const limit = params[params.length - 1];
        return { rows: rows.slice(0, limit), rowCount: Math.min(rows.length, limit) };
      }

      // Messages SELECT search
      if (q.startsWith('SELECT * FROM agency_chat_messages WHERE workspace_owner_id = $1 AND deleted_at IS NULL')) {
        const rows = Array.from(messages.values())
          .filter((m) => m.workspace_owner_id === params[0] && !m.deleted_at)
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        return { rows, rowCount: rows.length };
      }

      // Messages INSERT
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
          created_at: new Date().toISOString(),
        };
        messages.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }

      // Messages UPDATE edit
      if (q.startsWith('UPDATE agency_chat_messages SET body = $1')) {
        const m = messages.get(params[1]);
        if (!m) return { rows: [], rowCount: 0 };
        m.body = params[0];
        m.edited_at = new Date().toISOString();
        return { rows: [m], rowCount: 1 };
      }

      // Messages UPDATE delete
      if (q.startsWith('UPDATE agency_chat_messages SET deleted_at = NOW()')) {
        const m = messages.get(params[1]);
        if (m) {
          m.deleted_at = new Date().toISOString();
          m.deleted_by = params[0];
          m.is_pinned = false;
        }
        return { rows: [], rowCount: m ? 1 : 0 };
      }

      // Messages UPDATE pin
      if (q.startsWith('UPDATE agency_chat_messages SET is_pinned = $1')) {
        const m = messages.get(params[2]);
        if (!m) return { rows: [], rowCount: 0 };
        m.is_pinned = Boolean(params[0]);
        m.pinned_by = params[0] ? params[1] : null;
        m.pinned_at = params[0] ? new Date().toISOString() : null;
        return { rows: [m], rowCount: 1 };
      }

      // Messages UPDATE reactions
      if (q.startsWith('UPDATE agency_chat_messages SET reactions_json = $1')) {
        const m = messages.get(params[1]);
        if (!m) return { rows: [], rowCount: 0 };
        m.reactions_json = JSON.parse(params[0]);
        return { rows: [m], rowCount: 1 };
      }

      // Mod log
      if (q.startsWith('INSERT INTO agency_chat_moderation_log')) {
        const entry = {
          id: params[0],
          workspace_owner_id: params[1],
          channel_id: params[2],
          actor_id: params[3],
          actor_name: params[4],
          target_user_id: params[5],
          target_message_id: params[6],
          action: params[7],
          reason: params[8],
          meta_json: JSON.parse(params[9] || '{}'),
          created_at: new Date().toISOString(),
        };
        modLog.unshift(entry);
        return { rows: [entry], rowCount: 1 };
      }
      if (q.startsWith('SELECT * FROM agency_chat_moderation_log')) {
        const rows = modLog.filter((e) => e.workspace_owner_id === params[0]);
        return { rows, rowCount: rows.length };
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
  const requireAuth = (req, res, next) => {
    const uid = req.headers['x-test-user'];
    const row = pool.users.find((u) => u.id === uid && u.active !== false);
    if (!row) return res.status(401).json({ error: 'Unauthorized' });
    req.user = {
      id: row.id,
      email: row.email,
      name: row.name,
      agencyName: row.agency_name,
      role: row.role,
      uplineId: row.upline_id || undefined,
      isAdmin: Boolean(row.is_admin),
      isLeader: Boolean(row.is_leader),
      affiliateOnly: Boolean(row.affiliate_only),
    };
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

test('helper utilities sanitize bodies, slugify names, and build symmetric DM keys', () => {
  assert.equal(slugifyChannelName('Mortgage Protection Q&A!'), 'mortgage-protection-qa');
  assert.equal(sanitizeMessageBody('  hello\x00world\r\nline2  '), 'helloworld\nline2');
  assert.equal(makeDmKey('u2', 'u1'), makeDmKey('u1', 'u2'));
});

test('chat eligibility gates solo signups & affiliate-only accounts while allowing agency trees and agency-tier owners', async () => {
  const pool = createMockChatPool({
    users: [
      { id: 'ownerA', name: 'Alice Owner', email: 'alice@a.com', agency_name: 'Alpha Agency', role: 'owner', upline_id: null, active: true, is_leader: true },
      { id: 'agentA1', name: 'Aaron Agent', email: 'aaron@a.com', agency_name: 'Alpha Agency', role: 'agent', upline_id: 'ownerA', active: true },
      { id: 'solo', name: 'Solo User', email: 'solo@x.com', agency_name: 'Alpha Agency', role: 'owner', upline_id: null, active: true, is_leader: false, is_admin: false },
      { id: 'aff', name: 'Affiliate Only', email: 'aff@x.com', agency_name: 'Alpha Agency', role: 'agent', upline_id: 'ownerA', active: true, affiliate_only: true },
      { id: 'agencyPlan', name: 'Paid Agency', email: 'paid@z.com', agency_name: 'Zeta Agency', role: 'owner', upline_id: null, active: true, is_leader: false },
    ],
    billing: [{ user_id: 'agencyPlan', plan_id: 'agency', status: 'active', tier_override: null }],
  });

  const ownerCtx = await resolveChatContext(pool, { id: 'ownerA', email: 'alice@a.com', isLeader: true });
  assert.equal(ownerCtx.eligible, true);
  assert.equal(ownerCtx.workspaceOwnerId, 'ownerA');
  assert.equal(ownerCtx.isWorkspaceOwner, true);

  const agentCtx = await resolveChatContext(pool, { id: 'agentA1', email: 'aaron@a.com' });
  assert.equal(agentCtx.eligible, true);
  assert.equal(agentCtx.workspaceOwnerId, 'ownerA');
  assert.equal(agentCtx.isWorkspaceOwner, false);

  // Free workspace owner gets their own isolated agency chat workspace (cannot join Alpha Agency even with spoofed agency_name!)
  const soloCtx = await resolveChatContext(pool, { id: 'solo', email: 'solo@x.com' });
  assert.equal(soloCtx.eligible, true);
  assert.equal(soloCtx.workspaceOwnerId, 'solo');
  assert.deepEqual(Array.from(soloCtx.memberIds), ['solo']);

  const affCtx = await resolveChatContext(pool, { id: 'aff', email: 'aff@x.com', affiliateOnly: true });
  assert.equal(affCtx.eligible, false);
  assert.equal(affCtx.reason, 'affiliate_only');

  const paidCtx = await resolveChatContext(pool, { id: 'agencyPlan', email: 'paid@z.com' });
  assert.equal(paidCtx.eligible, true);
  assert.equal(paidCtx.workspaceOwnerId, 'agencyPlan');
});

test('resolveChatContext handles upline cycles safely', async () => {
  const pool = createMockChatPool({
    users: [
      { id: 'u1', name: 'One', email: '1@x.com', agency_name: 'Loop', role: 'leader', upline_id: 'u2', active: true, is_leader: true },
      { id: 'u2', name: 'Two', email: '2@x.com', agency_name: 'Loop', role: 'agent', upline_id: 'u1', active: true },
    ],
  });
  const ctx = await resolveChatContext(pool, { id: 'u1', email: '1@x.com', isLeader: true });
  assert.equal(ctx.eligible, true);
  assert.ok(ctx.memberIds.has('u1') && ctx.memberIds.has('u2'));
});

test('upline can select a downline agency workspace while unrelated users cannot', async () => {
  const pool = createMockChatPool({ users: [
    { id: 'root', name: 'Root', email: 'root@x.com', agency_name: 'Root Agency', role: 'owner', active: true, is_leader: true },
    { id: 'branch', name: 'Branch', email: 'branch@x.com', agency_name: 'Branch Agency', role: 'leader', upline_id: 'root', active: true, is_leader: true },
    { id: 'agent', name: 'Agent', email: 'agent@x.com', agency_name: 'Branch Agency', role: 'agent', upline_id: 'branch', active: true },
    { id: 'outsider', name: 'Outsider', email: 'out@x.com', role: 'owner', active: true },
  ] });
  const ctx = await resolveChatContext(pool, { id: 'root', isLeader: true }, 'branch');
  assert.equal(ctx.workspaceOwnerId, 'branch');
  assert.equal(ctx.joinedAsUpline, true);
  assert.ok(ctx.memberIds.has('root') && ctx.memberIds.has('agent'));
  const denied = await resolveChatContext(pool, { id: 'outsider' }, 'branch');
  assert.equal(denied.eligible, false);
  assert.equal(denied.reason, 'workspace_forbidden');
});

test('downline workspace join route persists upline membership in its public channels', async () => {
  const pool = createMockChatPool({ users: [
    { id: 'root', name: 'Root', email: 'root@x.com', agency_name: 'Root Agency', role: 'owner', active: true, is_leader: true },
    { id: 'branch', name: 'Branch', email: 'branch@x.com', agency_name: 'Branch Agency', role: 'leader', upline_id: 'root', active: true, is_leader: true },
    { id: 'agent', name: 'Agent', email: 'agent@x.com', role: 'agent', upline_id: 'branch', active: true },
  ] });
  const server = makeTestApp(pool).listen(0);
  try {
    const port = server.address().port;
    const res = await fetch(`http://127.0.0.1:${port}/api/chat/workspaces/branch/join`, {
      method: 'POST', headers: { 'x-test-user': 'root', 'x-chat-workspace-owner': 'branch' },
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.joined, true);
    assert.ok(body.channelCount > 0);
    const joined = Array.from(pool.members.values()).filter((m) => m.user_id === 'root');
    assert.equal(joined.length, body.channelCount);
    assert.ok(joined.every((m) => m.role === 'moderator'));
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test('end-to-end agency isolation, channels, private groups, DMs, moderation, reactions, pins, search, and notifications', async () => {
  const pool = createMockChatPool({
    users: [
      { id: 'ownerA', name: 'Alice Owner', email: 'alice@a.com', agency_name: 'Alpha', role: 'owner', upline_id: null, active: true, is_leader: true },
      { id: 'agentA1', name: 'Aaron Agent', email: 'aaron@a.com', agency_name: 'Alpha', role: 'agent', upline_id: 'ownerA', active: true },
      { id: 'agentA2', name: 'Beth Agent', email: 'beth@a.com', agency_name: 'Alpha', role: 'agent', upline_id: 'ownerA', active: true },
      // Agency B deliberately spoofs agency_name = 'Alpha' to prove isolation ignores agency_name!
      { id: 'ownerB', name: 'Bob Owner', email: 'bob@b.com', agency_name: 'Alpha', role: 'owner', upline_id: null, active: true, is_leader: true },
      { id: 'agentB1', name: 'Carl Agent', email: 'carl@b.com', agency_name: 'Alpha', role: 'agent', upline_id: 'ownerB', active: true },
      { id: 'solo', name: 'Solo Guy', email: 'solo@x.com', agency_name: 'Alpha', role: 'owner', upline_id: null, active: true },
    ],
  });

  const app = makeTestApp(pool);
  const server = app.listen(0);

  try {
    // 1. Free workspace owner gets eligible=true with their own isolated workspace
    const soloAccess = await reqJson(server, 'GET', '/api/chat/access', 'solo');
    assert.equal(soloAccess.status, 200);
    assert.equal(soloAccess.data.eligible, true);
    const soloBoot = await reqJson(server, 'GET', '/api/chat/bootstrap', 'solo');
    assert.equal(soloBoot.status, 200);
    assert.deepEqual(soloBoot.data.members.map((m) => m.id), ['solo']);

    // 2. Owner A bootstraps default channels (#announcements, #general, #wins)
    const bootA = await reqJson(server, 'GET', '/api/chat/bootstrap', 'ownerA');
    assert.equal(bootA.status, 200);
    assert.equal(bootA.data.channels.length, 3);
    const ann = bootA.data.channels.find((c) => c.slug === 'announcements');
    const gen = bootA.data.channels.find((c) => c.slug === 'general');
    assert.equal(ann.isReadonly, true);
    assert.equal(gen.isReadonly, false);
    assert.equal(bootA.data.members.length, 3); // strictly Alice, Aaron, Beth — NOT Bob/Carl/Solo!

    // 3. Read-only enforcement on #announcements
    const agentAnnPost = await reqJson(server, 'POST', `/api/chat/channels/${ann.id}/messages`, 'agentA1', { body: 'hi' });
    assert.equal(agentAnnPost.status, 403);
    const ownerAnnPost = await reqJson(server, 'POST', `/api/chat/channels/${ann.id}/messages`, 'ownerA', { body: 'Huddle at 9am!' });
    assert.equal(ownerAnnPost.status, 201);
    assert.ok(pool.notifications.some((n) => n.user_id === 'agentA1' && n.event_type === 'chat.announcement'));

    // 4. Cross-agency isolation (Owner B spoofing agency_name='Alpha' CANNOT see or post to Agency A)
    const crossList = await reqJson(server, 'GET', `/api/chat/channels/${gen.id}/messages`, 'ownerB');
    assert.equal(crossList.status, 404);
    const crossPost = await reqJson(server, 'POST', `/api/chat/channels/${gen.id}/messages`, 'ownerB', { body: 'hack' });
    assert.equal(crossPost.status, 404);
    const crossDm = await reqJson(server, 'POST', '/api/chat/dm', 'ownerA', { userId: 'agentB1' });
    assert.equal(crossDm.status, 403);

    // 5. Private group channel creation & membership enforcement
    const agentCreateCh = await reqJson(server, 'POST', '/api/chat/channels', 'agentA1', { name: 'nope' });
    assert.equal(agentCreateCh.status, 403);

    const badMemberCh = await reqJson(server, 'POST', '/api/chat/channels', 'ownerA', {
      name: 'bad-group',
      isPrivate: true,
      memberIds: ['agentB1'],
    });
    assert.equal(badMemberCh.status, 403);

    const privRes = await reqJson(server, 'POST', '/api/chat/channels', 'ownerA', {
      name: 'Leaders Room',
      kind: 'group',
      isPrivate: true,
      memberIds: ['agentA1'],
    });
    assert.equal(privRes.status, 201);
    const privId = privRes.data.channel.id;
    // agentA2 is NOT invited to private room
    const denyA2 = await reqJson(server, 'GET', `/api/chat/channels/${privId}/messages`, 'agentA2');
    assert.equal(denyA2.status, 403);
    const deniedAdd = await reqJson(server, 'POST', `/api/chat/channels/${privId}/members`, 'agentA1', { userIds: ['agentA2'] });
    assert.equal(deniedAdd.status, 403);
    const allowA1 = await reqJson(server, 'GET', `/api/chat/channels/${privId}/messages`, 'agentA1');
    assert.equal(allowA1.status, 200);

    // 6. Message posting, @mention notification, editing, reactions, pinning
    const m1 = await reqJson(server, 'POST', `/api/chat/channels/${gen.id}/messages`, 'agentA1', {
      body: 'Hey @Beth check out this case!',
    });
    assert.equal(m1.status, 201);
    assert.ok(pool.notifications.some((n) => n.user_id === 'agentA2' && n.event_type === 'chat.mention'));

    const editDenied = await reqJson(server, 'PATCH', `/api/chat/messages/${m1.data.message.id}`, 'agentA2', { body: 'x' });
    assert.equal(editDenied.status, 403);

    const reactRes = await reqJson(server, 'POST', `/api/chat/messages/${m1.data.message.id}/reactions`, 'agentA2', { emoji: '🔥' });
    assert.equal(reactRes.status, 200);
    assert.deepEqual(reactRes.data.reactions['🔥'], ['agentA2']);

    const pinDenied = await reqJson(server, 'POST', `/api/chat/messages/${m1.data.message.id}/pin`, 'agentA1', { pinned: true });
    assert.equal(pinDenied.status, 403);
    const pinOk = await reqJson(server, 'POST', `/api/chat/messages/${m1.data.message.id}/pin`, 'ownerA', { pinned: true });
    assert.equal(pinOk.status, 200);
    assert.equal(pinOk.data.message.isPinned, true);

    // 7. Search strictly respects private channel access
    await reqJson(server, 'POST', `/api/chat/channels/${privId}/messages`, 'ownerA', { body: 'secretword99' });
    const searchA2 = await reqJson(server, 'GET', '/api/chat/search?q=secretword99', 'agentA2');
    assert.equal(searchA2.data.results.length, 0);
    const searchA1 = await reqJson(server, 'GET', '/api/chat/search?q=secretword99', 'agentA1');
    assert.equal(searchA1.data.results.length, 1);
    const ownerAdd = await reqJson(server, 'POST', `/api/chat/channels/${privId}/members`, 'ownerA', { userIds: ['agentA2'] });
    assert.equal(ownerAdd.status, 200);
    assert.equal(pool.members.get(`${privId}::agentA2`)?.user_id, 'agentA2');


    // 8. 1:1 DM privacy & notifications
    const dmRes = await reqJson(server, 'POST', '/api/chat/dm', 'agentA1', { userId: 'agentA2' });
    assert.equal(dmRes.status, 201);
    const dmId = dmRes.data.channel.id;
    await reqJson(server, 'POST', `/api/chat/channels/${dmId}/messages`, 'agentA1', { body: 'private dm text' });
    assert.ok(pool.notifications.some((n) => n.user_id === 'agentA2' && n.event_type === 'chat.dm'));
    const ownerReadDm = await reqJson(server, 'GET', `/api/chat/channels/${dmId}/messages`, 'ownerA');
    assert.equal(ownerReadDm.status, 403); // Even owner cannot snoop 1:1 DMs!

    // 9. Moderation: mute / timeout / cannot mute owner / report / delete / audit log
    const muteOwner = await reqJson(server, 'POST', '/api/chat/moderation/mute', 'ownerA', { userId: 'ownerA', durationMinutes: 15 });
    assert.equal(muteOwner.status, 403);

    const muteOk = await reqJson(server, 'POST', '/api/chat/moderation/mute', 'ownerA', { userId: 'agentA1', durationMinutes: 60, reason: 'cool off' });
    assert.equal(muteOk.status, 200);
    const mutedPost = await reqJson(server, 'POST', `/api/chat/channels/${gen.id}/messages`, 'agentA1', { body: 'blocked' });
    assert.equal(mutedPost.status, 403);

    const unmuteOk = await reqJson(server, 'DELETE', '/api/chat/moderation/mute/agentA1', 'ownerA');
    assert.equal(unmuteOk.status, 200);
    const afterUnmute = await reqJson(server, 'POST', `/api/chat/channels/${gen.id}/messages`, 'agentA1', { body: 'back now' });
    assert.equal(afterUnmute.status, 201);

    const reportOk = await reqJson(server, 'POST', `/api/chat/messages/${afterUnmute.data.message.id}/report`, 'agentA2', { reason: 'spam' });
    assert.equal(reportOk.status, 200);

    const modDel = await reqJson(server, 'DELETE', `/api/chat/messages/${afterUnmute.data.message.id}`, 'ownerA', { reason: 'cleanup' });
    assert.equal(modDel.status, 200);

    const logRes = await reqJson(server, 'GET', '/api/chat/moderation/log', 'ownerA');
    assert.equal(logRes.status, 200);
    assert.ok(logRes.data.entries.some((e) => e.action === 'member.muted'));
    assert.ok(logRes.data.entries.some((e) => e.action === 'message.reported'));
    assert.ok(logRes.data.entries.some((e) => e.action === 'message.deleted'));
  } finally {
    server.close();
  }
});
