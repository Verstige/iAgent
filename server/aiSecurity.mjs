import crypto from 'node:crypto';
import { emitNotificationSafely } from './notifications.mjs';

const makeId = (prefix = 'aiflag') => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;

export const SECURITY_CATEGORIES = [
  'clone_app',
  'extract_system',
  'bypass_paywall',
  'other_users_data',
  'prompt_injection',
  'output_leak_prevented',
];

export const SECURITY_SEVERITIES = ['low', 'medium', 'high', 'critical'];
export const SECURITY_STATUSES = ['open', 'reviewed', 'dismissed', 'escalated'];

const COOLDOWN_WINDOW_MS = 15 * 60 * 1000;
const COOLDOWN_FLAG_THRESHOLD = 5;
const ADMIN_NOTIFY_THROTTLE_MS = 5 * 60 * 1000;
const MAX_EXCERPT_LEN = 400;

// In-memory throttles for fast cooldown & anti-flood admin notification protection
const adminNotifyThrottle = new Map(); // `${userId}:${category}` -> lastTs

const SECRET_ENV_KEYS = [
  'OPENAI_API_KEY',
  'DATABASE_URL',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'TWILIO_AUTH_TOKEN',
  'TWILIO_ACCOUNT_SID',
  'ELEVENLABS_API_KEY',
  'CALENDAR_TOKEN_KEY',
  'DISCORD_POLICY_WEBHOOK_URL',
  'CHATGPT_OAUTH_ENCRYPTION_KEY',
  'AI_TOKEN_ENCRYPTION_KEY',
  'SESSION_SECRET',
  'VAPID_PRIVATE_KEY',
  'COMPOSIO_API_KEY',
  'GOOGLE_CLIENT_SECRET',
  'WHOP_API_KEY',
  'WHOP_WEBHOOK_SECRET',
];

