import crypto from 'node:crypto';
import { activeTierOverride } from './billing.mjs';
import { isPlatformOwnerUser } from './agencySettings.mjs';
import { createNotification } from './notifications.mjs';
import {
  DEFAULT_CHAT_SETTINGS,
  getWorkspaceChatSettings,
  publishPolicyDealCard,
  resolveDealChannel,
  sanitizeChatSettings,
} from './dealCards.mjs';

const VALID_CHANNEL_KINDS = new Set(['channel', 'group', 'announcement', 'dm']);
const VALID_MEMBER_ROLES = new Set(['owner', 'moderator', 'member']);
const MAX_BODY_LENGTH = 4000;
const MAX_CHANNEL_NAME = 60;
const MAX_CHANNEL_DESC = 240;

const ALLOWED_REACTIONS = new Set([
  '👍',
  '❤️',
  '🔥',
  '🎉',
  '👏',
  '😂',
  '🚀',
  '✅',
  '🙌',
  '💯',
  '👀',
  '💪',
]);

// In-process SSE subscribers keyed by workspaceOwnerId -> Map<userId, Set<res>>
// Single-instance Railway deployment friendly; for multi-replica scaling, replace
// pushWorkspaceEvent with PostgreSQL LISTEN/NOTIFY using the existing pg pool.
const workspaceStreams = new Map();

// Simple in-memory rate limiters
const sendRateMap = new Map(); // userId -> number[]
const typingRateMap = new Map(); // `${userId}:${channelId}` -> lastTs

function makeId(prefix = 'cht') {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function slugifyChannelName(name) {
  const base = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return base || 'channel';
}

export function sanitizeMessageBody(raw) {
  return String(raw || '')
    .replace(/\r\n/g, '\n')
    // Strip non-printable ASCII control chars except newline & tab
    // oxlint-disable-next-line no-control-regex -- Deliberately strip non-printable control characters from user content.
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, MAX_BODY_LENGTH);
}

export function makeDmKey(userA, userB) {
  return [String(userA), String(userB)].sort().join('::');
}

function checkRateLimit(map, key, maxHits, windowMs) {
  const now = Date.now();
  const hits = (map.get(key) || []).filter((ts) => now - ts < windowMs);
  if (hits.length >= maxHits) {
    map.set(key, hits);
    return false;
  }
  hits.push(now);
  map.set(key, hits);
  return true;
}

function writeSse(res, eventName, payload) {
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  res.write(serialized);
}

function pushToUsers(workspaceOwnerId, userIds, eventName, payload) {
  const wsMap = workspaceStreams.get(String(workspaceOwnerId));
  if (!wsMap || wsMap.size === 0) return 0;
  let delivered = 0;
  const targets = userIds ? Array.from(new Set(userIds.map(String))) : Array.from(wsMap.keys());
  for (const uid of targets) {
    const set = wsMap.get(uid);
    if (!set || set.size === 0) continue;
    for (const res of set) {
      try {
        writeSse(res, eventName, payload);
        delivered += 1;
      } catch {
        set.delete(res);
      }
    }
    if (set.size === 0) wsMap.delete(uid);
  }
  if (wsMap.size === 0) workspaceStreams.delete(String(workspaceOwnerId));
  return delivered;
}

export function __getChatStreamCount(workspaceOwnerId) {
  if (!workspaceOwnerId) {
    let total = 0;
    for (const wsMap of workspaceStreams.values()) {
      for (const set of wsMap.values()) total += set.size;
    }
    return total;
  }
  const wsMap = workspaceStreams.get(String(workspaceOwnerId));
  if (!wsMap) return 0;
  let total = 0;
  for (const set of wsMap.values()) total += set.size;
  return total;
}

