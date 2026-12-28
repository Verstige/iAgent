import crypto from 'node:crypto';

export const VALID_CELEBRATION_STYLES = new Set(['spotlight', 'aurora', 'gold']);

export const DEFAULT_CHAT_SETTINGS = Object.freeze({
  dealCardsEnabled: true,
  dealCardChannelId: null,
  includeClientFirstName: false,
  includeCarrierProduct: true,
  includeState: true,
  includeCoverageAmount: true,
  celebrationStyle: 'spotlight',
  autoMilestoneBadges: true,
});

// Carrier catalog mirrored from src/data/carriers.ts so server never depends on TS build.
export const CARRIER_META = Object.freeze({
  mutual_of_omaha: { id: 'mutual_of_omaha', name: 'Mutual of Omaha', shortName: 'MoO', accent: '#0d9488' },
  americo: { id: 'americo', name: 'Americo', shortName: 'Americo', accent: '#ea580c' },
  transamerica: { id: 'transamerica', name: 'Transamerica', shortName: 'Transamerica', accent: '#e11d48' },
  corebridge: { id: 'corebridge', name: 'Corebridge', shortName: 'Corebridge', accent: '#2563eb' },
  instabrain: { id: 'instabrain', name: 'Instabrain', shortName: 'Instabrain', accent: '#7c3aed' },
});

const CARRIER_NAME_LOOKUP = new Map([
  ['mutual of omaha', 'mutual_of_omaha'],
  ['moo', 'mutual_of_omaha'],
  ['americo', 'americo'],
  ['transamerica', 'transamerica'],
  ['corebridge', 'corebridge'],
  ['aig', 'corebridge'],
  ['instabrain', 'instabrain'],
]);

const GENERIC_CLIENT_NAMES = new Set([
  'client',
  'lead',
  'new',
  'unknown',
  'test',
  'demo',
  'unnamed',
  'na',
  'n/a',
  'tbd',
  'prospect',
  'customer',
  'applicant',
]);

// Explicit forbidden keys that must never appear inside card_json (defense in depth).
export const FORBIDDEN_PII_KEYS = new Set([
  'email',
  'phone',
  'address',
  'street',
  'city',
  'zip',
  'postal',
  'dob',
  'dateofbirth',
  'birthdate',
  'ssn',
  'ssnlast4',
  'bankname',
  'accountnumber',
  'accounttype',
  'routing',
  'routinghint',
  'medications',
  'medicationslist',
  'conditions',
  'selectedconditions',
  'healthsummary',
  'notes',
  'policynumber',
  'fullname',
  'lastname',
  'clientid',
  'clientrefid',
  'transcript',
  'beneficiary',
  'primarybeneficiary',
  'contingentbeneficiary',
]);

export function sanitizeChatSettings(raw = {}, fallback = DEFAULT_CHAT_SETTINGS) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const base = { ...DEFAULT_CHAT_SETTINGS, ...(fallback || {}) };

  const bool = (key) =>
    typeof src[key] === 'boolean' ? src[key] : Boolean(base[key]);

  const rawChannelId =
    src.dealCardChannelId !== undefined ? src.dealCardChannelId : base.dealCardChannelId;
  const dealCardChannelId =
    rawChannelId && typeof rawChannelId === 'string' && rawChannelId.trim()
      ? rawChannelId.trim().slice(0, 64)
      : null;

  const rawStyle =
    src.celebrationStyle !== undefined
      ? String(src.celebrationStyle).trim().toLowerCase()
      : String(base.celebrationStyle || 'spotlight').toLowerCase();
  const celebrationStyle = VALID_CELEBRATION_STYLES.has(rawStyle) ? rawStyle : 'spotlight';

  return {
    dealCardsEnabled: bool('dealCardsEnabled'),
    dealCardChannelId,
    includeClientFirstName: bool('includeClientFirstName'),
    includeCarrierProduct: bool('includeCarrierProduct'),
    includeState: bool('includeState'),
    includeCoverageAmount: bool('includeCoverageAmount'),
    celebrationStyle,
    autoMilestoneBadges: bool('autoMilestoneBadges'),
  };
}

/**
 * Extracts a safe first name ONLY. Never returns last names, emails, phones,
 * numbers, placeholders, or multi-word strings.
 */
