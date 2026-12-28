import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import {
  buildDealCardPayload,
  computeDealTier,
  findForbiddenCardKeys,
  isPolicyClosedTransition,
  resolveCarrierMeta,
  sanitizeChatSettings,
  sanitizeClientFirstName,
  sanitizeStateCode,
} from '../dealCards.mjs';
import { mountChat, publishPolicyIssuedDealCard } from '../chat.mjs';

function createDealCardMockPool({ users = [], clients = [] } = {}) {
  const workspaces = new Map();
  const channels = new Map();
  const members = new Map();
  const messages = new Map();
  const bans = new Map();
  const modLog = [];
  const notifications = [];

  const pool = {
    users,
    clients,
    workspaces,
    channels,
    members,
    messages,
    bans,
    modLog,
    notifications,
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();

      if (q.startsWith('SELECT id, name, email, agency_name, role, upline_id')) {
        if (q.includes('WHERE id = $1')) {
          const found = users.filter((u) => u.id === params[0] && u.active !== false);
          return { rows: found, rowCount: found.length };
        }
        const active = users.filter((u) => u.active !== false);
        return { rows: active, rowCount: active.length };
      }

      if (q.startsWith('SELECT plan_id, status, tier_override')) {
        return { rows: [], rowCount: 0 };
      }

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
          rows: [
            {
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
            },
          ],
          rowCount: 1,
        };
      }

      if (q.startsWith('SELECT COUNT(*)::int AS cnt FROM notifications')) {
        return { rows: [{ cnt: 0 }], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO agency_chat_workspaces')) {
        const [owner_user_id, agency_name] = params;
        if (!workspaces.has(owner_user_id)) {
          workspaces.set(owner_user_id, {
            owner_user_id,
            agency_name,
            settings_json: {},
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        }
        return { rows: [workspaces.get(owner_user_id)], rowCount: 1 };
      }

      if (q.startsWith('SELECT settings_json FROM agency_chat_workspaces')) {
        const ws = workspaces.get(params[0]);
        return ws ? { rows: [{ settings_json: ws.settings_json || {} }], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      if (q.startsWith('UPDATE agency_chat_workspaces SET settings_json = $1::jsonb')) {
        const ws = workspaces.get(params[1]);
        if (!ws) return { rows: [], rowCount: 0 };
        ws.settings_json = JSON.parse(params[0]);
        ws.updated_at = new Date().toISOString();
        return { rows: [ws], rowCount: 1 };
      }

      if (q.startsWith("SELECT id, slug FROM agency_chat_channels WHERE workspace_owner_id = $1 AND kind <> 'dm'")) {
        const rows = Array.from(channels.values()).filter(
          (c) => c.workspace_owner_id === params[0] && c.kind !== 'dm'
        );
        return { rows, rowCount: rows.length };
      }

      if (q.startsWith("SELECT * FROM agency_chat_channels WHERE workspace_owner_id = $1 AND archived_at IS NULL AND kind <> 'dm'")) {
        const rows = Array.from(channels.values()).filter(
          (c) => c.workspace_owner_id === params[0] && !c.archived_at && c.kind !== 'dm'
        );
        rows.sort((a, b) => {
          const score = (x) => (x.slug === 'wins' ? 2 : x.slug === 'general' ? 1 : 0);
          return score(b) - score(a);
        });
        return { rows, rowCount: rows.length };
      }

      if (q.startsWith('SELECT id, workspace_owner_id, kind, archived_at FROM agency_chat_channels WHERE id = $1')) {
        const ch = channels.get(params[0]);
        if (ch && ch.workspace_owner_id === params[1] && !ch.archived_at && ch.kind !== 'dm') {
          return { rows: [ch], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (q.startsWith('INSERT INTO agency_chat_channels')) {
        const row = {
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
        channels.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }

      if (q.startsWith('SELECT * FROM agency_chat_channels WHERE id = $1 LIMIT 1')) {
        const ch = channels.get(params[0]);
        return ch ? { rows: [ch], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      if (q.startsWith('UPDATE agency_chat_channels SET last_message_at')) {
        const ch = channels.get(params[0]);
        if (ch) {
          ch.last_message_at = new Date().toISOString();
          ch.updated_at = ch.last_message_at;
        }
        return { rows: ch ? [ch] : [], rowCount: ch ? 1 : 0 };
      }

      if (q.startsWith('SELECT channel_id, user_id, role, muted, last_read_at, joined_at FROM agency_chat_members WHERE channel_id = $1 AND user_id = $2')) {
        const m = members.get(`${params[0]}::${params[1]}`);
        return m ? { rows: [m], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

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

      if (q.startsWith('INSERT INTO agency_chat_members')) {
        const [channel_id, user_id, role] = params;
        const key = `${channel_id}::${user_id}`;
        const existing = members.get(key) || {
          channel_id,
          user_id,
          role: role || 'member',
          muted: false,
          last_read_at: new Date().toISOString(),
          joined_at: new Date().toISOString(),
        };
        if (q.includes('DO UPDATE SET last_read_at')) existing.last_read_at = new Date().toISOString();
        members.set(key, existing);
        return { rows: [existing], rowCount: 1 };
      }

      if (q.startsWith('SELECT workspace_owner_id, user_id, muted_until')) {
        const b = bans.get(`${params[0]}::${params[1]}`);
        return b ? { rows: [b], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      if (q.startsWith('SELECT id FROM agency_chat_messages WHERE workspace_owner_id = $1 AND dedupe_key = $2')) {
        const found = Array.from(messages.values()).find(
          (m) => m.workspace_owner_id === params[0] && m.dedupe_key === params[1] && !m.deleted_at
        );
        return found ? { rows: [{ id: found.id }], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      if (q.startsWith('INSERT INTO agency_chat_messages')) {
        const isDeal = q.includes("'deal_card'");
        if (isDeal) {
          const dedupeKey = params[8] || null;
          if (
            dedupeKey &&
            Array.from(messages.values()).some(
              (m) => m.workspace_owner_id === params[2] && m.dedupe_key === dedupeKey && !m.deleted_at
            )
          ) {
            const err = new Error('duplicate key');
            err.code = '23505';
            throw err;
          }
          const row = {
            id: params[0],
            channel_id: params[1],
            workspace_owner_id: params[2],
            sender_id: params[3],
            sender_name: params[4],
            sender_role: params[5],
            parent_id: null,
            body: params[6],
            message_type: 'deal_card',
            card_json: JSON.parse(params[7]),
            dedupe_key: dedupeKey,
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
        const row = {
          id: params[0],
          channel_id: params[1],
          workspace_owner_id: params[2],
          sender_id: params[3],
          sender_name: params[4],
          sender_role: params[5],
          parent_id: params[6] || null,
          body: params[7],
          message_type: 'text',
          card_json: null,
          dedupe_key: null,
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

      if (q.startsWith('SELECT id, sender_id FROM agency_chat_messages WHERE id = $1 AND channel_id = $2')) {
        const m = messages.get(params[0]);
        if (m && m.channel_id === params[1] && !m.deleted_at) {
          return { rows: [{ id: m.id, sender_id: m.sender_id }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (q.startsWith('SELECT * FROM agency_chat_messages WHERE id = $1 AND workspace_owner_id = $2')) {
        const m = messages.get(params[0]);
        if (m && m.workspace_owner_id === params[1] && !m.deleted_at) {
          return { rows: [m], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (q.startsWith('SELECT * FROM agency_chat_messages WHERE channel_id = $1 AND workspace_owner_id = $2')) {
        const rows = Array.from(messages.values()).filter(
          (m) => m.channel_id === params[0] && m.workspace_owner_id === params[1] && !m.deleted_at
        );
        return { rows, rowCount: rows.length };
      }

      if (q.startsWith('UPDATE agency_chat_messages SET reactions_json = $1::jsonb')) {
        const m = messages.get(params[1]);
        if (!m) return { rows: [], rowCount: 0 };
        m.reactions_json = JSON.parse(params[0]);
        return { rows: [m], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO agency_chat_moderation_log')) {
        modLog.push({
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
        });
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('SELECT id, owner_id, data FROM clients WHERE id = $1')) {
        const c = clients.find((r) => r.id === params[0]);
        return c ? { rows: [c], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      throw new Error(`Unhandled SQL in dealCards test mock: ${q}`);
    },
  };

  return pool;
}

function createTestServer(pool) {
  const app = express();
  app.use(express.json());
  const requireDb = (_req, _res, next) => next();
  const requireAuth = (req, res, next) => {
    const uid = req.headers['x-user-id'];
    const u = pool.users.find((x) => x.id === uid);
    if (!u) return res.status(401).json({ error: 'Unauthorized' });
    req.user = {
      id: u.id,
      name: u.name,
      email: u.email,
      agencyName: u.agency_name,
      role: u.role,
      uplineId: u.upline_id,
      isAdmin: Boolean(u.is_admin),
      isLeader: Boolean(u.is_leader),
      affiliateOnly: Boolean(u.affiliate_only),
    };
    next();
  };
  mountChat(app, pool, requireDb, requireAuth);
  return app;
}

async function withServer(app, fn) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('sanitizeClientFirstName allows safe first names and rejects PII/placeholders', () => {
  assert.equal(sanitizeClientFirstName('Sarah Henderson'), 'Sarah');
  assert.equal(sanitizeClientFirstName('Dr. anne-marie smith'), 'Anne-Marie');
  assert.equal(sanitizeClientFirstName("o'neill, patrick"), "O'Neill");
  assert.equal(sanitizeClientFirstName('sarah@example.com'), null);
  assert.equal(sanitizeClientFirstName('555-123-4567'), null);
  assert.equal(sanitizeClientFirstName('John 123'), null);
  assert.equal(sanitizeClientFirstName('New Lead'), null);
  assert.equal(sanitizeClientFirstName('Client'), null);
  assert.equal(sanitizeClientFirstName(''), null);
  assert.equal(sanitizeStateCode('tx'), 'TX');
  assert.equal(sanitizeStateCode('Texas'), null);
});

test('buildDealCardPayload strictly strips all client PII and respects privacy settings', () => {
  const sensitiveClient = {
    id: 'client_secret_99',
    name: 'Sarah Henderson',
    phone: '555-867-5309',
    email: 'sarah.henderson@private.com',
    address: '123 Maple Street Apt 4B',
    city: 'Dallas',
    state: 'tx',
    zip: '75201',
    age: 67,
    coverageAmount: 25000,
    notes: 'Diabetic insulin dependent, takes metformin',
    selectedConditions: ['diabetes', 'copd'],
    selectedMedications: ['metformin', 'albuterol'],
    contractPacket: {
      fullName: 'Sarah Henderson',
      ssnLast4: '4829',
      dob: '1959-04-12',
      bankName: 'Chase Bank',
      routingHint: '021000021',
      primaryBeneficiary: 'Tom Henderson',
    },
    policy: {
      carrierId: 'americo',
      productName: 'Eagle Select',
      policyNumber: 'AMR-99887766',
      monthlyPremium: 165,
      coverageAmount: 25000,
      status: 'issued',
      issuedPaidDate: '2026-12-27',
    },
  };

  const owner = {
    id: 'agent_1',
    name: 'Maya Chen',
    role: 'agent',
    avatarData: 'https://example.com/maya.png',
  };

  // Default settings: client first name is OFF by default!
  const defaultRes = buildDealCardPayload({
    client: sensitiveClient,
    owner,
    workspaceName: 'Apex Agency',
  });

  assert.deepEqual(findForbiddenCardKeys(defaultRes.card), []);
  assert.equal(defaultRes.card.clientFirstName, null);
  assert.equal(defaultRes.card.annualizedPremium, 1980);
  assert.equal(defaultRes.card.monthlyPremium, 165);
  assert.equal(defaultRes.card.carrier.name, 'Americo');
  assert.equal(defaultRes.card.carrier.accent, '#ea580c');
  assert.equal(defaultRes.card.productName, 'Eagle Select');
  assert.equal(defaultRes.card.state, 'TX');
  assert.equal(defaultRes.card.coverageAmount, 25000);
  assert.equal(defaultRes.card.tier, 'sapphire');
  assert.equal(defaultRes.card.milestoneBadge, 'Power Close');
  assert.equal(defaultRes.card.agent.avatarData, 'https://example.com/maya.png');

  const serializedDefault = JSON.stringify(defaultRes.card) + ' ' + defaultRes.body;
  for (const secret of [
    'Sarah',
    'Henderson',
    '555-867-5309',
    'sarah.henderson@private.com',
    '123 Maple',
    'Dallas',
    '75201',
    '4829',
    '1959-04-12',
    'Chase',
    '021000021',
    'metformin',
    'albuterol',
    'AMR-99887766',
    'client_secret_99',
    'Tom Henderson',
  ]) {
    assert.ok(!serializedDefault.includes(secret), `Found leaked secret "${secret}" in default card/body`);
  }

  // Opt-in first name ONLY: included in card.clientFirstName, STILL omitted from notification body!
  const optedIn = buildDealCardPayload({
    client: sensitiveClient,
    owner,
    workspaceName: 'Apex Agency',
    settings: sanitizeChatSettings({
      includeClientFirstName: true,
      includeState: false,
      includeCoverageAmount: false,
      celebrationStyle: 'gold',
    }),
  });
  assert.equal(optedIn.card.clientFirstName, 'Sarah');
  assert.equal(optedIn.card.state, null);
  assert.equal(optedIn.card.coverageAmount, null);
  assert.equal(optedIn.card.celebrationStyle, 'gold');
  assert.ok(!JSON.stringify(optedIn.card).includes('Henderson'));
  assert.ok(!optedIn.body.includes('Sarah'), 'Push notification fallback body must remain PII-free');

  assert.equal(computeDealTier(5400).tier, 'gold');
  assert.equal(computeDealTier(3200).tier, 'violet');
  assert.equal(resolveCarrierMeta('mutual_of_omaha').accent, '#0d9488');
});

test('isPolicyClosedTransition fires once on close and blocks stale lapsed/declined stages', () => {
  assert.equal(
    isPolicyClosedTransition({
      isNew: true,
      prevData: null,
      nextData: { stage: 'issued', policy: { status: 'issued' } },
    }),
    true
  );
  assert.equal(
    isPolicyClosedTransition({
      isNew: false,
      prevData: { stage: 'pending_uw', policy: { status: 'pending_uw' } },
      nextData: { stage: 'issued', policy: { status: 'issued' } },
    }),
    true
  );
  assert.equal(
    isPolicyClosedTransition({
      isNew: false,
      prevData: { stage: 'issued', policy: { status: 'issued' } },
      nextData: { stage: 'issued', policy: { status: 'issued', monthlyPremium: 120 } },
    }),
    false
  );
  assert.equal(
    isPolicyClosedTransition({
      isNew: false,
      prevData: { stage: 'quoted', policy: { status: 'quoting' } },
      nextData: { stage: 'issued', policy: { status: 'lapsed' } },
    }),
    false
  );
});

test('end-to-end deal card auto-post, privacy settings, dedupe, reactions, replies & strict agency isolation', async () => {
  const pool = createDealCardMockPool({
    users: [
      { id: 'a_owner', name: 'Alice Owner', email: 'alice@a.com', agency_name: 'Agency A', role: 'owner', upline_id: null, active: true, is_leader: true, is_admin: false },
      { id: 'a_agent', name: 'Bob Agent', email: 'bob@a.com', agency_name: 'Agency A', role: 'agent', upline_id: 'a_owner', active: true, is_leader: false, is_admin: false },
      { id: 'b_owner', name: 'Eve Rival', email: 'eve@b.com', agency_name: 'Agency A', role: 'owner', upline_id: null, active: true, is_leader: true, is_admin: false },
      { id: 'solo', name: 'Solo Sam', email: 'sam@solo.com', agency_name: 'Independent', role: 'agent', upline_id: null, active: true, is_leader: false, is_admin: false },
    ],
    clients: [
      {
        id: 'c_bob_1',
        owner_id: 'a_agent',
        data: {
          name: 'Jordan Rivera',
          phone: '555-000-1111',
          email: 'jordan@private.io',
          state: 'FL',
          coverageAmount: 50000,
          policy: {
            carrierId: 'mutual_of_omaha',
            productName: 'Living Promise Level',
            policyNumber: 'MOO-777888',
            monthlyPremium: 250,
            coverageAmount: 50000,
            status: 'issued',
          },
        },
      },
    ],
  });

  const app = createTestServer(pool);
  await withServer(app, async (baseUrl) => {
    const req = async (path, { userId, method = 'GET', body } = {}) => {
      const r = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(userId ? { 'x-user-id': userId } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: r.status, data: await r.json() };
    };

    // Solo user never posts a deal card
    const soloPost = await publishPolicyIssuedDealCard(pool, {
      clientId: 'c_solo',
      ownerId: 'solo',
      client: { name: 'Test Person', policy: { status: 'issued', monthlyPremium: 100 } },
      source: 'crm_auto',
    });
    assert.equal(soloPost.posted, false);
    assert.equal(soloPost.reason, 'solo_account');

    // Bob (regular agent) can read settings but cannot edit
    const bobGetSettings = await req('/api/chat/settings', { userId: 'a_agent' });
    assert.equal(bobGetSettings.status, 200);
    assert.equal(bobGetSettings.data.canEdit, false);
    assert.equal(bobGetSettings.data.settings.includeClientFirstName, false);

    const bobPatchSettings = await req('/api/chat/settings', {
      userId: 'a_agent',
      method: 'PATCH',
      body: { includeClientFirstName: true },
    });
    assert.equal(bobPatchSettings.status, 403);

    // Alice (owner) turns on first name ONLY and picks aurora theme
    const alicePatch = await req('/api/chat/settings', {
      userId: 'a_owner',
      method: 'PATCH',
      body: { includeClientFirstName: true, celebrationStyle: 'aurora' },
    });
    assert.equal(alicePatch.status, 200);
    assert.equal(alicePatch.data.settings.includeClientFirstName, true);
    assert.equal(alicePatch.data.settings.celebrationStyle, 'aurora');
    assert.ok(pool.modLog.some((e) => e.action === 'settings.updated'));

    // Auto-post deal card when Bob closes Jordan Rivera's policy
    const posted = await publishPolicyIssuedDealCard(pool, {
      clientId: 'c_bob_1',
      ownerId: 'a_agent',
      client: pool.clients[0].data,
      source: 'crm_auto',
    });
    assert.equal(posted.posted, true);
    assert.equal(posted.channelName, 'wins');
    assert.equal(posted.message.messageType, 'deal_card');
    assert.equal(posted.message.card.agent.name, 'Bob Agent');
    assert.equal(posted.message.card.annualizedPremium, 3000);
    assert.equal(posted.message.card.tier, 'violet');
    assert.equal(posted.message.card.clientFirstName, 'Jordan');
    assert.ok(!JSON.stringify(posted.message.card).includes('Rivera'));
    assert.ok(!JSON.stringify(posted.message.card).includes('555-000-1111'));
    assert.ok(!JSON.stringify(posted.message.card).includes('MOO-777888'));
    assert.ok(!posted.message.body.includes('Jordan'));

    // Duplicate auto-post for the same clientId is blocked cleanly
    const dup = await publishPolicyIssuedDealCard(pool, {
      clientId: 'c_bob_1',
      ownerId: 'a_agent',
      client: pool.clients[0].data,
      source: 'crm_auto',
    });
    assert.equal(dup.posted, false);
    assert.equal(dup.reason, 'duplicate');

    // Eve Rival (same editable agency_name string, DIFFERENT upline tree!) CANNOT see, react, or reply!
    const eveMsgs = await req(`/api/chat/channels/${posted.channelId}/messages`, { userId: 'b_owner' });
    assert.equal(eveMsgs.status, 404);

    const eveReact = await req(`/api/chat/messages/${posted.message.id}/reactions`, {
      userId: 'b_owner',
      method: 'POST',
      body: { emoji: '🎉' },
    });
    assert.equal(eveReact.status, 404);

    const eveShare = await req('/api/chat/deal-card', {
      userId: 'b_owner',
      method: 'POST',
      body: { clientId: 'c_bob_1' },
    });
    assert.equal(eveShare.status, 403);

    const eveTargetAliceChannel = await req('/api/chat/settings', {
      userId: 'b_owner',
      method: 'PATCH',
      body: { dealCardChannelId: posted.channelId },
    });
    assert.equal(eveTargetAliceChannel.status, 400);

    // Alice CAN react & reply to Bob's deal card inside Agency A
    const reactRes = await req(`/api/chat/messages/${posted.message.id}/reactions`, {
      userId: 'a_owner',
      method: 'POST',
      body: { emoji: '🔥' },
    });
    assert.equal(reactRes.status, 200);
    assert.deepEqual(reactRes.data.reactions['🔥'], ['a_owner']);

    const replyRes = await req(`/api/chat/channels/${posted.channelId}/messages`, {
      userId: 'a_owner',
      method: 'POST',
      body: { body: 'Boom! Huge $3K AP close Bob!', parentId: posted.message.id },
    });
    assert.equal(replyRes.status, 201);
    assert.equal(replyRes.data.message.parentId, posted.message.id);

    // Owner received a notification for Bob's deal card, Eve did NOT
    assert.ok(pool.notifications.some((n) => n.user_id === 'a_owner' && n.event_type === 'chat.deal_card'));
    assert.ok(!pool.notifications.some((n) => n.user_id === 'b_owner'));

    // Bob manually shares the deal card again via CRM button (allowed, new message)
    const manualShare = await req('/api/chat/deal-card', {
      userId: 'a_agent',
      method: 'POST',
      body: { clientId: 'c_bob_1' },
    });
    assert.equal(manualShare.status, 201);
    assert.equal(manualShare.data.ok, true);
    assert.equal(manualShare.data.message.card.source, 'crm_manual');
  });
});