export async function initChatSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS agency_chat_workspaces (
      owner_user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      agency_name TEXT NOT NULL DEFAULT 'Agency',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS agency_chat_channels (
      id TEXT PRIMARY KEY,
      workspace_owner_id TEXT NOT NULL REFERENCES agency_chat_workspaces(owner_user_id) ON DELETE CASCADE,
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'channel' CHECK (kind IN ('channel', 'group', 'announcement', 'dm')),
      is_private BOOLEAN NOT NULL DEFAULT FALSE,
      is_readonly BOOLEAN NOT NULL DEFAULT FALSE,
      dm_key TEXT,
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      archived_at TIMESTAMPTZ,
      last_message_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_chat_channels_workspace
      ON agency_chat_channels(workspace_owner_id, archived_at, last_message_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_channels_workspace_slug
      ON agency_chat_channels(workspace_owner_id, slug)
      WHERE kind <> 'dm' AND archived_at IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_channels_dm_key
      ON agency_chat_channels(workspace_owner_id, dm_key)
      WHERE dm_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS agency_chat_members (
      channel_id TEXT NOT NULL REFERENCES agency_chat_channels(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'moderator', 'member')),
      muted BOOLEAN NOT NULL DEFAULT FALSE,
      last_read_at TIMESTAMPTZ,
      joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (channel_id, user_id)
    );

    CREATE INDEX IF NOT EXISTS idx_chat_members_user
      ON agency_chat_members(user_id);

    CREATE TABLE IF NOT EXISTS agency_chat_messages (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL REFERENCES agency_chat_channels(id) ON DELETE CASCADE,
      workspace_owner_id TEXT NOT NULL REFERENCES agency_chat_workspaces(owner_user_id) ON DELETE CASCADE,
      sender_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      sender_name TEXT NOT NULL DEFAULT 'Member',
      sender_role TEXT NOT NULL DEFAULT 'member',
      parent_id TEXT,
      body TEXT NOT NULL,
      reactions_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
      pinned_by TEXT,
      pinned_at TIMESTAMPTZ,
      edited_at TIMESTAMPTZ,
      deleted_at TIMESTAMPTZ,
      deleted_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_created
      ON agency_chat_messages(channel_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_chat_messages_workspace_created
      ON agency_chat_messages(workspace_owner_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS agency_chat_bans (
      workspace_owner_id TEXT NOT NULL REFERENCES agency_chat_workspaces(owner_user_id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      muted_until TIMESTAMPTZ,
      reason TEXT NOT NULL DEFAULT '',
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (workspace_owner_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS agency_chat_moderation_log (
      id TEXT PRIMARY KEY,
      workspace_owner_id TEXT NOT NULL REFERENCES agency_chat_workspaces(owner_user_id) ON DELETE CASCADE,
      channel_id TEXT,
      actor_id TEXT,
      actor_name TEXT NOT NULL DEFAULT '',
      target_user_id TEXT,
      target_message_id TEXT,
      action TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_chat_mod_log_workspace
      ON agency_chat_moderation_log(workspace_owner_id, created_at DESC);

    ALTER TABLE agency_chat_workspaces
      ADD COLUMN IF NOT EXISTS settings_json JSONB NOT NULL DEFAULT '{}'::jsonb;

    ALTER TABLE agency_chat_messages
      ADD COLUMN IF NOT EXISTS message_type TEXT NOT NULL DEFAULT 'text';

    ALTER TABLE agency_chat_messages
      ADD COLUMN IF NOT EXISTS card_json JSONB;

    ALTER TABLE agency_chat_messages
      ADD COLUMN IF NOT EXISTS dedupe_key TEXT;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_messages_workspace_dedupe
      ON agency_chat_messages(workspace_owner_id, dedupe_key)
      WHERE dedupe_key IS NOT NULL;
  `);
}

async function safeQuery(pool, sql, params = []) {
  try {
    return await pool.query(sql, params);
  } catch {
    return { rows: [], rowCount: 0 };
  }
}

/**
 * Resolves the root agency owner and strict chat eligibility for a user.
 * Security invariant: ALWAYS derives isolation from the recursive upline_id tree,
 * NEVER from the editable users.agency_name string.
 */
export async function resolveChatContext(pool, user, requestedWorkspaceOwnerId = null) {
  if (!pool || !user?.id) {
    return { eligible: false, reason: 'unauthenticated' };
  }
  const userId = String(user.id);

  // Fetch user's upline chain in JavaScript after a bounded query so cycle protection is rock-solid
  // and mock pools in tests don't need recursive SQL CTE parsing.
  const usersQ = await pool.query(
    `SELECT id, name, email, agency_name, role, upline_id, active, is_admin, is_leader, avatar_data, affiliate_only
     FROM users
     WHERE active = TRUE`
  );
  const byId = new Map();
  const childrenByUpline = new Map();
  for (const r of usersQ.rows) {
    const id = String(r.id);
    byId.set(id, r);
    if (r.upline_id) {
      const up = String(r.upline_id);
      if (!childrenByUpline.has(up)) childrenByUpline.set(up, []);
      childrenByUpline.get(up).push(r);
    }
  }

  const selfRow = byId.get(userId);
  if (!selfRow) {
    return { eligible: false, reason: 'user_inactive' };
  }

  // "Agency leader" means the account was explicitly promoted (users.is_leader or
  // role='leader'). It must NOT be inferred from the account role, because every
  // solo signup is created with role='owner' and rowToUser() derives user.isLeader
  // from that role — using it here made every solo signup eligible for agency chat.
  const isAgencyLeader = Boolean(selfRow.is_leader || selfRow.role === 'leader');
  const isAgencyWorkspaceOwner = selfRow.role === 'owner' && !selfRow.upline_id;

  // Affiliate-only accounts do not join agency team chat unless explicitly promoted leader/admin.
  if (selfRow.affiliate_only && !user.isAdmin && !selfRow.is_admin && !isAgencyLeader) {
    return { eligible: false, reason: 'affiliate_only' };
  }

  // Walk upline chain with cycle guard to find the root owner
  const visited = new Set([userId]);
  let rootRow = selfRow;
  let depth = 0;
  let hasValidUpline = false;
  while (rootRow.upline_id) {
    const parentId = String(rootRow.upline_id);
    if (visited.has(parentId)) break; // cycle guard
    const parent = byId.get(parentId);
    if (!parent) break;
    visited.add(parentId);
    rootRow = parent;
    depth += 1;
    hasValidUpline = true;
  }

  const hasDownline = (childrenByUpline.get(userId)?.length || 0) > 0;
  const isPlatformOwner = isPlatformOwnerUser(user);
  const isAdmin = Boolean(selfRow.is_admin || user.isAdmin);
  const isLeaderFlag = Boolean(selfRow.is_leader || user.isLeader || selfRow.role === 'leader');

  // Check if user has an active agency plan/override in billing
  let hasAgencyTier = false;
  if (!hasValidUpline && !hasDownline && !isPlatformOwner && !isAdmin && !isAgencyLeader) {
    const billQ = await safeQuery(
      pool,
      `SELECT plan_id, status, tier_override, tier_override_expires_at FROM user_billing WHERE user_id = $1 LIMIT 1`,
      [userId]
    );
    const b = billQ.rows[0];
    if (b) {
      const override = activeTierOverride(b);
      hasAgencyTier =
        override === 'agency' || (b.plan_id === 'agency' && b.status === 'active');
    }
  }

  // Eligibility:
  // 1. Agent under an agency owner/upline (hasValidUpline)
  // 2. Agency leader/admin/platform owner, including a free workspace owner
  // 3. Account owner with at least 1 downline agent
  // 4. Active agency billing plan/override
  // Solo signups with no upline, no downline, no leader/admin flag, and no agency plan are NOT eligible.
  const eligible =
    hasValidUpline || isPlatformOwner || isAdmin || isAgencyLeader || isAgencyWorkspaceOwner || hasDownline || hasAgencyTier;

  if (!eligible) {
    return {
      eligible: false,
      reason: 'solo_account',
    };
  }

  const rootWorkspaceOwnerId = String(rootRow.id);

  // Collect all active members strictly within rootRow's recursive downline tree (excluding affiliate-only)
  const memberRows = [];
  const treeVisited = new Set([rootWorkspaceOwnerId]);
  const queue = [rootRow];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur.affiliate_only || cur.is_admin || cur.is_leader) {
      memberRows.push(cur);
    }
    const kids = childrenByUpline.get(String(cur.id)) || [];
    for (const kid of kids) {
      const kidId = String(kid.id);
      if (treeVisited.has(kidId)) continue;
      treeVisited.add(kidId);
      queue.push(kid);
    }
  }

  const isWorkspaceOwner = userId === rootWorkspaceOwnerId || isPlatformOwner || (isAdmin && !hasValidUpline);
  const chatRole = isWorkspaceOwner ? 'owner' : isLeaderFlag || hasDownline ? 'moderator' : 'member';

  const baseContext = {
    eligible: true,
    userId,
    workspaceOwnerId: rootWorkspaceOwnerId,
    workspaceName: String(rootRow.agency_name || `${rootRow.name}'s Agency`).trim() || 'Agency Community',
    ownerName: String(rootRow.name || 'Agency Owner'),
    chatRole,
    isWorkspaceOwner,
    canModerate: isWorkspaceOwner || isLeaderFlag,
    depth,
    hasValidUpline,
    hasDownline,
    members: memberRows.map((m) => ({
      id: String(m.id),
      name: String(m.name || 'Unnamed Agent'),
      email: String(m.email || ''),
      role: String(m.id) === rootWorkspaceOwnerId ? 'owner' : m.is_leader || m.role === 'leader' ? 'leader' : 'agent',
      uplineId: m.upline_id ? String(m.upline_id) : null,
      avatarData: m.avatar_data || '',
      isWorkspaceOwner: String(m.id) === rootWorkspaceOwnerId,
      isLeader: Boolean(m.is_leader || m.role === 'leader' || String(m.id) === rootWorkspaceOwnerId),
    })),
    memberIds: new Set(memberRows.map((m) => String(m.id))),
  };

  const membersById = new Map(memberRows.map((m) => [String(m.id), m]));
  const descendantIds = (ownerId) => {
    const ids = new Set([String(ownerId)]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const m of memberRows) {
        if (m.upline_id && ids.has(String(m.upline_id)) && !ids.has(String(m.id))) {
          ids.add(String(m.id));
          changed = true;
        }
      }
    }
    return ids;
  };
  const ownDownline = descendantIds(userId);
  const workspaceOptions = hasDownline
    ? memberRows
        .filter((m) => ownDownline.has(String(m.id)) &&
          ((childrenByUpline.get(String(m.id))?.length || 0) > 0 || m.is_leader || m.role === 'leader'))
        .map((m) => ({ ownerUserId: String(m.id), agencyName: String(m.agency_name || `${m.name}'s Agency`), ownerName: String(m.name || 'Agency Owner') }))
    : [];

  const selectedId = String(requestedWorkspaceOwnerId || rootWorkspaceOwnerId);
  if (selectedId !== rootWorkspaceOwnerId) {
    const target = membersById.get(selectedId);
    const requester = membersById.get(userId);
    const allowedDescendants = descendantIds(userId);
    const targetIsAgencyOwner = Boolean(target && ((childrenByUpline.get(selectedId)?.length || 0) > 0 || target.is_leader || target.role === 'leader'));
    if (!requester || !target || !allowedDescendants.has(selectedId) || !targetIsAgencyOwner) {
      return { eligible: false, reason: 'workspace_forbidden' };
    }
    const subtree = descendantIds(selectedId);
    const selectedMembers = memberRows
      .filter((m) => subtree.has(String(m.id)))
      .map((m) => ({
        id: String(m.id), name: String(m.name || 'Unnamed Agent'), email: String(m.email || ''),
        role: String(m.id) === selectedId ? 'owner' : m.is_leader || m.role === 'leader' ? 'leader' : 'agent',
        uplineId: m.upline_id ? String(m.upline_id) : null, avatarData: m.avatar_data || '',
        isWorkspaceOwner: String(m.id) === selectedId,
        isLeader: Boolean(m.is_leader || m.role === 'leader' || String(m.id) === selectedId),
      }));
    if (!subtree.has(userId)) {
      selectedMembers.push({ id: userId, name: String(selfRow.name || 'Agency Owner'), email: String(selfRow.email || ''), role: 'leader', uplineId: selfRow.upline_id ? String(selfRow.upline_id) : null, avatarData: selfRow.avatar_data || '', isWorkspaceOwner: false, isLeader: true });
    }
    const selectedOwner = membersById.get(selectedId);
    const selectedIsMine = selectedId === userId;
    const selectedContext = {
      ...baseContext,
      workspaceOwnerId: selectedId,
      workspaceName: String(selectedOwner.agency_name || `${selectedOwner.name}'s Agency`).trim() || 'Agency Community',
      ownerName: String(selectedOwner.name || 'Agency Owner'),
      isWorkspaceOwner: selectedIsMine,
      chatRole: selectedIsMine ? 'owner' : 'moderator',
      canModerate: true,
      members: selectedMembers,
      memberIds: new Set(selectedMembers.map((m) => m.id)),
      workspaceOptions,
      joinedAsUpline: !selectedIsMine,
    };
    return selectedContext;
  }
  return { ...baseContext, workspaceOptions, joinedAsUpline: false };
}

export async function ensureWorkspaceDefaults(pool, ctx) {
  if (!pool || !ctx?.eligible) return;
  await pool.query(
    `INSERT INTO agency_chat_workspaces (owner_user_id, agency_name)
     VALUES ($1, $2)
     ON CONFLICT (owner_user_id) DO UPDATE SET updated_at = agency_chat_workspaces.updated_at`,
    [ctx.workspaceOwnerId, ctx.workspaceName]
  );

  const existingQ = await pool.query(
    `SELECT id, slug FROM agency_chat_channels WHERE workspace_owner_id = $1 AND kind <> 'dm'`,
    [ctx.workspaceOwnerId]
  );
  if (existingQ.rowCount > 0) return;

  const defaults = [
    {
      id: makeId('ch'),
      slug: 'announcements',
      name: 'announcements',
      description: 'Official agency updates, huddles, and leadership notices.',
      kind: 'announcement',
      isPrivate: false,
      isReadonly: true,
    },
    {
      id: makeId('ch'),
      slug: 'general',
      name: 'general',
      description: 'Daily agency discussion, underwriting questions, and teamwork.',
      kind: 'channel',
      isPrivate: false,
      isReadonly: false,
    },
    {
      id: makeId('ch'),
      slug: 'wins',
      name: 'wins',
      description: 'Celebrate submitted policies, issued AP, and agent milestones!',
      kind: 'channel',
      isPrivate: false,
      isReadonly: false,
    },
  ];

  for (const ch of defaults) {
    await pool.query(
      `INSERT INTO agency_chat_channels (
         id, workspace_owner_id, slug, name, description, kind, is_private, is_readonly, created_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT DO NOTHING`,
      [
        ch.id,
        ctx.workspaceOwnerId,
        ch.slug,
        ch.name,
        ch.description,
        ch.kind,
        ch.isPrivate,
        ch.isReadonly,
        ctx.workspaceOwnerId,
      ]
    );
  }
}

async function getMemberRow(pool, channelId, userId) {
  const q = await pool.query(
    `SELECT channel_id, user_id, role, muted, last_read_at, joined_at
     FROM agency_chat_members
     WHERE channel_id = $1 AND user_id = $2
     LIMIT 1`,
    [channelId, userId]
  );
  return q.rows[0] || null;
}

async function getActiveBan(pool, workspaceOwnerId, userId) {
  const q = await pool.query(
    `SELECT workspace_owner_id, user_id, muted_until, reason, created_by, created_at
     FROM agency_chat_bans
     WHERE workspace_owner_id = $1 AND user_id = $2
     LIMIT 1`,
    [workspaceOwnerId, userId]
  );
  const row = q.rows[0];
  if (!row) return null;
  if (row.muted_until && new Date(row.muted_until).getTime() <= Date.now()) {
    return null;
  }
  return {
    userId: row.user_id,
    mutedUntil: row.muted_until ? new Date(row.muted_until).toISOString() : null,
    reason: row.reason || '',
    createdBy: row.created_by || null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
  };
}

function rowToChannel(row, { memberRow = null, unreadCount = 0, memberIds = [], peerUser = null } = {}) {
  return {
    id: row.id,
    workspaceOwnerId: row.workspace_owner_id,
    slug: row.slug,
    name: row.name,
    description: row.description || '',
    kind: row.kind,
    isPrivate: Boolean(row.is_private),
    isReadonly: Boolean(row.is_readonly),
    dmKey: row.dm_key || null,
    createdBy: row.created_by || null,
    archivedAt: row.archived_at ? new Date(row.archived_at).toISOString() : null,
    lastMessageAt: row.last_message_at ? new Date(row.last_message_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    muted: Boolean(memberRow?.muted),
    lastReadAt: memberRow?.last_read_at ? new Date(memberRow.last_read_at).toISOString() : null,
    memberRole: memberRow?.role || 'member',
    unreadCount: Number(unreadCount) || 0,
    memberIds,
    peerUser,
  };
}

function rowToMessage(row) {
  const reactions =
    row.reactions_json && typeof row.reactions_json === 'object' ? row.reactions_json : {};
  return {
    id: row.id,
    channelId: row.channel_id,
    workspaceOwnerId: row.workspace_owner_id,
    senderId: row.sender_id || null,
    senderName: row.sender_name || 'Member',
    senderRole: row.sender_role || 'member',
    parentId: row.parent_id || null,
    body: row.deleted_at ? '' : row.body,
    messageType: row.message_type === 'deal_card' ? 'deal_card' : 'text',
    card:
      !row.deleted_at && row.card_json && typeof row.card_json === 'object'
        ? row.card_json
        : null,
    reactions,
    isPinned: Boolean(row.is_pinned),
    pinnedBy: row.pinned_by || null,
    pinnedAt: row.pinned_at ? new Date(row.pinned_at).toISOString() : null,
    editedAt: row.edited_at ? new Date(row.edited_at).toISOString() : null,
    deletedAt: row.deleted_at ? new Date(row.deleted_at).toISOString() : null,
    deletedBy: row.deleted_by || null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
  };
}

async function canAccessChannel(pool, ctx, channelRow) {
  if (!channelRow || String(channelRow.workspace_owner_id) !== ctx.workspaceOwnerId) {
    return { allowed: false, status: 404, error: 'Channel not found.' };
  }
  const memberRow = await getMemberRow(pool, channelRow.id, ctx.userId);
  if (channelRow.kind === 'dm') {
    if (!memberRow) {
      return { allowed: false, status: 403, error: 'You are not a participant in this direct message.' };
    }
    return { allowed: true, memberRow };
  }
  if (channelRow.is_private && !memberRow && !ctx.isWorkspaceOwner) {
    return { allowed: false, status: 403, error: 'This is a private channel.' };
  }
  return { allowed: true, memberRow };
}

async function isChannelModerator(ctx, memberRow) {
  if (ctx.isWorkspaceOwner || ctx.canModerate) return true;
  return memberRow?.role === 'moderator' || memberRow?.role === 'owner';
}

async function getAuthorizedAudienceIds(pool, ctx, channelRow) {
  if (channelRow.kind === 'dm' || channelRow.is_private) {
    const mQ = await pool.query(
      `SELECT user_id FROM agency_chat_members WHERE channel_id = $1`,
      [channelRow.id]
    );
    const ids = mQ.rows.map((r) => String(r.user_id)).filter((id) => ctx.memberIds.has(id));
    if (channelRow.kind !== 'dm' && !ids.includes(ctx.workspaceOwnerId)) {
      ids.push(ctx.workspaceOwnerId);
    }
    return Array.from(new Set(ids));
  }
  return Array.from(ctx.memberIds);
}

async function logModeration(pool, ctx, { channelId = null, targetUserId = null, targetMessageId = null, action, reason = '', meta = {} }) {
  try {
    await pool.query(
      `INSERT INTO agency_chat_moderation_log (
         id, workspace_owner_id, channel_id, actor_id, actor_name,
         target_user_id, target_message_id, action, reason, meta_json
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
      [
        makeId('mod'),
        ctx.workspaceOwnerId,
        channelId,
        ctx.userId,
        ctx.members.find((m) => m.id === ctx.userId)?.name || 'Member',
        targetUserId,
        targetMessageId,
        action,
        String(reason || '').slice(0, 400),
        JSON.stringify(meta || {}),
      ]
    );
  } catch (err) {
    console.warn('[chat/modlog]', err.message);
  }
}

async function computeChannelsForUser(pool, ctx) {
  await ensureWorkspaceDefaults(pool, ctx);

  const [channelsQ, memberQ, unreadMsgQ] = await Promise.all([
    pool.query(
      `SELECT * FROM agency_chat_channels
       WHERE workspace_owner_id = $1 AND archived_at IS NULL
       ORDER BY kind = 'announcement' DESC, kind = 'dm' ASC, name ASC`,
      [ctx.workspaceOwnerId]
    ),
    pool.query(
      `SELECT channel_id, user_id, role, muted, last_read_at, joined_at
       FROM agency_chat_members`
    ),
    pool.query(
      `SELECT channel_id, sender_id, created_at
       FROM agency_chat_messages
       WHERE workspace_owner_id = $1 AND deleted_at IS NULL`,
      [ctx.workspaceOwnerId]
    ),
  ]);

  const membersByChannel = new Map();
  for (const m of memberQ.rows) {
    const cid = String(m.channel_id);
    if (!membersByChannel.has(cid)) membersByChannel.set(cid, []);
    membersByChannel.get(cid).push(m);
  }

  const msgsByChannel = new Map();
  for (const msg of unreadMsgQ.rows) {
    const cid = String(msg.channel_id);
    if (!msgsByChannel.has(cid)) msgsByChannel.set(cid, []);
    msgsByChannel.get(cid).push(msg);
  }

  const memberProfileMap = new Map(ctx.members.map((m) => [m.id, m]));
  const channels = [];
  let totalUnread = 0;

  for (const ch of channelsQ.rows) {
    const chMembers = membersByChannel.get(String(ch.id)) || [];
    const selfMember = chMembers.find((m) => String(m.user_id) === ctx.userId) || null;

    if (ch.kind === 'dm' && !selfMember) continue;
    if (ch.is_private && !selfMember && !ctx.isWorkspaceOwner) continue;

    const lastReadMs = selfMember?.last_read_at ? new Date(selfMember.last_read_at).getTime() : 0;
    const chMsgs = msgsByChannel.get(String(ch.id)) || [];
    const unreadCount = chMsgs.filter((m) => {
      if (String(m.sender_id || '') === ctx.userId) return false;
      const ts = new Date(m.created_at).getTime();
      return ts > lastReadMs;
    }).length;

    if (!selfMember?.muted) {
      totalUnread += unreadCount;
    }

    let peerUser = null;
    if (ch.kind === 'dm') {
      const other = chMembers.find((m) => String(m.user_id) !== ctx.userId);
      if (other) {
        peerUser = memberProfileMap.get(String(other.user_id)) || null;
      }
    }

    channels.push(
      rowToChannel(ch, {
        memberRow: selfMember,
        unreadCount,
        memberIds: chMembers.map((m) => String(m.user_id)),
        peerUser,
      })
    );
  }

  return { channels, totalUnread };
}

function extractMentionedUserIds(body, members, senderId, allowAll) {
  const lower = body.toLowerCase();
  const ids = new Set();
  if (allowAll && (/@all\b/.test(lower) || /@everyone\b/.test(lower))) {
    for (const m of members) {
      if (m.id !== senderId) ids.add(m.id);
    }
    return ids;
  }
  for (const m of members) {
    if (m.id === senderId) continue;
    const full = m.name.trim().toLowerCase();
    const first = full.split(/\s+/)[0];
    if (full && lower.includes(`@${full}`)) {
      ids.add(m.id);
    } else if (first && first.length >= 2 && new RegExp(`@${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower)) {
      ids.add(m.id);
    }
  }
  return ids;
}

export function mountChat(app, pool, requireDb, requireAuth) {
  const guard = [requireDb, requireAuth];

  // Lightweight access check for navigation visibility & unread badge (always 200 for authed users)
  app.get('/api/chat/access', ...guard, async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      const ctx = await resolveChatContext(pool, req.user, req.get('x-chat-workspace-owner') || null);
      if (!ctx.eligible) {
        return res.json({
          eligible: false,
          reason: ctx.reason || 'solo_account',
          unreadCount: 0,
        });
      }
      const { totalUnread } = await computeChannelsForUser(pool, ctx);
      return res.json({
        eligible: true,
        workspaceOwnerId: ctx.workspaceOwnerId,
        workspaceName: ctx.workspaceName,
        chatRole: ctx.chatRole,
        canModerate: ctx.canModerate,
        isWorkspaceOwner: ctx.isWorkspaceOwner,
        memberCount: ctx.members.length,
        unreadCount: totalUnread,
      });
    } catch (err) {
      console.error('[chat/access]', err.message);
      return res.status(500).json({ error: 'Could not check chat access.' });
    }
  });

  // Helper middleware: enforce agency chat eligibility for all chat endpoints
  async function requireChatAccess(req, res, next) {
    try {
      const requestedWorkspaceOwnerId = req.get('x-chat-workspace-owner') || req.query?.workspaceOwnerId || null;
      const ctx = await resolveChatContext(pool, req.user, requestedWorkspaceOwnerId);
      if (!ctx.eligible) {
        return res.status(403).json({
          eligible: false,
          error: 'Agency Team Chat is only available to agency owners and agents under an agency owner.',
        });
      }
      req.chatCtx = ctx;
      next();
    } catch (err) {
      console.error('[chat/authz]', err.message);
      return res.status(500).json({ error: 'Could not verify agency chat access.' });
    }
  }

  const chatGuard = [requireDb, requireAuth, requireChatAccess];

  // Full bootstrap: workspace, accessible channels with unreads, team roster, active bans
  app.post('/api/chat/workspaces/:ownerUserId/join', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    if (ctx.workspaceOwnerId !== String(req.params.ownerUserId) || !ctx.joinedAsUpline) {
      return res.status(403).json({ error: 'Select an authorized downline agency chat first.' });
    }
    try {
      await ensureWorkspaceDefaults(pool, ctx);
      const q = await pool.query(`SELECT id FROM agency_chat_channels WHERE workspace_owner_id = $1 AND archived_at IS NULL AND kind <> 'dm' AND is_private = FALSE`, [ctx.workspaceOwnerId]);
      for (const row of q.rows) await pool.query(`INSERT INTO agency_chat_members (channel_id,user_id,role,last_read_at) VALUES ($1,$2,$3,NOW()) ON CONFLICT (channel_id,user_id) DO UPDATE SET role = EXCLUDED.role`, [row.id, ctx.userId, 'moderator']);
      return res.json({ joined: true, workspaceOwnerId: ctx.workspaceOwnerId, channelCount: q.rows.length });
    } catch (err) { console.error('[chat/workspace join]', err.message); return res.status(500).json({ error: 'Could not join this agency chat.' }); }
  });

  app.get('/api/chat/bootstrap', ...chatGuard, async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      const ctx = req.chatCtx;
      const [{ channels, totalUnread }, bansQ] = await Promise.all([
        computeChannelsForUser(pool, ctx),
        pool.query(
          `SELECT workspace_owner_id, user_id, muted_until, reason, created_by, created_at
           FROM agency_chat_bans
           WHERE workspace_owner_id = $1`,
          [ctx.workspaceOwnerId]
        ),
      ]);

      const now = Date.now();
      const activeBans = bansQ.rows
        .filter((b) => !b.muted_until || new Date(b.muted_until).getTime() > now)
        .map((b) => ({
          userId: b.user_id,
          mutedUntil: b.muted_until ? new Date(b.muted_until).toISOString() : null,
          reason: b.reason || '',
          createdBy: b.created_by || null,
          createdAt: b.created_at ? new Date(b.created_at).toISOString() : null,
        }));

      const selfBan = activeBans.find((b) => b.userId === ctx.userId) || null;

      return res.json({
        eligible: true,
        workspace: {
          ownerUserId: ctx.workspaceOwnerId,
          agencyName: ctx.workspaceName,
          ownerName: ctx.ownerName,
        },
        workspaceOptions: ctx.workspaceOptions || [],
        isOwnerWorkspace: ctx.isWorkspaceOwner,
        joinedAsUpline: Boolean(ctx.joinedAsUpline),
        me: {
          userId: ctx.userId,
          chatRole: ctx.chatRole,
          isWorkspaceOwner: ctx.isWorkspaceOwner,
          canModerate: ctx.canModerate,
          activeBan: selfBan,
        },
        channels,
        members: ctx.members.map((m) => ({
          ...m,
          isMuted: activeBans.some((b) => b.userId === m.id),
          mutedUntil: activeBans.find((b) => b.userId === m.id)?.mutedUntil || null,
        })),
        bans: ctx.canModerate ? activeBans : selfBan ? [selfBan] : [],
        totalUnread,
      });
    } catch (err) {
      console.error('[chat/bootstrap]', err.message);
      return res.status(500).json({ error: 'Could not load team chat.' });
    }
  });

  // Real-time Server-Sent Events stream (isolated per workspace + userId)
  app.get('/api/chat/stream', ...chatGuard, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const wsKey = req.chatCtx.workspaceOwnerId;
    const uid = req.chatCtx.userId;

    if (!workspaceStreams.has(wsKey)) workspaceStreams.set(wsKey, new Map());
    const wsMap = workspaceStreams.get(wsKey);
    if (!wsMap.has(uid)) wsMap.set(uid, new Set());
    wsMap.get(uid).add(res);

    writeSse(res, 'connected', {
      workspaceOwnerId: wsKey,
      userId: uid,
      ts: new Date().toISOString(),
    });

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, 25_000);

    const cleanup = () => {
      clearInterval(heartbeat);
      const curMap = workspaceStreams.get(wsKey);
      if (!curMap) return;
      const set = curMap.get(uid);
      if (set) {
        set.delete(res);
        if (set.size === 0) curMap.delete(uid);
      }
      if (curMap.size === 0) workspaceStreams.delete(wsKey);
    };

    req.on('close', cleanup);
    req.on('error', cleanup);
  });

  // Create channel / group chat / announcement channel (owners & moderators only)
  app.post('/api/chat/channels', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    if (!ctx.canModerate) {
      return res.status(403).json({ error: 'Only agency owners and moderators can create channels or groups.' });
    }
    try {
      await ensureWorkspaceDefaults(pool, ctx);
      const rawName = String(req.body?.name || '').trim().slice(0, MAX_CHANNEL_NAME);
      if (!rawName || rawName.length < 2) {
        return res.status(400).json({ error: 'Channel name must be at least 2 characters.' });
      }
      const description = String(req.body?.description || '').trim().slice(0, MAX_CHANNEL_DESC);
      const rawKind = String(req.body?.kind || 'channel').trim().toLowerCase();
      const kind = VALID_CHANNEL_KINDS.has(rawKind) && rawKind !== 'dm' ? rawKind : 'channel';
      const isPrivate = Boolean(req.body?.isPrivate);
      const isReadonly = kind === 'announcement' ? req.body?.isReadonly !== false : Boolean(req.body?.isReadonly);
      const slug = slugifyChannelName(rawName);
      const requestedMembers = Array.isArray(req.body?.memberIds) ? req.body.memberIds.map(String) : [];

      // Validate all requested members belong strictly to this agency workspace
      for (const mid of requestedMembers) {
        if (!ctx.memberIds.has(mid)) {
          return res.status(403).json({ error: 'Cannot add users outside your agency to a channel.' });
        }
      }

      const id = makeId('ch');
      const ins = await pool.query(
        `INSERT INTO agency_chat_channels (
           id, workspace_owner_id, slug, name, description, kind, is_private, is_readonly, created_by
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING *`,
        [id, ctx.workspaceOwnerId, slug, rawName, description, kind, isPrivate, isReadonly, ctx.userId]
      );

      // Creator always joins as owner/moderator
      const creatorRole = ctx.isWorkspaceOwner ? 'owner' : 'moderator';
      const initialMembers = new Set([ctx.userId, ...requestedMembers]);
      if (isPrivate) initialMembers.add(ctx.workspaceOwnerId);

      for (const mid of initialMembers) {
        const mRole = mid === ctx.workspaceOwnerId ? 'owner' : mid === ctx.userId ? creatorRole : 'member';
        await pool.query(
          `INSERT INTO agency_chat_members (channel_id, user_id, role, last_read_at)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (channel_id, user_id) DO NOTHING`,
          [id, mid, mRole]
        );
      }

      await logModeration(pool, ctx, {
        channelId: id,
        action: 'channel.created',
        reason: rawName,
        meta: { kind, isPrivate, isReadonly },
      });

      const channel = rowToChannel(ins.rows[0], {
        memberRow: { role: creatorRole, muted: false, last_read_at: new Date().toISOString() },
        memberIds: Array.from(initialMembers),
      });

      const audience = isPrivate ? Array.from(initialMembers) : Array.from(ctx.memberIds);
      pushToUsers(ctx.workspaceOwnerId, audience, 'channel.created', { channel });

      return res.status(201).json({ channel });
    } catch (err) {
      if (err?.code === '23505') {
        return res.status(409).json({ error: 'A channel with that name already exists in your agency.' });
      }
      console.error('[chat/channels POST]', err.message);
      return res.status(500).json({ error: 'Could not create channel.' });
    }
  });

  // Update channel settings or archive
  app.patch('/api/chat/channels/:channelId', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    const channelId = String(req.params.channelId || '').trim();
    try {
      const chQ = await pool.query(`SELECT * FROM agency_chat_channels WHERE id = $1 LIMIT 1`, [channelId]);
      const ch = chQ.rows[0];
      if (!ch || String(ch.workspace_owner_id) !== ctx.workspaceOwnerId) {
        return res.status(404).json({ error: 'Channel not found.' });
      }
      if (ch.kind === 'dm') {
        return res.status(400).json({ error: 'Direct messages cannot be edited.' });
      }
      const selfMember = await getMemberRow(pool, channelId, ctx.userId);
      if (!ctx.isWorkspaceOwner && selfMember?.role !== 'owner') {
        return res.status(403).json({ error: 'Only an agency owner or chat admin can change membership.' });
      }

      const nextName =
        req.body?.name !== undefined ? String(req.body.name).trim().slice(0, MAX_CHANNEL_NAME) : ch.name;
      const nextDesc =
        req.body?.description !== undefined
          ? String(req.body.description).trim().slice(0, MAX_CHANNEL_DESC)
          : ch.description;
      const nextPrivate =
        req.body?.isPrivate !== undefined ? Boolean(req.body.isPrivate) : Boolean(ch.is_private);
      const nextReadonly =
        req.body?.isReadonly !== undefined ? Boolean(req.body.isReadonly) : Boolean(ch.is_readonly);
      const archive = req.body?.archived;

      const upd = await pool.query(
        `UPDATE agency_chat_channels
         SET name = $1,
             slug = $2,
             description = $3,
             is_private = $4,
             is_readonly = $5,
             archived_at = CASE WHEN $6::boolean IS TRUE THEN COALESCE(archived_at, NOW())
                                WHEN $6::boolean IS FALSE THEN NULL
                                ELSE archived_at END,
             updated_at = NOW()
         WHERE id = $7 AND workspace_owner_id = $8
         RETURNING *`,
        [
          nextName || ch.name,
          slugifyChannelName(nextName || ch.name),
          nextDesc,
          nextPrivate,
          nextReadonly,
          typeof archive === 'boolean' ? archive : null,
          channelId,
          ctx.workspaceOwnerId,
        ]
      );

      if (typeof archive === 'boolean') {
        await logModeration(pool, ctx, {
          channelId,
          action: archive ? 'channel.archived' : 'channel.unarchived',
          reason: nextName || ch.name,
        });
      }

      const channel = rowToChannel(upd.rows[0], { memberRow: selfMember });
      const audience = await getAuthorizedAudienceIds(pool, ctx, upd.rows[0]);
      pushToUsers(ctx.workspaceOwnerId, audience, 'channel.updated', { channel });
      return res.json({ channel });
    } catch (err) {
      console.error('[chat/channels PATCH]', err.message);
      return res.status(500).json({ error: 'Could not update channel.' });
    }
  });

  // Add members to a group/private channel (strictly same agency)
  app.post('/api/chat/channels/:channelId/members', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    const channelId = String(req.params.channelId || '').trim();
    try {
      const chQ = await pool.query(`SELECT * FROM agency_chat_channels WHERE id = $1 LIMIT 1`, [channelId]);
      const ch = chQ.rows[0];
      if (!ch || String(ch.workspace_owner_id) !== ctx.workspaceOwnerId) {
        return res.status(404).json({ error: 'Channel not found.' });
      }
      if (ch.kind === 'dm') {
        return res.status(400).json({ error: 'Cannot add members to a 1:1 direct message.' });
      }
      const selfMember = await getMemberRow(pool, channelId, ctx.userId);
      if (!ctx.isWorkspaceOwner && selfMember?.role !== 'owner') {
        return res.status(403).json({ error: 'Only an agency owner or chat admin can change membership.' });
      }

      const userIds = Array.isArray(req.body?.userIds)
        ? req.body.userIds.map(String)
        : req.body?.userId
        ? [String(req.body.userId)]
        : [];
      if (userIds.length === 0) {
        return res.status(400).json({ error: 'Provide at least one member ID.' });
      }

      for (const uid of userIds) {
        if (!ctx.memberIds.has(uid)) {
          return res.status(403).json({ error: 'Cannot add users outside your agency.' });
        }
        await pool.query(
          `INSERT INTO agency_chat_members (channel_id, user_id, role, last_read_at)
           VALUES ($1, $2, 'member', NOW())
           ON CONFLICT (channel_id, user_id) DO NOTHING`,
          [channelId, uid]
        );
      }

      const audience = await getAuthorizedAudienceIds(pool, ctx, ch);
      pushToUsers(ctx.workspaceOwnerId, audience, 'channel.updated', { channelId, addedUserIds: userIds });
      return res.json({ ok: true, addedUserIds: userIds });
    } catch (err) {
      console.error('[chat/members POST]', err.message);
      return res.status(500).json({ error: 'Could not add members.' });
    }
  });

  // Remove member (or leave channel)
  app.delete('/api/chat/channels/:channelId/members/:userId', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    const channelId = String(req.params.channelId || '').trim();
    const targetId = String(req.params.userId || '').trim();
    try {
      const chQ = await pool.query(`SELECT * FROM agency_chat_channels WHERE id = $1 LIMIT 1`, [channelId]);
      const ch = chQ.rows[0];
      if (!ch || String(ch.workspace_owner_id) !== ctx.workspaceOwnerId) {
        return res.status(404).json({ error: 'Channel not found.' });
      }
      if (ch.kind === 'dm') {
        return res.status(400).json({ error: 'Cannot remove members from a direct message.' });
      }
      const selfMember = await getMemberRow(pool, channelId, ctx.userId);
      const isSelf = targetId === ctx.userId;
      if (!isSelf && !ctx.isWorkspaceOwner && selfMember?.role !== 'owner') {
        return res.status(403).json({ error: 'Only an agency owner or chat admin can change membership.' });
      }
      if (targetId === ctx.workspaceOwnerId && !isSelf) {
        return res.status(403).json({ error: 'Cannot remove the agency owner.' });
      }
      await pool.query(
        `DELETE FROM agency_chat_members WHERE channel_id = $1 AND user_id = $2`,
        [channelId, targetId]
      );
      if (!isSelf) {
        await logModeration(pool, ctx, {
          channelId,
          targetUserId: targetId,
          action: 'member.removed',
          reason: ch.name,
        });
      }
      const audience = await getAuthorizedAudienceIds(pool, ctx, ch);
      pushToUsers(ctx.workspaceOwnerId, [...audience, targetId], 'channel.updated', {
        channelId,
        removedUserId: targetId,
      });
      return res.json({ ok: true });
    } catch (err) {
      console.error('[chat/members DELETE]', err.message);
      return res.status(500).json({ error: 'Could not remove member.' });
    }
  });

  // Promote/demote channel moderator (workspace owner only)
  app.patch('/api/chat/channels/:channelId/members/:userId/role', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    if (!ctx.isWorkspaceOwner) {
      return res.status(403).json({ error: 'Only the agency owner can assign moderators.' });
    }
    const channelId = String(req.params.channelId || '').trim();
    const targetId = String(req.params.userId || '').trim();
    const nextRole = String(req.body?.role || 'member').trim().toLowerCase();
    if (!VALID_MEMBER_ROLES.has(nextRole) || nextRole === 'owner') {
      return res.status(400).json({ error: 'Role must be moderator or member.' });
    }
    if (!ctx.memberIds.has(targetId)) {
      return res.status(403).json({ error: 'User is not in your agency.' });
    }
    try {
      await pool.query(
        `INSERT INTO agency_chat_members (channel_id, user_id, role, last_read_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (channel_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
        [channelId, targetId, nextRole]
      );
      await logModeration(pool, ctx, {
        channelId,
        targetUserId: targetId,
        action: 'member.role_updated',
        reason: nextRole,
      });
      return res.json({ ok: true, userId: targetId, role: nextRole });
    } catch (err) {
      console.error('[chat/role PATCH]', err.message);
      return res.status(500).json({ error: 'Could not update member role.' });
    }
  });

  // Toggle personal channel mute preference
  app.patch('/api/chat/channels/:channelId/mute', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    const channelId = String(req.params.channelId || '').trim();
    const muted = Boolean(req.body?.muted);
    try {
      const chQ = await pool.query(`SELECT * FROM agency_chat_channels WHERE id = $1 LIMIT 1`, [channelId]);
      const access = await canAccessChannel(pool, ctx, chQ.rows[0]);
      if (!access.allowed) return res.status(access.status).json({ error: access.error });

      await pool.query(
        `INSERT INTO agency_chat_members (channel_id, user_id, role, muted, last_read_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (channel_id, user_id) DO UPDATE SET muted = EXCLUDED.muted`,
        [channelId, ctx.userId, ctx.isWorkspaceOwner ? 'owner' : 'member', muted]
      );
      return res.json({ ok: true, channelId, muted });
    } catch (err) {
      console.error('[chat/mute PATCH]', err.message);
      return res.status(500).json({ error: 'Could not update mute setting.' });
    }
  });

  // Open or reuse a 1:1 direct message with another member of the SAME agency
  app.post('/api/chat/dm', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    const targetUserId = String(req.body?.userId || '').trim();
    if (!targetUserId || targetUserId === ctx.userId) {
      return res.status(400).json({ error: 'Select a valid teammate to message.' });
    }
    if (!ctx.memberIds.has(targetUserId)) {
      return res.status(403).json({ error: 'You can only direct message members of your own agency.' });
    }
    try {
      await ensureWorkspaceDefaults(pool, ctx);
      const dmKey = makeDmKey(ctx.userId, targetUserId);
      const existingQ = await pool.query(
        `SELECT * FROM agency_chat_channels WHERE workspace_owner_id = $1 AND dm_key = $2 LIMIT 1`,
        [ctx.workspaceOwnerId, dmKey]
      );
      const peerUser = ctx.members.find((m) => m.id === targetUserId) || null;
      if (existingQ.rowCount > 0) {
        const ch = existingQ.rows[0];
        const selfMember = await getMemberRow(pool, ch.id, ctx.userId);
        return res.json({
          channel: rowToChannel(ch, {
            memberRow: selfMember,
            memberIds: [ctx.userId, targetUserId],
            peerUser,
          }),
        });
      }

      const id = makeId('dm');
      const ins = await pool.query(
        `INSERT INTO agency_chat_channels (
           id, workspace_owner_id, slug, name, description, kind, is_private, is_readonly, dm_key, created_by
         )
         VALUES ($1,$2,$3,$4,'','dm',TRUE,FALSE,$5,$6)
         RETURNING *`,
        [id, ctx.workspaceOwnerId, id, peerUser?.name || 'Direct Message', dmKey, ctx.userId]
      );

      for (const uid of [ctx.userId, targetUserId]) {
        await pool.query(
          `INSERT INTO agency_chat_members (channel_id, user_id, role, last_read_at)
           VALUES ($1, $2, 'member', NOW())
           ON CONFLICT (channel_id, user_id) DO NOTHING`,
          [id, uid]
        );
      }

      const selfChannel = rowToChannel(ins.rows[0], {
        memberRow: { role: 'member', muted: false, last_read_at: new Date().toISOString() },
        memberIds: [ctx.userId, targetUserId],
        peerUser,
      });
      const peerChannel = rowToChannel(ins.rows[0], {
        memberRow: { role: 'member', muted: false, last_read_at: null },
        memberIds: [ctx.userId, targetUserId],
        peerUser: ctx.members.find((m) => m.id === ctx.userId) || null,
      });
      pushToUsers(ctx.workspaceOwnerId, [targetUserId], 'channel.created', { channel: peerChannel });
      return res.status(201).json({ channel: selfChannel });
    } catch (err) {
      console.error('[chat/dm POST]', err.message);
      return res.status(500).json({ error: 'Could not start direct message.' });
    }
  });

  // List messages in a channel (cursor pagination + optional pinnedOnly / search query)
  app.get('/api/chat/channels/:channelId/messages', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    const channelId = String(req.params.channelId || '').trim();
    try {
      res.set('Cache-Control', 'no-store');
      const chQ = await pool.query(`SELECT * FROM agency_chat_channels WHERE id = $1 LIMIT 1`, [channelId]);
      const access = await canAccessChannel(pool, ctx, chQ.rows[0]);
      if (!access.allowed) return res.status(access.status).json({ error: access.error });

      const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50));
      const before = String(req.query.before || '').trim();
      const pinnedOnly = String(req.query.pinnedOnly || '') === '1';
      const search = String(req.query.q || '').trim().toLowerCase();

      const params = [channelId, ctx.workspaceOwnerId];
      const where = ['channel_id = $1', 'workspace_owner_id = $2', 'deleted_at IS NULL'];
      if (before) {
        params.push(before);
        where.push(`created_at < $${params.length}::timestamptz`);
      }
      if (pinnedOnly) {
        where.push('is_pinned = TRUE');
      }

      const q = await pool.query(
        `SELECT * FROM agency_chat_messages
         WHERE ${where.join(' AND ')}
         ORDER BY created_at DESC
         LIMIT $${params.length + 1}`,
        [...params, search ? 200 : limit + 1]
      );

      let rows = q.rows;
      if (search) {
        rows = rows.filter(
          (r) =>
            String(r.body || '').toLowerCase().includes(search) ||
            String(r.sender_name || '').toLowerCase().includes(search)
        );
      }

      const hasMore = !search && rows.length > limit;
      const sliced = rows.slice(0, limit).reverse();
      return res.json({
        messages: sliced.map(rowToMessage),
        hasMore,
      });
    } catch (err) {
      console.error('[chat/messages GET]', err.message);
      return res.status(500).json({ error: 'Could not load messages.' });
    }
  });

  // Send a message
  app.post('/api/chat/channels/:channelId/messages', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    const channelId = String(req.params.channelId || '').trim();
    if (!checkRateLimit(sendRateMap, ctx.userId, 30, 60_000)) {
      return res.status(429).json({ error: 'You are sending messages too fast. Please wait a moment.' });
    }

    try {
      const chQ = await pool.query(`SELECT * FROM agency_chat_channels WHERE id = $1 LIMIT 1`, [channelId]);
      const ch = chQ.rows[0];
      const access = await canAccessChannel(pool, ctx, ch);
      if (!access.allowed) return res.status(access.status).json({ error: access.error });
      if (ch.archived_at) {
        return res.status(400).json({ error: 'This channel is archived.' });
      }

      // Check active agency-wide mute/timeout
      const ban = await getActiveBan(pool, ctx.workspaceOwnerId, ctx.userId);
      if (ban && !ctx.isWorkspaceOwner) {
        const untilMsg = ban.mutedUntil
          ? ` until ${new Date(ban.mutedUntil).toLocaleString()}`
          : '';
        return res.status(403).json({
          error: `You are currently muted in agency chat${untilMsg}.${ban.reason ? ` Reason: ${ban.reason}` : ''}`,
        });
      }

      // Enforce read-only announcement channels
      if (ch.is_readonly && !(await isChannelModerator(ctx, access.memberRow))) {
        return res.status(403).json({ error: 'Only agency owners and moderators can post in this channel.' });
      }

      const body = sanitizeMessageBody(req.body?.body);
      if (!body) {
        return res.status(400).json({ error: 'Message cannot be empty.' });
      }

      let parentId = req.body?.parentId ? String(req.body.parentId).trim() : null;
      let parentSenderId = null;
      if (parentId) {
        const pQ = await pool.query(
          `SELECT id, sender_id FROM agency_chat_messages WHERE id = $1 AND channel_id = $2 AND deleted_at IS NULL LIMIT 1`,
          [parentId, channelId]
        );
        if (pQ.rowCount === 0) {
          parentId = null;
        } else {
          parentSenderId = pQ.rows[0].sender_id || null;
        }
      }

      const senderProfile = ctx.members.find((m) => m.id === ctx.userId);
      const senderName = senderProfile?.name || req.user.name || 'Member';
      const senderRole = ctx.isWorkspaceOwner
        ? 'owner'
        : (await isChannelModerator(ctx, access.memberRow))
        ? 'moderator'
        : 'member';

      const id = makeId('msg');
      const ins = await pool.query(
        `INSERT INTO agency_chat_messages (
           id, channel_id, workspace_owner_id, sender_id, sender_name, sender_role, parent_id, body
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING *`,
        [id, channelId, ctx.workspaceOwnerId, ctx.userId, senderName, senderRole, parentId, body]
      );

      await pool.query(
        `UPDATE agency_chat_channels SET last_message_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [channelId]
      );

      // Sender has implicitly read up to their own message
      await pool.query(
        `INSERT INTO agency_chat_members (channel_id, user_id, role, last_read_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (channel_id, user_id) DO UPDATE SET last_read_at = NOW()`,
        [channelId, ctx.userId, ctx.isWorkspaceOwner ? 'owner' : access.memberRow?.role || 'member']
      );

      const message = rowToMessage(ins.rows[0]);
      const audience = await getAuthorizedAudienceIds(pool, ctx, ch);
      pushToUsers(ctx.workspaceOwnerId, audience, 'message.created', { channelId, message });

      // Fire notifications asynchronously (DMs, @mentions, replies, announcements, and regular agency chat messages)
      const directNotifySet = new Set();
      const regularMemberSet = new Set();
      const snippet = body.length > 140 ? `${body.slice(0, 140)}…` : body;
      const isMod = await isChannelModerator(ctx, access.memberRow);

      if (ch.kind === 'dm') {
        for (const uid of audience) {
          if (uid !== ctx.userId) directNotifySet.add(uid);
        }
      } else if (ch.kind === 'announcement' && isMod) {
        for (const uid of audience) {
          if (uid !== ctx.userId) directNotifySet.add(uid);
        }
      } else {
        const mentioned = extractMentionedUserIds(
          body,
          ctx.members.filter((m) => audience.includes(m.id)),
          ctx.userId,
          isMod
        );
        for (const uid of mentioned) directNotifySet.add(uid);
        if (parentSenderId && String(parentSenderId) !== ctx.userId && audience.includes(String(parentSenderId))) {
          directNotifySet.add(String(parentSenderId));
        }
        // Regular agency chat messages notify other authorized members who haven't muted this channel
        for (const uid of audience) {
          if (uid !== ctx.userId && !directNotifySet.has(uid)) {
            regularMemberSet.add(uid);
          }
        }
      }

      if (directNotifySet.size > 0 || regularMemberSet.size > 0) {
        // Respect per-channel mute for non-DM notifications
        const mutedQ = await safeQuery(
          pool,
          `SELECT user_id FROM agency_chat_members WHERE channel_id = $1 AND muted = TRUE`,
          [channelId]
        );
        const mutedUsers = new Set(mutedQ.rows.map((r) => String(r.user_id)));

        const directTitle =
          ch.kind === 'dm'
            ? `Direct message from ${senderName}`
            : ch.kind === 'announcement'
            ? `Announcement in #${ch.name}`
            : `${senderName} mentioned you in #${ch.name}`;

        for (const uid of directNotifySet) {
          if (ch.kind !== 'dm' && mutedUsers.has(uid)) continue;
          void createNotification(pool, {
            userId: uid,
            category: 'chat',
            eventType: ch.kind === 'dm' ? 'chat.dm' : ch.kind === 'announcement' ? 'chat.announcement' : 'chat.mention',
            title: directTitle,
            body: snippet,
            deepLinkTab: 'chat',
            deepLinkEntityType: 'channel',
            deepLinkEntityId: channelId,
            severity: ch.kind === 'announcement' ? 'warning' : 'info',
            dedupeKey: `chat:${id}:${uid}`,
            meta: { channelId, messageId: id, senderId: ctx.userId, channelKind: ch.kind, channelName: ch.name },
          }).catch(() => {});
        }

        if (regularMemberSet.size > 0) {
          // Check chat_all_messages preference per recipient (defaults to TRUE when column/row absent)
          const prefDisabledQ = await safeQuery(
            pool,
            `SELECT user_id FROM notification_preferences
             WHERE user_id = ANY($1::text[]) AND chat_all_messages = FALSE`,
            [Array.from(regularMemberSet)]
          );
          const optedOutUsers = new Set((prefDisabledQ.rows || []).map((r) => String(r.user_id)));
          const regularTitle = `${senderName} in #${ch.name}`;

          for (const uid of regularMemberSet) {
            if (mutedUsers.has(uid) || optedOutUsers.has(uid)) continue;
            void createNotification(pool, {
              userId: uid,
              category: 'chat',
              eventType: 'chat.message',
              title: regularTitle,
              body: snippet,
              deepLinkTab: 'chat',
              deepLinkEntityType: 'channel',
              deepLinkEntityId: channelId,
              severity: 'info',
              dedupeKey: `chat:${id}:${uid}`,
              meta: { channelId, messageId: id, senderId: ctx.userId, channelKind: ch.kind, channelName: ch.name },
            }).catch(() => {});
          }
        }
      }

      return res.status(201).json({ message });
    } catch (err) {
      console.error('[chat/messages POST]', err.message);
      return res.status(500).json({ error: 'Could not send message.' });
    }
  });

  // Edit own message
  app.patch('/api/chat/messages/:messageId', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    const messageId = String(req.params.messageId || '').trim();
    const body = sanitizeMessageBody(req.body?.body);
    if (!body) return res.status(400).json({ error: 'Message cannot be empty.' });
    try {
      const mQ = await pool.query(
        `SELECT * FROM agency_chat_messages WHERE id = $1 AND workspace_owner_id = $2 AND deleted_at IS NULL LIMIT 1`,
        [messageId, ctx.workspaceOwnerId]
      );
      const msg = mQ.rows[0];
      if (!msg) return res.status(404).json({ error: 'Message not found.' });
      if (String(msg.sender_id) !== ctx.userId) {
        return res.status(403).json({ error: 'You can only edit your own messages.' });
      }
      const upd = await pool.query(
        `UPDATE agency_chat_messages SET body = $1, edited_at = NOW() WHERE id = $2 RETURNING *`,
        [body, messageId]
      );
      const message = rowToMessage(upd.rows[0]);
      const chQ = await pool.query(`SELECT * FROM agency_chat_channels WHERE id = $1 LIMIT 1`, [msg.channel_id]);
      if (chQ.rowCount > 0) {
        const audience = await getAuthorizedAudienceIds(pool, ctx, chQ.rows[0]);
        pushToUsers(ctx.workspaceOwnerId, audience, 'message.updated', {
          channelId: msg.channel_id,
          message,
        });
      }
      return res.json({ message });
    } catch (err) {
      console.error('[chat/messages PATCH]', err.message);
      return res.status(500).json({ error: 'Could not edit message.' });
    }
  });

  // Delete message (author or owner/moderator)
  app.delete('/api/chat/messages/:messageId', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    const messageId = String(req.params.messageId || '').trim();
    try {
      const mQ = await pool.query(
        `SELECT * FROM agency_chat_messages WHERE id = $1 AND workspace_owner_id = $2 AND deleted_at IS NULL LIMIT 1`,
        [messageId, ctx.workspaceOwnerId]
      );
      const msg = mQ.rows[0];
      if (!msg) return res.status(404).json({ error: 'Message not found.' });

      const isSelf = String(msg.sender_id) === ctx.userId;
      const chQ = await pool.query(`SELECT * FROM agency_chat_channels WHERE id = $1 LIMIT 1`, [msg.channel_id]);
      const ch = chQ.rows[0];
      const selfMember = ch ? await getMemberRow(pool, ch.id, ctx.userId) : null;
      const isMod = await isChannelModerator(ctx, selfMember);

      if (!isSelf && !isMod) {
        return res.status(403).json({ error: 'You do not have permission to delete this message.' });
      }
      if (!isSelf && ch?.kind === 'dm') {
        return res.status(403).json({ error: 'Moderators cannot delete private direct messages.' });
      }

      await pool.query(
        `UPDATE agency_chat_messages SET deleted_at = NOW(), deleted_by = $1, is_pinned = FALSE WHERE id = $2`,
        [ctx.userId, messageId]
      );

      if (!isSelf) {
        await logModeration(pool, ctx, {
          channelId: msg.channel_id,
          targetUserId: msg.sender_id,
          targetMessageId: messageId,
          action: 'message.deleted',
          reason: String(req.body?.reason || 'Removed by moderator').slice(0, 200),
          meta: { originalSnippet: String(msg.body || '').slice(0, 140) },
        });
      }

      if (ch) {
        const audience = await getAuthorizedAudienceIds(pool, ctx, ch);
        pushToUsers(ctx.workspaceOwnerId, audience, 'message.deleted', {
          channelId: msg.channel_id,
          messageId,
          deletedBy: ctx.userId,
        });
      }
      return res.json({ ok: true, messageId });
    } catch (err) {
      console.error('[chat/messages DELETE]', err.message);
      return res.status(500).json({ error: 'Could not delete message.' });
    }
  });

  // Pin / unpin message (owner or moderator)
  app.post('/api/chat/messages/:messageId/pin', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    const messageId = String(req.params.messageId || '').trim();
    try {
      const mQ = await pool.query(
        `SELECT * FROM agency_chat_messages WHERE id = $1 AND workspace_owner_id = $2 AND deleted_at IS NULL LIMIT 1`,
        [messageId, ctx.workspaceOwnerId]
      );
      const msg = mQ.rows[0];
      if (!msg) return res.status(404).json({ error: 'Message not found.' });
      const chQ = await pool.query(`SELECT * FROM agency_chat_channels WHERE id = $1 LIMIT 1`, [msg.channel_id]);
      const ch = chQ.rows[0];
      const access = await canAccessChannel(pool, ctx, ch);
      if (!access.allowed) return res.status(access.status).json({ error: access.error });
      if (ch.kind !== 'dm' && !(await isChannelModerator(ctx, access.memberRow))) {
        return res.status(403).json({ error: 'Moderator permissions required to pin messages.' });
      }

      const nextPinned = req.body?.pinned !== undefined ? Boolean(req.body.pinned) : !msg.is_pinned;
      const upd = await pool.query(
        `UPDATE agency_chat_messages
         SET is_pinned = $1,
             pinned_by = CASE WHEN $1 THEN $2 ELSE NULL END,
             pinned_at = CASE WHEN $1 THEN NOW() ELSE NULL END
         WHERE id = $3
         RETURNING *`,
        [nextPinned, ctx.userId, messageId]
      );
      const message = rowToMessage(upd.rows[0]);
      const audience = await getAuthorizedAudienceIds(pool, ctx, ch);
      pushToUsers(ctx.workspaceOwnerId, audience, 'message.pinned', {
        channelId: msg.channel_id,
        message,
      });
      await logModeration(pool, ctx, {
        channelId: msg.channel_id,
        targetMessageId: messageId,
        action: nextPinned ? 'message.pinned' : 'message.unpinned',
      });
      return res.json({ message });
    } catch (err) {
      console.error('[chat/pin POST]', err.message);
      return res.status(500).json({ error: 'Could not update pin.' });
    }
  });

  // Toggle emoji reaction
  app.post('/api/chat/messages/:messageId/reactions', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    const messageId = String(req.params.messageId || '').trim();
    const emoji = String(req.body?.emoji || '').trim();
    if (!ALLOWED_REACTIONS.has(emoji)) {
      return res.status(400).json({ error: 'Unsupported reaction emoji.' });
    }
    try {
      const mQ = await pool.query(
        `SELECT * FROM agency_chat_messages WHERE id = $1 AND workspace_owner_id = $2 AND deleted_at IS NULL LIMIT 1`,
        [messageId, ctx.workspaceOwnerId]
      );
      const msg = mQ.rows[0];
      if (!msg) return res.status(404).json({ error: 'Message not found.' });
      const chQ = await pool.query(`SELECT * FROM agency_chat_channels WHERE id = $1 LIMIT 1`, [msg.channel_id]);
      const ch = chQ.rows[0];
      const access = await canAccessChannel(pool, ctx, ch);
      if (!access.allowed) return res.status(access.status).json({ error: access.error });

      const current =
        msg.reactions_json && typeof msg.reactions_json === 'object' ? { ...msg.reactions_json } : {};
      const list = Array.isArray(current[emoji]) ? [...current[emoji]] : [];
      const idx = list.indexOf(ctx.userId);
      if (idx >= 0) {
        list.splice(idx, 1);
      } else {
        list.push(ctx.userId);
      }
      if (list.length === 0) delete current[emoji];
      else current[emoji] = list;

      const upd = await pool.query(
        `UPDATE agency_chat_messages SET reactions_json = $1::jsonb WHERE id = $2 RETURNING *`,
        [JSON.stringify(current), messageId]
      );
      const message = rowToMessage(upd.rows[0]);
      const audience = await getAuthorizedAudienceIds(pool, ctx, ch);
      pushToUsers(ctx.workspaceOwnerId, audience, 'message.reaction', {
        channelId: msg.channel_id,
        messageId,
        reactions: message.reactions,
      });
      return res.json({ messageId, reactions: message.reactions });
    } catch (err) {
      console.error('[chat/reactions POST]', err.message);
      return res.status(500).json({ error: 'Could not update reaction.' });
    }
  });

  // Report a message to agency owner / moderators
  app.post('/api/chat/messages/:messageId/report', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    const messageId = String(req.params.messageId || '').trim();
    const reason = String(req.body?.reason || 'Flagged by team member').trim().slice(0, 300);
    try {
      const mQ = await pool.query(
        `SELECT * FROM agency_chat_messages WHERE id = $1 AND workspace_owner_id = $2 AND deleted_at IS NULL LIMIT 1`,
        [messageId, ctx.workspaceOwnerId]
      );
      const msg = mQ.rows[0];
      if (!msg) return res.status(404).json({ error: 'Message not found.' });
      const chQ = await pool.query(`SELECT * FROM agency_chat_channels WHERE id = $1 LIMIT 1`, [msg.channel_id]);
      const access = await canAccessChannel(pool, ctx, chQ.rows[0]);
      if (!access.allowed) return res.status(access.status).json({ error: access.error });

      await logModeration(pool, ctx, {
        channelId: msg.channel_id,
        targetUserId: msg.sender_id,
        targetMessageId: messageId,
        action: 'message.reported',
        reason,
        meta: { snippet: String(msg.body || '').slice(0, 140), senderName: msg.sender_name },
      });

      if (ctx.workspaceOwnerId !== ctx.userId) {
        void createNotification(pool, {
          userId: ctx.workspaceOwnerId,
          category: 'chat',
          eventType: 'chat.report',
          title: `Message reported in #${chQ.rows[0].name}`,
          body: `${reason} — "${String(msg.body || '').slice(0, 100)}"`,
          deepLinkTab: 'chat',
          deepLinkEntityType: 'channel',
          deepLinkEntityId: msg.channel_id,
          severity: 'warning',
        }).catch(() => {});
      }

      return res.json({ ok: true });
    } catch (err) {
      console.error('[chat/report POST]', err.message);
      return res.status(500).json({ error: 'Could not submit report.' });
    }
  });

  // Mark channel read
  app.post('/api/chat/channels/:channelId/read', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    const channelId = String(req.params.channelId || '').trim();
    try {
      const chQ = await pool.query(`SELECT * FROM agency_chat_channels WHERE id = $1 LIMIT 1`, [channelId]);
      const access = await canAccessChannel(pool, ctx, chQ.rows[0]);
      if (!access.allowed) return res.status(access.status).json({ error: access.error });
      await pool.query(
        `INSERT INTO agency_chat_members (channel_id, user_id, role, last_read_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (channel_id, user_id) DO UPDATE SET last_read_at = NOW()`,
        [channelId, ctx.userId, ctx.isWorkspaceOwner ? 'owner' : access.memberRow?.role || 'member']
      );
      return res.json({ ok: true, channelId });
    } catch (err) {
      console.error('[chat/read POST]', err.message);
      return res.status(500).json({ error: 'Could not mark channel read.' });
    }
  });

  // Ephemeral typing indicator
  app.post('/api/chat/channels/:channelId/typing', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    const channelId = String(req.params.channelId || '').trim();
    const rateKey = `${ctx.userId}:${channelId}`;
    const last = typingRateMap.get(rateKey) || 0;
    if (Date.now() - last < 1800) {
      return res.json({ ok: true, throttled: true });
    }
    typingRateMap.set(rateKey, Date.now());
    try {
      const chQ = await pool.query(`SELECT * FROM agency_chat_channels WHERE id = $1 LIMIT 1`, [channelId]);
      const ch = chQ.rows[0];
      const access = await canAccessChannel(pool, ctx, ch);
      if (!access.allowed) return res.status(access.status).json({ error: access.error });
      const audience = (await getAuthorizedAudienceIds(pool, ctx, ch)).filter((id) => id !== ctx.userId);
      const name = ctx.members.find((m) => m.id === ctx.userId)?.name || 'Member';
      pushToUsers(ctx.workspaceOwnerId, audience, 'typing', {
        channelId,
        userId: ctx.userId,
        name,
        ts: Date.now(),
      });
      return res.json({ ok: true });
    } catch {
      return res.json({ ok: false });
    }
  });

  // Cross-channel search strictly scoped to accessible channels in this agency
  app.get('/api/chat/search', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    const qStr = String(req.query.q || '').trim().toLowerCase();
    if (qStr.length < 2) {
      return res.json({ results: [] });
    }
    try {
      const { channels } = await computeChannelsForUser(pool, ctx);
      const allowedIds = new Set(channels.map((c) => c.id));
      const chById = new Map(channels.map((c) => [c.id, c]));
      const msgQ = await pool.query(
        `SELECT * FROM agency_chat_messages
         WHERE workspace_owner_id = $1 AND deleted_at IS NULL
         ORDER BY created_at DESC
         LIMIT 500`,
        [ctx.workspaceOwnerId]
      );
      const results = msgQ.rows
        .filter((m) => {
          if (!allowedIds.has(m.channel_id)) return false;
          return (
            String(m.body || '').toLowerCase().includes(qStr) ||
            String(m.sender_name || '').toLowerCase().includes(qStr)
          );
        })
        .slice(0, 40)
        .map((m) => ({
          ...rowToMessage(m),
          channelName: chById.get(m.channel_id)?.name || 'channel',
          channelKind: chById.get(m.channel_id)?.kind || 'channel',
        }));
      return res.json({ results });
    } catch (err) {
      console.error('[chat/search GET]', err.message);
      return res.status(500).json({ error: 'Search failed.' });
    }
  });

  // Moderation audit log (owners & moderators)
  app.get('/api/chat/moderation/log', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    if (!ctx.canModerate) {
      return res.status(403).json({ error: 'Moderator permissions required.' });
    }
    try {
      const q = await pool.query(
        `SELECT * FROM agency_chat_moderation_log
         WHERE workspace_owner_id = $1
         ORDER BY created_at DESC
         LIMIT 100`,
        [ctx.workspaceOwnerId]
      );
      return res.json({
        entries: q.rows.map((r) => ({
          id: r.id,
          channelId: r.channel_id || null,
          actorId: r.actor_id || null,
          actorName: r.actor_name || '',
          targetUserId: r.target_user_id || null,
          targetMessageId: r.target_message_id || null,
          action: r.action,
          reason: r.reason || '',
          meta: r.meta_json || {},
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
        })),
      });
    } catch (err) {
      console.error('[chat/modlog GET]', err.message);
      return res.status(500).json({ error: 'Could not load moderation log.' });
    }
  });

  // Mute / timeout a member in this agency workspace
  app.post('/api/chat/moderation/mute', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    if (!ctx.canModerate) {
      return res.status(403).json({ error: 'Moderator permissions required.' });
    }
    const targetUserId = String(req.body?.userId || '').trim();
    const durationMinutes = Number(req.body?.durationMinutes);
    const reason = String(req.body?.reason || '').trim().slice(0, 300);

    if (!targetUserId || !ctx.memberIds.has(targetUserId)) {
      return res.status(403).json({ error: 'User is not a member of your agency.' });
    }
    if (targetUserId === ctx.workspaceOwnerId) {
      return res.status(403).json({ error: 'Cannot mute the agency owner.' });
    }

    const mutedUntil =
      Number.isFinite(durationMinutes) && durationMinutes > 0
        ? new Date(Date.now() + Math.min(durationMinutes, 60 * 24 * 365) * 60_000).toISOString()
        : null;

    try {
      await pool.query(
        `INSERT INTO agency_chat_bans (workspace_owner_id, user_id, muted_until, reason, created_by)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (workspace_owner_id, user_id)
         DO UPDATE SET muted_until = EXCLUDED.muted_until, reason = EXCLUDED.reason, created_by = EXCLUDED.created_by, created_at = NOW()`,
        [ctx.workspaceOwnerId, targetUserId, mutedUntil, reason, ctx.userId]
      );
      await logModeration(pool, ctx, {
        targetUserId,
        action: 'member.muted',
        reason,
        meta: { mutedUntil, durationMinutes: Number.isFinite(durationMinutes) ? durationMinutes : null },
      });
      pushToUsers(ctx.workspaceOwnerId, Array.from(ctx.memberIds), 'moderation', {
        type: 'member.muted',
        userId: targetUserId,
        mutedUntil,
        reason,
      });
      void createNotification(pool, {
        userId: targetUserId,
        category: 'chat',
        eventType: 'chat.muted',
        title: 'You were muted in Agency Chat',
        body: mutedUntil
          ? `Until ${new Date(mutedUntil).toLocaleString()}${reason ? ` · ${reason}` : ''}`
          : reason || 'Contact your agency owner for details.',
        deepLinkTab: 'chat',
        severity: 'warning',
      }).catch(() => {});
      return res.json({ ok: true, userId: targetUserId, mutedUntil, reason });
    } catch (err) {
      console.error('[chat/moderation/mute POST]', err.message);
      return res.status(500).json({ error: 'Could not mute member.' });
    }
  });

  // Unmute a member
  app.delete('/api/chat/moderation/mute/:userId', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    if (!ctx.canModerate) {
      return res.status(403).json({ error: 'Moderator permissions required.' });
    }
    const targetUserId = String(req.params.userId || '').trim();
    if (!ctx.memberIds.has(targetUserId)) {
      return res.status(403).json({ error: 'User is not a member of your agency.' });
    }
    try {
      await pool.query(
        `DELETE FROM agency_chat_bans WHERE workspace_owner_id = $1 AND user_id = $2`,
        [ctx.workspaceOwnerId, targetUserId]
      );
      await logModeration(pool, ctx, {
        targetUserId,
        action: 'member.unmuted',
      });
      pushToUsers(ctx.workspaceOwnerId, Array.from(ctx.memberIds), 'moderation', {
        type: 'member.unmuted',
        userId: targetUserId,
      });
      return res.json({ ok: true, userId: targetUserId });
    } catch (err) {
      console.error('[chat/moderation/mute DELETE]', err.message);
      return res.status(500).json({ error: 'Could not unmute member.' });
    }
  });

  // Read workspace deal card & privacy settings (all eligible members see what policy applies)
  app.get('/api/chat/settings', ...chatGuard, async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      const ctx = req.chatCtx;
      await ensureWorkspaceDefaults(pool, ctx);
      const settings = await getWorkspaceChatSettings(pool, ctx.workspaceOwnerId);
      const resolvedChannel = await resolveDealChannel(pool, ctx.workspaceOwnerId, settings);
      return res.json({
        settings,
        resolvedChannelId: resolvedChannel?.id || null,
        resolvedChannelName: resolvedChannel?.name || null,
        canEdit: Boolean(ctx.canModerate),
      });
    } catch (err) {
      console.error('[chat/settings GET]', err.message);
      return res.status(500).json({ error: 'Could not load chat settings.' });
    }
  });

  // Update workspace deal card & privacy settings (owners & moderators only)
  app.patch('/api/chat/settings', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    if (!ctx.canModerate) {
      return res.status(403).json({
        error: 'Only agency owners and moderators can update deal card and privacy settings.',
      });
    }
    try {
      await ensureWorkspaceDefaults(pool, ctx);
      const current = await getWorkspaceChatSettings(pool, ctx.workspaceOwnerId);
      const patch = req.body?.settings && typeof req.body.settings === 'object' ? req.body.settings : req.body || {};
      const next = sanitizeChatSettings(patch, current);

      // Strictly enforce that any chosen dealCardChannelId belongs to THIS agency workspace and is not a DM
      if (next.dealCardChannelId) {
        const chQ = await pool.query(
          `SELECT id, workspace_owner_id, kind, archived_at
           FROM agency_chat_channels
           WHERE id = $1 AND workspace_owner_id = $2 AND archived_at IS NULL AND kind <> 'dm'
           LIMIT 1`,
          [next.dealCardChannelId, ctx.workspaceOwnerId]
        );
        if (chQ.rowCount === 0) {
          return res.status(400).json({ error: 'Selected destination channel was not found in your agency.' });
        }
      }

      await pool.query(
        `UPDATE agency_chat_workspaces
         SET settings_json = $1::jsonb, updated_at = NOW()
         WHERE owner_user_id = $2`,
        [JSON.stringify(next), ctx.workspaceOwnerId]
      );

      await logModeration(pool, ctx, {
        channelId: next.dealCardChannelId,
        action: 'settings.updated',
        reason: `Deal cards ${next.dealCardsEnabled ? 'enabled' : 'disabled'} · First name: ${next.includeClientFirstName ? 'on' : 'off'}`,
        meta: next,
      });

      const resolvedChannel = await resolveDealChannel(pool, ctx.workspaceOwnerId, next);
      pushToUsers(ctx.workspaceOwnerId, Array.from(ctx.memberIds), 'settings.updated', {
        settings: next,
        resolvedChannelId: resolvedChannel?.id || null,
        resolvedChannelName: resolvedChannel?.name || null,
      });

      return res.json({
        settings: next,
        resolvedChannelId: resolvedChannel?.id || null,
        resolvedChannelName: resolvedChannel?.name || null,
        canEdit: true,
      });
    } catch (err) {
      console.error('[chat/settings PATCH]', err.message);
      return res.status(500).json({ error: 'Could not save chat settings.' });
    }
  });

  // Manually share a policy deal card from the CRM into the caller's own agency chat
  app.post('/api/chat/deal-card', ...chatGuard, async (req, res) => {
    const ctx = req.chatCtx;
    try {
      const clientId = String(req.body?.clientId || '').trim();
      const targetChannelId = req.body?.channelId ? String(req.body.channelId).trim() : null;

      let clientData = null;
      let policyOwnerId = ctx.userId;

      if (clientId) {
        const cQ = await pool.query(`SELECT id, owner_id, data FROM clients WHERE id = $1 LIMIT 1`, [clientId]);
        if (cQ.rowCount === 0) {
          return res.status(404).json({ error: 'Client not found.' });
        }
        const rowOwnerId = String(cQ.rows[0].owner_id);
        if (rowOwnerId !== ctx.userId && !ctx.memberIds.has(rowOwnerId)) {
          return res.status(403).json({ error: 'Not authorized to share this client policy.' });
        }
        if (rowOwnerId !== ctx.userId && !ctx.canModerate) {
          return res.status(403).json({ error: 'You can only share your own issued policies.' });
        }
        clientData = cQ.rows[0].data || {};
        policyOwnerId = rowOwnerId;
      } else {
        const raw = req.body?.policy && typeof req.body.policy === 'object' ? req.body.policy : req.body || {};
        clientData = {
          state: raw.state,
          coverageAmount: raw.coverageAmount,
          policy: {
            carrierId: raw.carrierId || raw.carrier,
            productName: raw.productName || raw.product,
            monthlyPremium: raw.monthlyPremium,
            coverageAmount: raw.coverageAmount,
            status: 'issued',
          },
        };
      }

      if (targetChannelId) {
        const chQ = await pool.query(`SELECT * FROM agency_chat_channels WHERE id = $1 LIMIT 1`, [targetChannelId]);
        const access = await canAccessChannel(pool, ctx, chQ.rows[0]);
        if (!access.allowed) return res.status(access.status).json({ error: access.error });
        if (chQ.rows[0].kind === 'dm') {
          return res.status(400).json({ error: 'Choose an agency channel rather than a DM.' });
        }
      }

      const result = await publishPolicyIssuedDealCard(pool, {
        clientId: clientId || null,
        ownerId: policyOwnerId,
        client: clientData,
        source: 'crm_manual',
        targetChannelId,
        dedupeKey: null,
      });

      if (!result.posted) {
        return res.status(400).json({ error: 'Could not share deal card to agency chat.', reason: result.reason });
      }
      return res.status(201).json({
        ok: true,
        message: result.message,
        channelId: result.channelId,
        channelName: result.channelName,
      });
    } catch (err) {
      console.error('[chat/deal-card POST]', err.message);
      return res.status(500).json({ error: 'Could not share deal card.' });
    }
  });
}

export async function publishPolicyIssuedDealCard(pool, options) {
  return publishPolicyDealCard(pool, {
    ...options,
    resolveChatContext,
    ensureWorkspaceDefaults,
    getAuthorizedAudienceIds,
    pushToUsers,
    rowToMessage,
    createNotification,
  });
}

export { DEFAULT_CHAT_SETTINGS };