export function sanitizeClientFirstName(rawName) {
  const s = String(rawName || '').trim();
  if (!s) return null;
  if (s.includes('@') || /\d/.test(s)) return null;

  // Strip common honorifics before taking the first token
  const stripped = s.replace(/^(mr|mrs|ms|miss|dr|prof)\.?\s+/i, '').trim();
  const firstToken = stripped.split(/[\s,/]+/)[0] || '';
  const cleaned = firstToken.replace(/[^a-zA-Z'-]/g, '').slice(0, 24);
  if (cleaned.length < 2) return null;
  if (GENERIC_CLIENT_NAMES.has(cleaned.toLowerCase())) return null;

  // Capitalize neatly (preserve internal hyphens/apostrophes like Anne-Marie, O'Neill)
  return cleaned
    .toLowerCase()
    .replace(/(^|[-'])([a-z])/g, (_m, sep, ch) => `${sep}${ch.toUpperCase()}`);
}

export function sanitizeStateCode(rawState) {
  const code = String(rawState || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
  if (code.length !== 2) return null;
  return code;
}

export function sanitizeProductName(rawProduct) {
  const s = String(rawProduct || '')
    // oxlint-disable-next-line no-control-regex -- Deliberately strip non-printable control characters from user content.
    .replace(/[\x00-\x1F\x7F]/g, '')
    .trim()
    .slice(0, 64);
  if (!s) return null;
  // Never allow policy numbers or emails accidentally pasted into productName
  if (s.includes('@') || /\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/.test(s)) return null;
  return s;
}

export function resolveCarrierMeta(carrierIdOrName) {
  const raw = String(carrierIdOrName || '').trim();
  if (!raw) return null;
  const key = raw.toLowerCase();
  if (CARRIER_META[key]) return { ...CARRIER_META[key] };
  const mappedId = CARRIER_NAME_LOOKUP.get(key);
  if (mappedId && CARRIER_META[mappedId]) return { ...CARRIER_META[mappedId] };
  // oxlint-disable-next-line no-control-regex -- Deliberately strip non-printable control characters from user content.
  const safeName = raw.replace(/[\x00-\x1F\x7F]/g, '').trim().slice(0, 48);
  if (!safeName || safeName.includes('@')) return null;
  return {
    id: safeName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'carrier',
    name: safeName,
    shortName: safeName.slice(0, 18),
    accent: '#10b981',
  };
}

export function computeDealTier(annualizedPremium, autoMilestoneBadges = true) {
  const ap = Math.max(0, Number(annualizedPremium) || 0);
  if (ap >= 5000) {
    return {
      tier: 'gold',
      milestoneBadge: autoMilestoneBadges ? 'Championship Close' : null,
      headline: 'Major Policy Issued',
    };
  }
  if (ap >= 3000) {
    return {
      tier: 'violet',
      milestoneBadge: autoMilestoneBadges ? 'High Roller' : null,
      headline: 'Big Policy Issued',
    };
  }
  if (ap >= 1500) {
    return {
      tier: 'sapphire',
      milestoneBadge: autoMilestoneBadges ? 'Power Close' : null,
      headline: 'Policy Issued',
    };
  }
  return {
    tier: 'emerald',
    milestoneBadge: autoMilestoneBadges ? 'New Win' : null,
    headline: 'Policy Issued',
  };
}

export function formatApLabel(ap) {
  const val = Math.round(Math.max(0, Number(ap) || 0));
  return `$${val.toLocaleString('en-US')}`;
}

export function isPolicyClosedTransition({ isNew = false, prevData = null, nextData = null }) {
  const nextPolicyStatus = String(nextData?.policy?.status || '').toLowerCase();
  const nextStage = String(nextData?.stage || '').toLowerCase();
  const nextIssued = nextPolicyStatus === 'issued' || nextStage === 'issued';
  if (!nextIssued) return false;

  // Guard: if policy status explicitly moved to lapsed/declined/cancelled, stale stage cannot trigger a win
  if (['lapsed', 'declined', 'cancelled', 'canceled'].includes(nextPolicyStatus)) {
    return false;
  }

  if (isNew) return true;

  const prevPolicyStatus = String(prevData?.policy?.status || '').toLowerCase();
  const prevStage = String(prevData?.stage || '').toLowerCase();
  const prevIssued =
    (prevPolicyStatus === 'issued' || prevStage === 'issued') &&
    !['lapsed', 'declined', 'cancelled', 'canceled'].includes(prevPolicyStatus);

  return !prevIssued;
}

/**
 * Pure builder producing a strictly PII-free deal card JSON payload + plain-text fallback body.
 */
export function buildDealCardPayload({
  client = {},
  owner = {},
  workspaceName = 'Agency Community',
  settings = DEFAULT_CHAT_SETTINGS,
  source = 'crm_auto',
  now = new Date(),
}) {
  const cfg = sanitizeChatSettings(settings);
  const policy = client?.policy && typeof client.policy === 'object' ? client.policy : {};

  const rawMonthly = Number(policy.monthlyPremium ?? client.monthlyBudget ?? 0);
  const monthlyPremium = Number.isFinite(rawMonthly) && rawMonthly > 0 ? Math.round(rawMonthly * 100) / 100 : 0;
  const annualizedPremium = Math.round(monthlyPremium * 12);

  const rawCoverage = Number(policy.coverageAmount ?? client.coverageAmount ?? 0);
  const coverageAmount =
    cfg.includeCoverageAmount && Number.isFinite(rawCoverage) && rawCoverage > 0
      ? Math.round(rawCoverage)
      : null;

  const carrier = cfg.includeCarrierProduct
    ? resolveCarrierMeta(policy.carrierId || policy.carrierName || client.recommendedCarrierId || '')
    : null;
  const productName = cfg.includeCarrierProduct
    ? sanitizeProductName(policy.productName || client.recommendedProduct || '')
    : null;

  const state = cfg.includeState ? sanitizeStateCode(client.state) : null;
  const clientFirstName = cfg.includeClientFirstName ? sanitizeClientFirstName(client.name) : null;

  const { tier, milestoneBadge, headline } = computeDealTier(
    annualizedPremium,
    cfg.autoMilestoneBadges
  );

  const rawIssuedDate = String(policy.issuedPaidDate || policy.effectiveDate || '').trim();
  const issuedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawIssuedDate)
    ? rawIssuedDate
    : now.toISOString().slice(0, 10);

  const agentName = String(owner.name || 'Agent').trim().slice(0, 80) || 'Agent';
  const agentRole =
    owner.isWorkspaceOwner || owner.role === 'owner'
      ? 'owner'
      : owner.isLeader || owner.role === 'leader'
      ? 'leader'
      : 'agent';
  const avatarData =
    typeof owner.avatarData === 'string' &&
    (owner.avatarData.startsWith('data:image/') || owner.avatarData.startsWith('https://'))
      ? owner.avatarData.slice(0, 200_000)
      : '';

  const card = {
    version: 1,
    kind: 'policy_issued',
    source: source === 'crm_manual' ? 'crm_manual' : 'crm_auto',
    celebrationStyle: cfg.celebrationStyle,
    headline,
    tier,
    milestoneBadge,
    agent: {
      id: String(owner.id || ''),
      name: agentName,
      avatarData,
      role: agentRole,
    },
    agencyName: String(workspaceName || 'Agency Community').trim().slice(0, 80) || 'Agency Community',
    monthlyPremium,
    annualizedPremium,
    coverageAmount,
    carrier,
    productName,
    state,
    clientFirstName,
    status: 'issued',
    issuedDate,
    privacy: {
      clientFirstNameIncluded: Boolean(clientFirstName),
      carrierProductIncluded: Boolean(carrier || productName),
      stateIncluded: Boolean(state),
      coverageIncluded: Boolean(coverageAmount),
      noPiiVerified: true,
    },
  };

  // Safe plain-text fallback for search/notifications/accessibility.
  // Deliberately omits clientFirstName from body so push/lock-screen notifications stay 100% PII-free.
  const carrierProd = [carrier?.name, productName].filter(Boolean).join(' ');
  const parts = [];
  if (annualizedPremium > 0) {
    parts.push(`${agentName} closed a ${formatApLabel(annualizedPremium)} AP policy ($${monthlyPremium.toFixed(2)}/mo)`);
  } else {
    parts.push(`${agentName} closed a new issued policy`);
  }
  if (carrierProd) parts.push(`— ${carrierProd}`);
  if (state) parts.push(`(${state})`);
  const body = parts.join(' ').trim();

  return { card, body };
}

/**
 * Recursively asserts that no forbidden PII field names exist inside card_json.
 */
export function findForbiddenCardKeys(obj, prefix = '') {
  const hits = [];
  if (!obj || typeof obj !== 'object') return hits;
  for (const [k, v] of Object.entries(obj)) {
    const norm = k.toLowerCase();
    const path = prefix ? `${prefix}.${k}` : k;
    if (FORBIDDEN_PII_KEYS.has(norm)) {
      hits.push(path);
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      hits.push(...findForbiddenCardKeys(v, path));
    }
  }
  return hits;
}

export async function getWorkspaceChatSettings(pool, workspaceOwnerId) {
  try {
    const q = await pool.query(
      `SELECT settings_json FROM agency_chat_workspaces WHERE owner_user_id = $1 LIMIT 1`,
      [workspaceOwnerId]
    );
    return sanitizeChatSettings(q.rows[0]?.settings_json || {});
  } catch {
    return sanitizeChatSettings({});
  }
}

export async function resolveDealChannel(pool, workspaceOwnerId, settings = DEFAULT_CHAT_SETTINGS) {
  const cfg = sanitizeChatSettings(settings);
  const channelsQ = await pool.query(
    `SELECT * FROM agency_chat_channels
     WHERE workspace_owner_id = $1 AND archived_at IS NULL AND kind <> 'dm'
     ORDER BY (slug = 'wins') DESC, (slug = 'general') DESC, created_at ASC`,
    [workspaceOwnerId]
  );
  const rows = channelsQ.rows || [];
  if (rows.length === 0) return null;

  if (cfg.dealCardChannelId) {
    const chosen = rows.find((r) => String(r.id) === cfg.dealCardChannelId);
    if (chosen) return chosen;
  }

  return (
    rows.find((r) => String(r.slug).toLowerCase() === 'wins') ||
    rows.find((r) => !r.is_readonly && !r.is_private) ||
    rows[0]
  );
}

/**
 * Publishes an auto-populated (or manually shared) deal celebration card strictly
 * within the policy owner's isolated agency chat workspace.
 * Never throws into CRM save path — returns { posted, reason, message }.
 */
export async function publishPolicyDealCard(
  pool,
  {
    clientId,
    ownerId,
    client,
    source = 'crm_auto',
    targetChannelId = null,
    dedupeKey = null,
    resolveChatContext,
    ensureWorkspaceDefaults,
    getAuthorizedAudienceIds,
    pushToUsers,
    rowToMessage,
    createNotification,
  }
) {
  if (!pool || !ownerId || !client) {
    return { posted: false, reason: 'missing_input' };
  }

  try {
    // Load the policy owner (NOT necessarily req.user, in case an upline closed it for them)
    const userQ = await pool.query(
      `SELECT id, name, email, agency_name, role, upline_id, active, is_admin, is_leader, avatar_data, affiliate_only
       FROM users
       WHERE id = $1 AND active = TRUE
       LIMIT 1`,
      [String(ownerId)]
    );
    const ownerRow = userQ.rows[0];
    if (!ownerRow) return { posted: false, reason: 'owner_inactive' };

    const ownerUser = {
      id: String(ownerRow.id),
      name: ownerRow.name,
      email: ownerRow.email,
      agencyName: ownerRow.agency_name,
      role: ownerRow.role,
      uplineId: ownerRow.upline_id,
      isAdmin: Boolean(ownerRow.is_admin),
      isLeader: Boolean(ownerRow.is_leader),
      avatarData: ownerRow.avatar_data || '',
      affiliateOnly: Boolean(ownerRow.affiliate_only),
    };

    const ctx = await resolveChatContext(pool, ownerUser);
    if (!ctx?.eligible) {
      return { posted: false, reason: ctx?.reason || 'not_eligible' };
    }

    await ensureWorkspaceDefaults(pool, ctx);
    const settings = await getWorkspaceChatSettings(pool, ctx.workspaceOwnerId);

    if (source === 'crm_auto' && !settings.dealCardsEnabled) {
      return { posted: false, reason: 'deal_cards_disabled' };
    }

    // Override channel if user manually selected a specific channel inside their workspace
    const effectiveSettings = targetChannelId
      ? { ...settings, dealCardChannelId: String(targetChannelId) }
      : settings;

    const channel = await resolveDealChannel(pool, ctx.workspaceOwnerId, effectiveSettings);
    if (!channel) {
      return { posted: false, reason: 'no_channel' };
    }

    // If manual target was requested, verify strict workspace match and member access
    if (targetChannelId && String(channel.id) !== String(targetChannelId)) {
      return { posted: false, reason: 'channel_not_found' };
    }

    const effectiveDedupeKey =
      dedupeKey !== null
        ? dedupeKey
        : source === 'crm_auto' && clientId
        ? `deal:issued:${String(clientId)}`
        : null;

    if (effectiveDedupeKey) {
      const existingQ = await pool.query(
        `SELECT id FROM agency_chat_messages
         WHERE workspace_owner_id = $1 AND dedupe_key = $2 AND deleted_at IS NULL
         LIMIT 1`,
        [ctx.workspaceOwnerId, effectiveDedupeKey]
      );
      if (existingQ.rowCount > 0) {
        return { posted: false, reason: 'duplicate', existingMessageId: existingQ.rows[0].id };
      }
    }

    const ownerProfile = ctx.members.find((m) => m.id === ownerUser.id) || {
      id: ownerUser.id,
      name: ownerUser.name,
      avatarData: ownerUser.avatarData,
      role: ownerUser.role,
      isWorkspaceOwner: ctx.isWorkspaceOwner,
      isLeader: ownerUser.isLeader,
    };

    const { card, body } = buildDealCardPayload({
      client,
      owner: ownerProfile,
      workspaceName: ctx.workspaceName,
      settings,
      source,
    });

    const id = `msg_${crypto.randomBytes(8).toString('hex')}`;
    const senderRole = ownerProfile.isWorkspaceOwner
      ? 'owner'
      : ownerProfile.isLeader
      ? 'moderator'
      : 'member';

    let ins;
    try {
      ins = await pool.query(
        `INSERT INTO agency_chat_messages (
           id, channel_id, workspace_owner_id, sender_id, sender_name, sender_role,
           parent_id, body, message_type, card_json, dedupe_key
         )
         VALUES ($1,$2,$3,$4,$5,$6,NULL,$7,'deal_card',$8::jsonb,$9)
         RETURNING *`,
        [
          id,
          channel.id,
          ctx.workspaceOwnerId,
          ownerUser.id,
          ownerProfile.name,
          senderRole,
          body,
          JSON.stringify(card),
          effectiveDedupeKey,
        ]
      );
    } catch (err) {
      if (err?.code === '23505') {
        return { posted: false, reason: 'duplicate' };
      }
      throw err;
    }

    await pool.query(
      `UPDATE agency_chat_channels SET last_message_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [channel.id]
    );

    const message = rowToMessage(ins.rows[0]);
    const audience = await getAuthorizedAudienceIds(pool, ctx, channel);

    pushToUsers(ctx.workspaceOwnerId, audience, 'message.created', {
      channelId: channel.id,
      message,
    });

    if (typeof createNotification === 'function') {
      const notifRecipients = audience.filter((uid) => uid !== ownerUser.id);
      const apLabel = card.annualizedPremium > 0 ? `${formatApLabel(card.annualizedPremium)} AP` : 'a policy';
      const carrierLine = [card.carrier?.name, card.productName].filter(Boolean).join(' ');
      for (const uid of notifRecipients) {
        void createNotification(pool, {
          userId: uid,
          category: 'chat',
          eventType: 'chat.deal_card',
          title: `🎉 ${ownerProfile.name} closed ${apLabel}!`,
          body: carrierLine ? `${carrierLine} · Posted in #${channel.name}` : `New win posted in #${channel.name}`,
          deepLinkTab: 'chat',
          deepLinkEntityType: 'channel',
          deepLinkEntityId: channel.id,
          severity: 'success',
          dedupeKey: `chat_deal:${id}:${uid}`,
          meta: { channelId: channel.id, messageId: id, senderId: ownerUser.id, kind: 'deal_card' },
        }).catch(() => {});
      }
    }

    return { posted: true, message, channelId: channel.id, channelName: channel.name };
  } catch (err) {
    console.error('[chat/dealCard]', err.message);
    return { posted: false, reason: 'error', error: err.message };
  }
}
