import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import {
  AFFILIATE_POPUP_INITIAL_COOLDOWN_DAYS,
  AFFILIATE_POPUP_REPEAT_COOLDOWN_DAYS,
  backfillNotificationsForUser,
  createNotification,
  evaluateAffiliatePopupEligibility,
  mountNotifications,
  notifyAuthorizedAgencyAudience,
  sanitizeMutedCategories,
} from '../notifications.mjs';

/**
 * Minimal in-memory mock Postgres pool that models notifications,
 * notification_preferences, notification_popup_state, and basic entity tables
 * strictly honoring user_id / owner_id scoping.
 */
function createMockPool({ users = [], tasks = [], clients = [], bookings = [], messages = [], calls = [], campaigns = [], referrals = [], commissions = [], payouts = [], billing = [], applications = [], affiliateProfiles = [] } = {}) {
  const notifications = [];
  const prefs = new Map(); // user_id -> muted_categories[]
  const popupState = new Map(); // user_id -> { affiliate_popup_dismissed_at, affiliate_popup_dismiss_count }

  const pool = {
    notifications,
    prefs,
    popupState,
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();

      // notification_preferences SELECT
      if (q.startsWith('SELECT muted_categories') && q.includes('FROM notification_preferences')) {
        const uid = params[0];
        if (!prefs.has(uid)) return { rows: [], rowCount: 0 };
        return { rows: [{ muted_categories: prefs.get(uid) }], rowCount: 1 };
      }

      // notification_preferences UPSERT
      if (q.startsWith('INSERT INTO notification_preferences')) {
        const uid = params[0];
        const muted = JSON.parse(params[1]);
        prefs.set(uid, muted);
        return { rows: [], rowCount: 1 };
      }

      // notifications COUNT unread
      if (q.startsWith('SELECT COUNT(*)::int AS cnt FROM notifications')) {
        const uid = params[0];
        const muted = params[1] || null;
        const cnt = notifications.filter((n) => {
          if (n.user_id !== uid || n.read_at !== null) return false;
          if (muted && muted.includes(n.category)) return false;
          return true;
        }).length;
        return { rows: [{ cnt }], rowCount: 1 };
      }

      // notifications INSERT
      if (q.startsWith('INSERT INTO notifications')) {
        const [
          id, user_id, category, event_type, title, body,
          deep_link_tab, deep_link_entity_type, deep_link_entity_id,
          severity, dedupe_key, meta_json, created_at,
        ] = params;
        if (dedupe_key) {
          const dup = notifications.find((n) => n.user_id === user_id && n.dedupe_key === dedupe_key);
          if (dup) return { rows: [], rowCount: 0 };
        }
        const row = {
          id,
          user_id,
          category,
          event_type,
          title,
          body,
          deep_link_tab,
          deep_link_entity_type,
          deep_link_entity_id,
          severity,
          dedupe_key,
          meta_json: typeof meta_json === 'string' ? JSON.parse(meta_json) : meta_json,
          read_at: null,
          created_at: created_at ? new Date(created_at).toISOString() : new Date().toISOString(),
        };
        notifications.push(row);
        return { rows: [row], rowCount: 1 };
      }

      // notifications LIST
      if (q.startsWith('SELECT * FROM notifications')) {
        const uid = params[0];
        let rows = notifications.filter((n) => n.user_id === uid);
        let idx = 1;
        if (q.includes('category = $')) {
          const cat = params[idx++];
          rows = rows.filter((n) => n.category === cat);
        } else if (q.includes('NOT (category = ANY($')) {
          const muted = params[idx++];
          rows = rows.filter((n) => !muted.includes(n.category));
        }
        if (q.includes('read_at IS NULL')) {
          rows = rows.filter((n) => n.read_at === null);
        }
        const limit = params[idx++];
        const offset = params[idx++] || 0;
        rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        const sliced = rows.slice(offset, offset + limit);
        return { rows: sliced, rowCount: sliced.length };
      }

      // notifications PATCH read / unread (per-user owner check!)
      if (q.startsWith('UPDATE notifications SET read_at = CASE WHEN $1')) {
        const [read, id, uid] = params;
        const row = notifications.find((n) => n.id === id && n.user_id === uid);
        if (!row) return { rows: [], rowCount: 0 };
        row.read_at = read ? (row.read_at || new Date().toISOString()) : null;
        return { rows: [row], rowCount: 1 };
      }

      // notifications mark-all-read
      if (q.startsWith('UPDATE notifications SET read_at = NOW()')) {
        const uid = params[0];
        const cat = params[1] || null;
        let updated = 0;
        for (const n of notifications) {
          if (n.user_id === uid && n.read_at === null && (!cat || n.category === cat)) {
            n.read_at = new Date().toISOString();
            updated += 1;
          }
        }
        return { rows: [], rowCount: updated };
      }

      // notifications DELETE (per-user owner check!)
      if (q.startsWith('DELETE FROM notifications')) {
        const [id, uid] = params;
        const idx = notifications.findIndex((n) => n.id === id && n.user_id === uid);
        if (idx === -1) return { rows: [], rowCount: 0 };
        notifications.splice(idx, 1);
        return { rows: [{ id }], rowCount: 1 };
      }

      // popup state SELECT / UPSERT
      if (q.startsWith('SELECT affiliate_popup_dismissed_at')) {
        const st = popupState.get(params[0]);
        if (!st) return { rows: [], rowCount: 0 };
        return { rows: [st], rowCount: 1 };
      }
      if (q.startsWith('INSERT INTO notification_popup_state')) {
        const uid = params[0];
        const prev = popupState.get(uid);
        const next = {
          affiliate_popup_dismissed_at: new Date().toISOString(),
          affiliate_popup_dismiss_count: (prev?.affiliate_popup_dismiss_count || 0) + 1,
        };
        popupState.set(uid, next);
        return { rows: [next], rowCount: 1 };
      }

      // Upline recursive lookup
      if (q.includes('WITH RECURSIVE upline AS')) {
        const subjectId = params[0];
        const out = [];
        const visited = new Set([subjectId]);
        let cur = users.find((u) => u.id === subjectId);
        while (cur?.upline_id && !visited.has(cur.upline_id)) {
          visited.add(cur.upline_id);
          out.push({ upline_id: cur.upline_id });
          cur = users.find((u) => u.id === cur.upline_id);
        }
        return { rows: out, rowCount: out.length };
      }

      // Admin users lookup
      if (q.includes('WHERE active = TRUE AND is_admin = TRUE')) {
        const admins = users.filter((u) => u.active !== false && u.is_admin);
        return { rows: admins.map((u) => ({ id: u.id })), rowCount: admins.length };
      }

      // Downline lookup for backfill
      if (q.includes('WITH RECURSIVE downline AS')) {
        const rootId = params[0];
        const direct = users.filter((u) => u.upline_id === rootId);
        return { rows: direct, rowCount: direct.length };
      }

      // Entity queries for backfill & popup eligibility
      if (q.includes('FROM tasks WHERE owner_id = $1')) {
        const rows = tasks.filter((t) => t.owner_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (q.includes('FROM clients WHERE owner_id = $1')) {
        const rows = clients.filter((c) => c.owner_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (q.includes('FROM public_bookings WHERE agent_id = $1')) {
        const rows = bookings.filter((b) => b.agent_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (q.includes('FROM ai_outreach_messages')) {
        const rows = messages.filter((m) => m.owner_id === params[0] && m.direction === 'inbound');
        return { rows, rowCount: rows.length };
      }
      if (q.includes('FROM ai_outreach_calls')) {
        const rows = calls.filter((c) => c.owner_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (q.includes('FROM drip_campaigns WHERE owner_id = $1')) {
        const rows = campaigns.filter((c) => c.owner_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (q.includes('FROM affiliate_referrals r')) {
        const rows = referrals.filter((r) => r.affiliate_user_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (q.includes('SELECT COUNT(*)::int AS cnt FROM affiliate_referrals')) {
        const cnt = referrals.filter((r) => r.affiliate_user_id === params[0]).length;
        return { rows: [{ cnt }], rowCount: 1 };
      }
      if (q.includes('FROM affiliate_commissions')) {
        const rows = commissions.filter((c) => c.affiliate_user_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (q.includes('FROM affiliate_payouts')) {
        const rows = payouts.filter((p) => p.affiliate_user_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (q.includes('FROM user_billing WHERE user_id = $1')) {
        const rows = billing.filter((b) => b.user_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (q.includes('FROM applications')) {
        const rows = params.length ? applications.filter((a) => a.referred_by_leader_id === params[0]) : applications;
        return { rows, rowCount: rows.length };
      }
      if (q.includes('FROM affiliate_profiles WHERE user_id = $1')) {
        const rows = affiliateProfiles.filter((p) => p.user_id === params[0]);
        return { rows, rowCount: rows.length };
      }

      return { rows: [], rowCount: 0 };
    },
  };
  return pool;
}

function createTestServer(pool, usersByToken) {
  const app = express();
  app.use(express.json());
  const requireDb = (_req, _res, next) => next();
  const requireAuth = (req, res, next) => {
    const token = req.headers['x-test-user'];
    const user = token ? usersByToken[String(token)] : null;
    if (!user) return res.status(401).json({ error: 'Authentication required' });
    req.user = user;
    next();
  };
  mountNotifications(app, pool, requireDb, requireAuth);
  return app;
}

async function withServer(app, fn) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('sanitizeMutedCategories keeps only valid unique category ids', () => {
  assert.deepEqual(
    sanitizeMutedCategories(['CRM', 'tasks', 'invalid_cat', 'tasks', 'affiliates']),
    ['crm', 'tasks', 'affiliates']
  );
  assert.deepEqual(sanitizeMutedCategories('not-an-array'), []);
});

test('read/unread states, mark-all-read, and strict per-user permission isolation', async () => {
  const pool = createMockPool();
  const alice = { id: 'u_alice', name: 'Alice', role: 'agent', isAdmin: false, isLeader: false, onboardingCompleted: true };
  const bob = { id: 'u_bob', name: 'Bob', role: 'agent', isAdmin: false, isLeader: false, onboardingCompleted: true };

  const a1 = await createNotification(pool, {
    userId: alice.id,
    category: 'crm',
    eventType: 'crm.policy_issued',
    title: 'Alice issued policy',
    deepLinkTab: 'crm',
    deepLinkEntityType: 'client',
    deepLinkEntityId: 'c_1',
    severity: 'success',
  });
  const a2 = await createNotification(pool, {
    userId: alice.id,
    category: 'tasks',
    eventType: 'task.due_today',
    title: 'Alice due task',
    deepLinkTab: 'tasks',
    severity: 'warning',
  });
  const b1 = await createNotification(pool, {
    userId: bob.id,
    category: 'affiliates',
    eventType: 'affiliate.commission_recorded',
    title: 'Bob commission $40',
    deepLinkTab: 'affiliates',
    severity: 'success',
  });

  const app = createTestServer(pool, { alice, bob });
  await withServer(app, async (base) => {
    // Unauthenticated rejected
    const unauth = await fetch(`${base}/api/notifications`);
    assert.equal(unauth.status, 401);

    // Alice only sees Alice's notifications
    const listA = await fetch(`${base}/api/notifications`, { headers: { 'x-test-user': 'alice' } }).then((r) => r.json());
    assert.equal(listA.unreadCount, 2);
    assert.deepEqual(listA.notifications.map((n) => n.id).sort(), [a1.notification.id, a2.notification.id].sort());

    // Bob CANNOT mark Alice's notification as read (404, no leak!)
    const crossRead = await fetch(`${base}/api/notifications/${a1.notification.id}/read`, {
      method: 'PATCH',
      headers: { 'x-test-user': 'bob', 'Content-Type': 'application/json' },
      body: JSON.stringify({ read: true }),
    });
    assert.equal(crossRead.status, 404);

    // Bob CANNOT delete Alice's notification
    const crossDel = await fetch(`${base}/api/notifications/${a1.notification.id}`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'bob' },
    });
    assert.equal(crossDel.status, 404);

    // Alice's notification is still unread
    const stillUnread = await fetch(`${base}/api/notifications/unread-count`, { headers: { 'x-test-user': 'alice' } }).then((r) => r.json());
    assert.equal(stillUnread.unreadCount, 2);

    // Alice marks one read
    const readOne = await fetch(`${base}/api/notifications/${a1.notification.id}/read`, {
      method: 'PATCH',
      headers: { 'x-test-user': 'alice', 'Content-Type': 'application/json' },
      body: JSON.stringify({ read: true }),
    }).then((r) => r.json());
    assert.equal(readOne.notification.read, true);
    assert.equal(readOne.unreadCount, 1);

    // Alice marks it back unread
    const unreadOne = await fetch(`${base}/api/notifications/${a1.notification.id}/read`, {
      method: 'PATCH',
      headers: { 'x-test-user': 'alice', 'Content-Type': 'application/json' },
      body: JSON.stringify({ read: false }),
    }).then((r) => r.json());
    assert.equal(unreadOne.notification.read, false);
    assert.equal(unreadOne.unreadCount, 2);

    // Alice marks all read — Bob's notification MUST stay unread!
    const allRead = await fetch(`${base}/api/notifications/mark-all-read`, {
      method: 'POST',
      headers: { 'x-test-user': 'alice', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }).then((r) => r.json());
    assert.equal(allRead.unreadCount, 0);
    assert.equal(allRead.updatedCount, 2);

    const bobUnread = await fetch(`${base}/api/notifications/unread-count`, { headers: { 'x-test-user': 'bob' } }).then((r) => r.json());
    assert.equal(bobUnread.unreadCount, 1);

    // Bob's notification still present & untouched
    const listB = await fetch(`${base}/api/notifications`, { headers: { 'x-test-user': 'bob' } }).then((r) => r.json());
    assert.equal(listB.notifications.length, 1);
    assert.equal(listB.notifications[0].id, b1.notification.id);
    assert.equal(listB.notifications[0].read, false);
  });
});

test('category muting suppresses delivery and excludes muted categories from unread count', async () => {
  const pool = createMockPool();
  const alice = { id: 'u_alice', name: 'Alice', role: 'agent', isAdmin: false, isLeader: false, onboardingCompleted: true };
  const app = createTestServer(pool, { alice });

  await createNotification(pool, {
    userId: alice.id,
    category: 'workflows',
    eventType: 'workflow.campaign_saved',
    title: 'Drip updated',
  });
  await createNotification(pool, {
    userId: alice.id,
    category: 'crm',
    eventType: 'crm.client_created',
    title: 'New lead',
  });

  await withServer(app, async (base) => {
    const prefRes = await fetch(`${base}/api/notifications/preferences`, {
      method: 'PUT',
      headers: { 'x-test-user': 'alice', 'Content-Type': 'application/json' },
      body: JSON.stringify({ mutedCategories: ['workflows'] }),
    }).then((r) => r.json());
    assert.deepEqual(prefRes.mutedCategories, ['workflows']);
    assert.equal(prefRes.unreadCount, 1);

    // New muted event is suppressed
    const suppressed = await createNotification(pool, {
      userId: alice.id,
      category: 'workflows',
      eventType: 'workflow.campaign_saved',
      title: 'Should be muted',
    });
    assert.equal(suppressed.muted, true);
    assert.equal(suppressed.inserted, false);

    // Non-muted list excludes muted workflows
    const list = await fetch(`${base}/api/notifications`, { headers: { 'x-test-user': 'alice' } }).then((r) => r.json());
    assert.equal(list.notifications.length, 1);
    assert.equal(list.notifications[0].category, 'crm');
  });
});

test('notifyAuthorizedAgencyAudience scopes agency activity strictly to upline chain and admins', async () => {
  const pool = createMockPool({
    users: [
      { id: 'admin_1', is_admin: true, active: true, upline_id: null },
      { id: 'leader_top', is_admin: false, active: true, upline_id: null },
      { id: 'leader_mid', is_admin: false, active: true, upline_id: 'leader_top' },
      { id: 'agent_1', is_admin: false, active: true, upline_id: 'leader_mid' },
      { id: 'unrelated_leader', is_admin: false, active: true, upline_id: null },
    ],
  });

  const delivered = await notifyAuthorizedAgencyAudience(pool, {
    subjectUserId: 'agent_1',
    excludeUserIds: ['agent_1'],
    includeAdmins: true,
    category: 'agency',
    eventType: 'agency.downline_policy_issued',
    title: 'Downline policy issued',
    dedupeKeyPrefix: 'ev:policy:123',
  });

  const recipientIds = delivered.map((n) => n.userId).sort();
  assert.deepEqual(recipientIds, ['admin_1', 'leader_mid', 'leader_top']);
  assert.ok(!recipientIds.includes('unrelated_leader'));
  assert.ok(!recipientIds.includes('agent_1'));
});

test('backfillNotificationsForUser is idempotent and enforces agency role scoping', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const pool = createMockPool({
    tasks: [
      { id: 't1', owner_id: 'u_agent', data: { title: 'Follow up', dueDate: today, completed: false }, updated_at: new Date().toISOString() },
    ],
    clients: [
      { id: 'c1', owner_id: 'u_agent', data: { name: 'Pat Client', stage: 'issued', policy: { status: 'issued', monthlyPremium: 100 } }, updated_at: new Date().toISOString() },
    ],
    bookings: [
      { id: 'b1', agent_id: 'u_agent', client_name: 'Sam Lead', booking_date: today, booking_time: '14:00', created_at: new Date().toISOString() },
    ],
    messages: [
      { id: 'm1', owner_id: 'u_agent', direction: 'inbound', client_name: 'Sam', client_phone: '+15551234567', body: 'Yes call me!', created_at: new Date().toISOString() },
    ],
    campaigns: [
      { id: 'd1', owner_id: 'u_agent', name: 'FE Drip', active: true, updated_at: new Date().toISOString() },
    ],
    referrals: [
      { id: 'r1', affiliate_user_id: 'u_agent', status: 'active_paid', plan_id: 'pro', referred_name: 'Jamie', attributed_at: new Date().toISOString() },
    ],
    commissions: [
      { id: 'cm1', affiliate_user_id: 'u_agent', amount_cents: 3580, status: 'pending', plan_id: 'pro', provider: 'whop', created_at: new Date().toISOString() },
    ],
    payouts: [
      { id: 'p1', affiliate_user_id: 'u_agent', amount_cents: 5000, status: 'paid', method: 'whop', created_at: new Date().toISOString() },
    ],
    billing: [
      { user_id: 'u_agent', plan_id: 'growth', status: 'active', monthly_credits: 1000, credits_used: 100, addon_credits: 50, updated_at: new Date().toISOString() },
    ],
    applications: [
      { id: 'app1', full_name: 'Secret Recruit', state: 'TX', status: 'new', referred_by_leader_id: 'u_leader', created_at: new Date().toISOString() },
    ],
  });

  const agent = { id: 'u_agent', role: 'agent', isAdmin: false, isLeader: false };
  const firstRun = await backfillNotificationsForUser(pool, agent);
  assert.equal(firstRun.created, 9); // tasks + crm + booking + sms + drip + ref + comm + payout + billing (NO application!)
  assert.ok(!pool.notifications.some((n) => n.category === 'agency'));

  // Re-running MUST produce 0 duplicates
  const secondRun = await backfillNotificationsForUser(pool, agent);
  assert.equal(secondRun.created, 0);

  // Leader receives their referred application
  const leader = { id: 'u_leader', role: 'leader', isAdmin: false, isLeader: true };
  const leaderRun = await backfillNotificationsForUser(pool, leader);
  assert.equal(leaderRun.created, 1);
  assert.equal(pool.notifications.find((n) => n.user_id === 'u_leader').category, 'agency');
});

test('evaluateAffiliatePopupEligibility excludes onboarding, affiliateOnly, and opted-in affiliates and enforces cooldown', () => {
  const baseTime = Date.UTC(2026, 11, 28, 12, 0, 0);
  const regularUser = {
    id: 'u_reg',
    onboardingCompleted: true,
    affiliateOnly: false,
    isAdmin: false,
  };

  // Never during onboarding
  assert.equal(
    evaluateAffiliatePopupEligibility({ user: { ...regularUser, onboardingCompleted: false }, nowMs: baseTime }).shouldShow,
    false
  );

  // Never for affiliateOnly users
  assert.equal(
    evaluateAffiliatePopupEligibility({ user: { ...regularUser, affiliateOnly: true }, nowMs: baseTime }).shouldShow,
    false
  );

  // Never for opted-in affiliates (multiple schema signals)
  assert.equal(
    evaluateAffiliatePopupEligibility({ user: regularUser, affiliateProfile: { optedIn: true }, nowMs: baseTime }).shouldShow,
    false
  );
  assert.equal(
    evaluateAffiliatePopupEligibility({ user: regularUser, affiliateProfile: { whopUsername: 'julylan' }, nowMs: baseTime }).shouldShow,
    false
  );
  assert.equal(
    evaluateAffiliatePopupEligibility({ user: regularUser, affiliateStats: { totalReferrals: 2 }, nowMs: baseTime }).shouldShow,
    false
  );
  assert.equal(
    evaluateAffiliatePopupEligibility({ user: { ...regularUser, affiliateOptedIn: true }, nowMs: baseTime }).shouldShow,
    false
  );

  // Non-affiliate user with auto-created empty profile IS eligible
  assert.equal(
    evaluateAffiliatePopupEligibility({ user: regularUser, affiliateProfile: { optedIn: false, whopUsername: '' }, nowMs: baseTime }).shouldShow,
    true
  );

  // Dismissed 3 days ago -> suppressed (14d cooldown)
  const threeDaysAgo = baseTime - 3 * 86400_000;
  const suppressed = evaluateAffiliatePopupEligibility({
    user: regularUser,
    dismissedAt: threeDaysAgo,
    dismissCount: 1,
    nowMs: baseTime,
  });
  assert.equal(suppressed.shouldShow, false);
  assert.equal(suppressed.cooldownDays, AFFILIATE_POPUP_INITIAL_COOLDOWN_DAYS);

  // Dismissed 15 days ago (count 1) -> eligible again
  const fifteenDaysAgo = baseTime - 15 * 86400_000;
  assert.equal(
    evaluateAffiliatePopupEligibility({
      user: regularUser,
      dismissedAt: fifteenDaysAgo,
      dismissCount: 1,
      nowMs: baseTime,
    }).shouldShow,
    true
  );

  // Dismissed 15 days ago (count 2) -> still suppressed (30d repeat cooldown)
  const repeatSuppressed = evaluateAffiliatePopupEligibility({
    user: regularUser,
    dismissedAt: fifteenDaysAgo,
    dismissCount: 2,
    nowMs: baseTime,
  });
  assert.equal(repeatSuppressed.shouldShow, false);
  assert.equal(repeatSuppressed.cooldownDays, AFFILIATE_POPUP_REPEAT_COOLDOWN_DAYS);
});