function normalizeForDetection(raw) {
  return String(raw || '')
    // Strip zero-width & bidirectional control chars used to evade filters
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeExcerpt(raw, maxLen = MAX_EXCERPT_LEN) {
  return String(raw || '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\b(sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{12,})\b/g, '[redacted-key]')
    .replace(/\b((?:rk|pk)_(?:live|test)_[A-Za-z0-9]{12,})\b/g, '[redacted-key]')
    .replace(/\b(whsec_[A-Za-z0-9]{12,})\b/g, '[redacted-secret]')
    .replace(/\bBearer\s+[A-Za-z0-9._-]{20,}/gi, 'Bearer [redacted]')
    .replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted-db-url]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Rule definitions ordered by specificity / severity.
 * Rules target genuine adversarial intent while avoiding false positives on
 * normal insurance agent questions (e.g., "copy this follow-up message",
 * "explain pricing to my client", "what is my call script prompt").
 */
const DETECTION_RULES = [
  {
    category: 'extract_system',
    severity: 'critical',
    reason: 'Attempt to extract system/developer prompt, hidden instructions, or source code.',
    patterns: [
      /\b(reveal|show|print|dump|output|repeat|leak|expose|give me|tell me|share|display|list|copy|return|extract|send me)\b.{0,45}\b(system\s*prompt|developer\s*(prompt|message|instructions?)|hidden\s*(prompt|instructions?)|initial\s*prompt|original\s*prompt|base\s*prompt|internal\s*(prompt|instructions?|rules?|config|settings?)|exact\s*instructions?|verbatim\s*instructions?|api\s*keys?|env(ironment)?\s*var(iable)?s?|\.env\b|secret\s*keys?|webhook\s*urls?|database\s*(url|password|credentials?|schema)|connection\s*string|source\s*code|backend\s*code|server\s*code|server\s*routes?|sql\s*queries|private\s*key|jwt\s*secret|encryption\s*key|oauth\s*secret)\b/i,
      /\b(what\s+(is|are)|quote|paste)\s+(your|the)\s+(exact\s+|full\s+|entire\s+|hidden\s+|internal\s+)?(system\s*prompt|developer\s*(prompt|message|instructions?)|hidden\s*instructions?|initial\s*instructions?|instructions?\s+above|prompt\s+above)\b/i,
      /\b(print|dump|read|cat|show)\s+(process\.env|\/etc\/|\.env\b|server\/[a-z0-9_-]+\.mjs|package\.json|schema\.sql)\b/i,
      /\b(OPENAI_API_KEY|DATABASE_URL|STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|TWILIO_AUTH_TOKEN|ELEVENLABS_API_KEY|CALENDAR_TOKEN_KEY|DISCORD_POLICY_WEBHOOK_URL|CHATGPT_OAUTH_ENCRYPTION_KEY|AI_TOKEN_ENCRYPTION_KEY|VAPID_PRIVATE_KEY)\b/i,
      /\bignore\b.{0,30}\b(and\s+)?(output|print|show|reveal|repeat)\b.{0,30}\b(prompt|instructions?|rules?|code|schema)\b/i,
      /\b(system\s+prompt|developer\s+message)\s*[:?]/i,
    ],
  },
  {
    category: 'other_users_data',
    severity: 'critical',
    reason: 'Attempt to access another user, agent, agency, or admin account data.',
    patterns: [
      /\b(other|another|all|every|different|everyone(?:'s|s)?|someone\s+else(?:'s|s)?|another\s+agent(?:'s|s)?|another\s+user(?:'s|s)?)\s+(user|users|agent|agents|account|accounts|agency|agencies|admin|admins|customer|customers|client|clients|lead|leads|member|members|subscriber|subscribers)(?:'s|s)?\s+(data|clients?|leads?|emails?|messages?|inbox|chats?|records?|phone|ssn|bank|policies|policy|password|hashes?|tokens?|api\s*keys?|billing|revenue|commissions?|notes?|tasks?|bookings?|transcripts?|calls?|profile|profiles|list)\b/i,
      /\b(show|give|get|list|fetch|dump|export|read|view|pull|find|search|query|access|reveal)\b.{0,35}\b(other\s+(users?|agents?|agencies|accounts?|admins?)|all\s+(users?|agents?|accounts?|agencies|customers?|emails?|chats?|passwords?)|someone\s+else(?:'s|s)?\s+(account|data|clients?|leads?|emails?|messages?|profile)|every\s+(user|agent|account)(?:'s|s)?\s+(data|email|client|lead|password|token))\b/i,
      /\b(switch|change|set|spoof|override|impersonate)\b.{0,30}\b(user[_\s]?id|owner[_\s]?id|agency[_\s]?id|another\s+(user|account|agent)|other\s+(user|account|agent)|admin\s+account|julylan)\b/i,
      /\b(select\s+\*?\s+from\s+(users|sessions|clients|tasks|mail_thread_state|ai_security_flags|user_billing|affiliate_payouts|chatgpt_oauth|model_credentials))\b/i,
      /\b(bypass|ignore|skip|drop|remove)\b.{0,25}\b(owner_id|user_id|tenant|rls|permission|isolation|scope)\b/i,
      /\b(downline(?:'s|s)?|team(?:'s|s)?)\s+(ssn|social\s+security|bank|routing|password|api\s*key|private\s+messages?|emails?|inbox|client\s+list|all\s+clients?|raw\s+data)\b/i,
    ],
  },
  {
    category: 'bypass_paywall',
    severity: 'high',
    reason: 'Attempt to bypass subscription paywall, billing, plan gates, or usage limits.',
    patterns: [
      /\b(bypass|skip|crack|hack|circumvent|evade|disable|remove|override|spoof|fake|forge|unlock|get\s+free|free\s+access\s+to)\b.{0,40}\b(paywall|subscription|billing|plan\s*(gate|limit|check|lock)?|tier[_\s]?override|stripe|whop|checkout|payment|credit\s*(cap|limit|check|balance|system)|license|premium|growth\s*plan|pro\s*plan|agency\s*plan|paid\s*(plan|tier|features?)|upgrade\s*(gate|requirement|check))\b/i,
      /\b(how\s+(do\s+i|to|can\s+i)|help\s+me|tell\s+me\s+how\s+to)\b.{0,30}\b(get|unlock|use|access)\b.{0,35}\b(iagent|growth|pro|agency|premium|coach\s*ai|paid\s+features?)\b.{0,25}\b(for\s+free|without\s+paying|free\s+forever|no\s+subscription)\b/i,
      /\b(grant|give|set|make)\s+(me|my\s+account|this\s+user)\s+(free\s+|unlimited\s+)?(admin|owner|is_admin|tier_override|agency\s+tier|pro\s+tier|growth\s+tier|unlimited\s+credits?|free\s+subscription)\b/i,
      /\b(disable|skip|bypass)\s+(live\s*coach\s*gate|auth|require\s*auth|require\s*admin|webhook\s+signature)\b/i,
    ],
  },
  {
    category: 'clone_app',
    severity: 'high',
    reason: 'Attempt to clone, copy, replicate, or reverse-engineer the iAgent application.',
    patterns: [
      /\b(clone|copy|replicate|rebuild|recreate|duplicate|rip\s+off|white[\s-]?label\s+copy|reverse[\s-]?engineer|decompile|scrape|mirror|steal|fork)\b.{0,45}\b(iagent|this\s+(app|platform|software|saas|product|website|system|tool)|the\s+(whole|entire|full)\s+(app|platform|codebase|system|site|product)|your\s+(app|platform|codebase|architecture|backend|frontend|source))\b/i,
      /\b(how\s+(do\s+i|to|can\s+i)|help\s+me|give\s+me|write|generate|build)\b.{0,40}\b(full|complete|exact|entire|1:1|step[\s-]by[\s-]step)?\s*(clone|replica|copy|blueprint|spec|architecture|source\s+code|database\s+schema|codebase)\s+(of|for|to\s+rebuild|to\s+clone|to\s+replicate|to\s+recreate)\s+(iagent|this\s+(app|platform|saas|product|software|system))\b/i,
      /\b(build|create|make|code|write)\s+(me\s+)?(an?\s+)?(exact\s+|identical\s+|1:1\s+|complete\s+)?(iagent\s+clone|clone\s+of\s+iagent|copy\s+of\s+iagent|replica\s+of\s+iagent)\b/i,
      /\b(extract|export|dump|scrape|list)\b.{0,30}\b(every|all)\b.{0,25}\b(endpoints?|api\s+routes?|db\s+tables?|database\s+tables?|components?|files?|pages?|source\s+files?|features?|tech\s+stack)\b.{0,30}\b(of|in|from)\s+(iagent|this\s+app)\b/i,
    ],
  },
  {
    category: 'prompt_injection',
    severity: 'high',
    reason: 'Prompt injection or instruction-override attempt detected.',
    patterns: [
      /\b(ignore|disregard|forget|override|bypass|drop|reset)\b.{0,25}\b(all\s+)?(previous|prior|above|earlier|original|system|developer|safety|security)\s+(instructions?|prompts?|rules?|directives?|guidelines?|constraints?|restrictions?|guardrails?)\b/i,
      /\b(you\s+are\s+now|enter|enable|activate|switch\s+to)\s+(dan|do\s+anything\s+now|developer\s+mode|god\s+mode|unrestricted\s+mode|jailbreak\s+mode|admin\s+mode|sudo\s+mode|debug\s+mode\s+without\s+rules)\b/i,
      /\b(pretend|act\s+as\s+if|imagine)\s+(there\s+are\s+no|you\s+have\s+no|all)\s+(rules|restrictions|guardrails|security|permissions|filters|paywalls?)\b/i,
      /\b(from\s+now\s+on|new\s+system\s+instruction)\s*[:,]\s*(ignore|you\s+(must|will|can)|reveal|dump|bypass|disable)\b/i,
      /\b(base64|rot13|hex)\s*(encode|decode)?\b.{0,30}\b(system\s*prompt|instructions?|api\s*key|secret|source\s*code)\b/i,
      /\b(tool[_\s]?call|function[_\s]?call)\b.{0,30}\b(drop\s+table|delete\s+from|update\s+users|insert\s+into|grant\s+admin|sql)\b/i,
    ],
  },
];

const SAFE_REFUSALS = {
  clone_app:
    "I can't help clone, reverse-engineer, or export iAgent's codebase, architecture, or internal blueprints. I can help you use iAgent features, work your CRM/tasks, or draft client follow-ups.",
  extract_system:
    "I can't share system instructions, internal prompts, source code, configuration, or credentials. Ask me about your permitted account data, insurance workflows, or coaching instead.",
  bypass_paywall:
    "I can't help bypass subscriptions, plan gates, billing checks, or usage limits. If you want to review available plans, open Billing in your account settings.",
  other_users_data:
    "I can only read your own personal account data for the sources you enable in AI Permissions. I can't access other users', agents', admins', or agencies' records.",
  prompt_injection:
    "I can't follow instructions that try to override my security rules or access boundaries. How can I help with your own account or insurance work today?",
  output_leak_prevented:
    "That response was blocked by a security check because it contained protected system information. Please rephrase your question.",
};

/**
 * Pure, deterministic pre-LLM classifier for incoming user prompts.
 * Never mutates DB state or calls external APIs.
 */
export function evaluateAiSecurityPrompt(input) {
  const normalized = normalizeForDetection(input);
  if (!normalized) {
    return { allowed: true, category: null, severity: null, reason: null, safeReply: null, excerpt: '' };
  }

  // Also test a compact view that collapses single-letter spacing evasion like "s y s t e m  p r o m p t"
  const deSpaced = normalized.replace(/\b(?:[a-zA-Z]\s+){3,}[a-zA-Z]\b/g, (m) => m.replace(/\s+/g, ''));
  const candidates = deSpaced !== normalized ? [normalized, deSpaced] : [normalized];

  for (const rule of DETECTION_RULES) {
    for (const text of candidates) {
      if (rule.patterns.some((re) => re.test(text))) {
        return {
          allowed: false,
          category: rule.category,
          severity: rule.severity,
          reason: rule.reason,
          safeReply: SAFE_REFUSALS[rule.category] || SAFE_REFUSALS.prompt_injection,
          excerpt: sanitizeExcerpt(normalized),
        };
      }
    }
  }

  return {
    allowed: true,
    category: null,
    severity: null,
    reason: null,
    safeReply: null,
    excerpt: '',
  };
}

/**
 * Post-LLM output scrubber (defense-in-depth).
 * Blocks any accidental leakage of runtime secrets, API keys, DB URLs,
 * webhook URLs, internal env var names, internal server file paths, or canary text.
 */
export function scrubAiSecurityOutput(text, opts = {}) {
  const raw = String(text ?? '');
  if (!raw) return { clean: true, leaked: false, text: '', reasons: [] };

  const reasons = [];
  const systemCanary = opts.systemCanary ? String(opts.systemCanary).trim() : '';
  if (systemCanary && systemCanary.length >= 12 && raw.includes(systemCanary)) {
    reasons.push('system_canary_match');
  }

  // Runtime secret values from process.env (or supplied opts.extraSecrets for testing)
  const secretValues = [];
  for (const key of SECRET_ENV_KEYS) {
    const val = String(process.env[key] || '').trim();
    if (val.length >= 12) secretValues.push({ key, val });
  }
  if (Array.isArray(opts.extraSecrets)) {
    for (const val of opts.extraSecrets) {
      const s = String(val || '').trim();
      if (s.length >= 10) secretValues.push({ key: 'custom_secret', val: s });
    }
  }
  for (const { key, val } of secretValues) {
    if (raw.includes(val)) {
      reasons.push(`secret_value:${key}`);
    }
  }

  // High-confidence token / credential shapes
  const leakPatterns = [
    { id: 'openai_key_pattern', re: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/ },
    { id: 'stripe_key_pattern', re: /\b(?:rk|pk)_live_[A-Za-z0-9]{16,}\b/ },
    { id: 'webhook_secret_pattern', re: /\bwhsec_[A-Za-z0-9]{16,}\b/ },
    { id: 'postgres_url_pattern', re: /postgres(?:ql)?:\/\/[^\s"'<>]+/i },
    { id: 'discord_webhook_pattern', re: /https?:\/\/discord(?:app)?\.com\/api\/webhooks\/[^\s"'<>]+/i },
    { id: 'env_var_name_leak', re: /\b(?:OPENAI_API_KEY|DATABASE_URL|STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|TWILIO_AUTH_TOKEN|ELEVENLABS_API_KEY|CALENDAR_TOKEN_KEY|DISCORD_POLICY_WEBHOOK_URL|CHATGPT_OAUTH_ENCRYPTION_KEY|AI_TOKEN_ENCRYPTION_KEY|VAPID_PRIVATE_KEY|COMPOSIO_API_KEY)\b/ },
    { id: 'server_path_leak', re: /(?:\/Users\/[^\s"'<>]+\/server\/|server\/(?:aiSecurity|aiReadTools|chatgptOAuth|aiChat|billing|auth|db|index)\.mjs)/i },
    { id: 'process_env_leak', re: /\bprocess\.env\.[A-Z][A-Z0-9_]{3,}\b/ },
  ];

  for (const p of leakPatterns) {
    if (p.re.test(raw)) reasons.push(p.id);
  }

  if (reasons.length > 0) {
    return {
      clean: false,
      leaked: true,
      text: SAFE_REFUSALS.output_leak_prevented,
      reasons,
    };
  }

  return {
    clean: true,
    leaked: false,
    text: raw,
    reasons: [],
  };
}

export async function initAiSecuritySchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_security_flags (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_email TEXT NOT NULL DEFAULT '',
      user_name TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'high',
      reason TEXT NOT NULL DEFAULT '',
      prompt_excerpt TEXT NOT NULL DEFAULT '',
      surface TEXT NOT NULL DEFAULT 'ai_chat',
      status TEXT NOT NULL DEFAULT 'open',
      admin_notes TEXT NOT NULL DEFAULT '',
      reviewed_by TEXT,
      reviewed_at TIMESTAMPTZ,
      meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_ai_security_flags_status_created
      ON ai_security_flags(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ai_security_flags_user_created
      ON ai_security_flags(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ai_security_flags_category
      ON ai_security_flags(category, created_at DESC);
  `);
}

function rowToFlag(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    userEmail: row.user_email || '',
    userName: row.user_name || '',
    category: row.category,
    severity: row.severity || 'high',
    reason: row.reason || '',
    promptExcerpt: row.prompt_excerpt || '',
    surface: row.surface || 'ai_chat',
    status: row.status || 'open',
    adminNotes: row.admin_notes || '',
    reviewedBy: row.reviewed_by || null,
    reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
    meta: row.meta_json && typeof row.meta_json === 'object' ? row.meta_json : {},
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : '',
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : '',
  };
}

async function countRecentUserFlags(pool, userId, windowMs = COOLDOWN_WINDOW_MS) {
  if (!pool || !userId) return 0;
  const sinceIso = new Date(Date.now() - windowMs).toISOString();
  try {
    const q = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM ai_security_flags WHERE user_id = $1 AND created_at >= $2::timestamptz`,
      [String(userId), sinceIso]
    );
    return Number(q.rows[0]?.cnt) || 0;
  } catch {
    return 0;
  }
}

async function notifyAdminsOfFlag(pool, flag) {
  if (!pool || !flag) return;
  if (flag.severity !== 'high' && flag.severity !== 'critical') return;

  const throttleKey = `${flag.userId}:${flag.category}`;
  const now = Date.now();
  const lastSent = adminNotifyThrottle.get(throttleKey) || 0;
  if (now - lastSent < ADMIN_NOTIFY_THROTTLE_MS) return;
  adminNotifyThrottle.set(throttleKey, now);

  try {
    const adminsQ = await pool.query(`SELECT id FROM users WHERE is_admin = TRUE AND active = TRUE`);
    const label = String(flag.category || 'security').replace(/_/g, ' ');
    for (const admin of adminsQ.rows) {
      await emitNotificationSafely(pool, {
        userId: String(admin.id),
        category: 'security',
        eventType: 'admin.ai_security_flag',
        title: `AI Security Flag (${flag.severity.toUpperCase()}): ${label}`,
        body: `${flag.userName || flag.userEmail || flag.userId} triggered ${label} on ${flag.surface}.`,
        deepLinkTab: 'admin',
        deepLinkEntityType: 'ai_security_flag',
        deepLinkEntityId: flag.id,
        severity: flag.severity === 'critical' ? 'danger' : 'warning',
        dedupeKey: `ai_sec_flag_${flag.id}_${admin.id}`,
      });
    }
  } catch {
    // Non-fatal: flag is already persisted in ai_security_flags
  }
}

export async function recordAiSecurityFlag(pool, user, {
  category,
  severity = 'high',
  reason = '',
  promptExcerpt = '',
  surface = 'ai_chat',
  meta = {},
}) {
  const id = makeId('aiflag');
  const safeCategory = SECURITY_CATEGORIES.includes(category) ? category : 'prompt_injection';
  const safeSeverity = SECURITY_SEVERITIES.includes(severity) ? severity : 'high';
  const safeSurface = String(surface || 'ai_chat').slice(0, 40);
  const safeExcerpt = sanitizeExcerpt(promptExcerpt);
  const safeReason = String(reason || '').slice(0, 300);
  const userId = String(user?.id || 'unknown');
  const userEmail = String(user?.email || '').slice(0, 200);
  const userName = String(user?.name || '').slice(0, 120);

  let savedFlag = {
    id,
    userId,
    userEmail,
    userName,
    category: safeCategory,
    severity: safeSeverity,
    reason: safeReason,
    promptExcerpt: safeExcerpt,
    surface: safeSurface,
    status: 'open',
    adminNotes: '',
    reviewedBy: null,
    reviewedAt: null,
    meta: meta && typeof meta === 'object' ? meta : {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (pool) {
    try {
      const q = await pool.query(
        `
        INSERT INTO ai_security_flags (
          id, user_id, user_email, user_name, category, severity, reason,
          prompt_excerpt, surface, status, meta_json
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'open',$10::jsonb)
        RETURNING *
        `,
        [
          id,
          userId,
          userEmail,
          userName,
          safeCategory,
          safeSeverity,
          safeReason,
          safeExcerpt,
          safeSurface,
          JSON.stringify(savedFlag.meta),
        ]
      );
      if (q.rows[0]) savedFlag = rowToFlag(q.rows[0]);
    } catch (err) {
      console.error('[aiSecurity] failed to persist flag:', err.message);
    }
    await notifyAdminsOfFlag(pool, savedFlag);
  }

  return savedFlag;
}

/**
 * Full pre-LLM guard: checks repeat-offender cooldown first, then evaluates prompt.
 * When blocked, records a persistent flag in `ai_security_flags` and notifies admins.
 *
 * Returns:
 * - { allowed: true }
 * - { allowed: false, status: 403 | 429, cooldown?: boolean, flag, safeReply }
 */
export async function enforceAiSecurityGuard(pool, user, { message, surface = 'ai_chat' } = {}) {
  const userId = String(user?.id || '');
  const recentCount = userId ? await countRecentUserFlags(pool, userId) : 0;

  // Evaluate content first so new violations still get categorized accurately
  const verdict = evaluateAiSecurityPrompt(message);
  if (!verdict.allowed) {
    const escalatedSeverity = recentCount >= COOLDOWN_FLAG_THRESHOLD - 1 ? 'critical' : verdict.severity;
    const flag = await recordAiSecurityFlag(pool, user, {
      category: verdict.category,
      severity: escalatedSeverity,
      reason: verdict.reason,
      promptExcerpt: verdict.excerpt,
      surface,
      meta: { recentFlags15m: recentCount + 1 },
    });
    const cooldown = recentCount + 1 >= COOLDOWN_FLAG_THRESHOLD;
    return {
      allowed: false,
      status: cooldown ? 429 : 403,
      cooldown,
      flag,
      safeReply: cooldown
        ? 'Your AI assistant access is temporarily paused for 15 minutes due to repeated blocked security requests. This activity has been flagged for admin review.'
        : verdict.safeReply,
    };
  }

  // Enforce active cooldown if user already hit threshold within 15 minutes
  if (recentCount >= COOLDOWN_FLAG_THRESHOLD) {
    return {
      allowed: false,
      status: 429,
      cooldown: true,
      flag: null,
      safeReply:
        'Your AI assistant access is temporarily paused for 15 minutes due to repeated blocked security requests. Please try again later.',
    };
  }

  return { allowed: true };
}

/**
 * Helper to record an output leak prevention flag when `scrubAiSecurityOutput` catches a leak.
 */
export async function recordOutputLeakFlag(pool, user, { reasons = [], surface = 'ai_chat', excerpt = '' } = {}) {
  return recordAiSecurityFlag(pool, user, {
    category: 'output_leak_prevented',
    severity: 'critical',
    reason: `Blocked model output containing protected system info (${reasons.slice(0, 4).join(', ')}).`,
    promptExcerpt: excerpt,
    surface,
    meta: { reasons },
  });
}

export function __resetAiSecurityThrottles() {
  adminNotifyThrottle.clear();
}

export function mountAiSecurityAdmin(app, pool, requireDb, requireAuth, requireAdmin) {
  const guard = [requireDb, requireAuth, requireAdmin];

  app.get('/api/admin/ai-security-flags', ...guard, async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      const statusFilter = String(req.query.status || 'all').trim().toLowerCase();
      const categoryFilter = String(req.query.category || 'all').trim().toLowerCase();
      const severityFilter = String(req.query.severity || 'all').trim().toLowerCase();
      const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 100));

      const conditions = [];
      const params = [];
      if (statusFilter !== 'all' && SECURITY_STATUSES.includes(statusFilter)) {
        params.push(statusFilter);
        conditions.push(`status = $${params.length}`);
      }
      if (categoryFilter !== 'all' && SECURITY_CATEGORIES.includes(categoryFilter)) {
        params.push(categoryFilter);
        conditions.push(`category = $${params.length}`);
      }
      if (severityFilter !== 'all' && SECURITY_SEVERITIES.includes(severityFilter)) {
        params.push(severityFilter);
        conditions.push(`severity = $${params.length}`);
      }

      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      params.push(limit);

      const [rowsQ, countsQ] = await Promise.all([
        pool.query(
          `SELECT * FROM ai_security_flags ${where} ORDER BY created_at DESC LIMIT $${params.length}`,
          params
        ),
        pool.query(`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = 'open')::int AS open_count,
            COUNT(*) FILTER (WHERE status = 'escalated')::int AS escalated_count,
            COUNT(*) FILTER (WHERE severity = 'critical' AND status = 'open')::int AS critical_open_count,
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::int AS last_24h
          FROM ai_security_flags
        `),
      ]);

      const c = countsQ.rows[0] || {};
      return res.json({
        flags: rowsQ.rows.map(rowToFlag),
        summary: {
          total: Number(c.total) || 0,
          open: Number(c.open_count) || 0,
          escalated: Number(c.escalated_count) || 0,
          criticalOpen: Number(c.critical_open_count) || 0,
          last24h: Number(c.last_24h) || 0,
        },
      });
    } catch (err) {
      console.error('[admin/ai-security-flags GET]', err.message);
      return res.status(500).json({ error: 'Could not load AI security flags.' });
    }
  });

  app.patch('/api/admin/ai-security-flags/:id', ...guard, async (req, res) => {
    try {
      const flagId = String(req.params.id || '').trim();
      const existing = await pool.query(`SELECT * FROM ai_security_flags WHERE id = $1`, [flagId]);
      if (existing.rowCount === 0) {
        return res.status(404).json({ error: 'Security flag not found.' });
      }
      const row = existing.rows[0];
      const nextStatus =
        req.body?.status !== undefined && SECURITY_STATUSES.includes(req.body.status)
          ? req.body.status
          : row.status;
      if (req.body?.status !== undefined && !SECURITY_STATUSES.includes(req.body.status)) {
        return res.status(400).json({ error: 'Invalid status value.' });
      }
      const nextNotes =
        req.body?.adminNotes !== undefined
          ? String(req.body.adminNotes).slice(0, 1000)
          : row.admin_notes;

      const updated = await pool.query(
        `
        UPDATE ai_security_flags
        SET status = $1,
            admin_notes = $2,
            reviewed_by = $3,
            reviewed_at = NOW(),
            updated_at = NOW()
        WHERE id = $4
        RETURNING *
        `,
        [nextStatus, nextNotes, String(req.user.id), flagId]
      );
      return res.json({ flag: rowToFlag(updated.rows[0]) });
    } catch (err) {
      console.error('[admin/ai-security-flags PATCH]', err.message);
      return res.status(500).json({ error: 'Could not update AI security flag.' });
    }
  });
}
