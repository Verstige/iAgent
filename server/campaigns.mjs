import { campaignWriteGate } from './campaignAccess.mjs';
import { requireStarterAccess } from './billing.mjs';
import crypto from 'node:crypto';
import { getAgencyKey } from './agencySettings.mjs';
import { emitNotificationSafely } from './notifications.mjs';
import { formatStageLabel, resolveStageLabelMap } from './kanbanColumns.mjs';
import { DNC_TAGS, isSuppressed, recordDncSuppression } from './dncSuppression.mjs';

const makeId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;

export const MAX_RECURSION_DEPTH = 3;
export const DEFAULT_COOLDOWN_MINUTES = 5;
export const DEFAULT_MAX_RUNS_PER_DAY = 250;

export const PIPELINE_STAGE_LABELS = {
  new_lead: 'New Lead',
  ai_call_center: 'AI Call Center',
  follow_up: 'Follow-Up',
  quoted: 'Quoted',
  app_submitted: 'App Submitted',
  pending_uw: 'Pending UW',
  issued: 'Issued / In Force',
  contacted: 'Contacted',
};

export const TRIGGER_TYPES = [
  'kanban_transition',
  'new_lead',
  'appointment_booked',
  'policy_issued',
  'tag_added',
  'no_reply_timeout',
];

export const ACTION_TYPES = [
  'send_sms',
  'send_email',
  'ai_voice_call',
  'add_tag',
  'remove_tag',
  'move_stage',
  'create_task',
  'notify_user',
  'wait_delay',
  'enroll_drip',
];

export const CURATED_TEMPLATES = [
  {
    id: 'tpl_auto_quoted_followup',
    kind: 'automation',
    category: 'Pipeline',
    name: 'Kanban → Quoted Follow-Up',
    description: 'Automatically SMS recap, wait 2 days, then create a check-in call task when a lead moves to Quoted.',
    trigger: { type: 'kanban_transition', fromStage: 'any', toStage: 'quoted' },
    conditions: { match: 'all', rules: [{ field: 'has_phone', operator: 'is_true', value: '' }] },
    actions: [
      { id: 'a1', type: 'send_sms', config: { message: 'Hi {{firstName}}, I just sent over your personalized quote options. Any questions I can clear up today?' }, onError: 'continue' },
      { id: 'a2', type: 'wait_delay', config: { duration: 2, unit: 'days' }, onError: 'stop' },
      { id: 'a3', type: 'create_task', config: { title: 'Quote check-in call: {{name}}', dueOffsetDays: 0, priority: 'high', category: 'call' }, onError: 'continue' },
      { id: 'a4', type: 'notify_user', config: { title: 'Quoted follow-up ready', body: '{{name}} has been in Quoted for 48 hours.' }, onError: 'continue' },
    ],
    tags: ['quoted', 'follow-up', 'kanban'],
  },
  {
    id: 'tpl_auto_new_lead_speed',
    kind: 'automation',
    category: 'Speed to Lead',
    name: 'Instant New Lead Speed-to-Lead',
    description: 'Welcome SMS, tag as speed-to-lead, queue AI voice call, and notify the advisor immediately.',
    trigger: { type: 'new_lead' },
    conditions: { match: 'all', rules: [{ field: 'has_phone', operator: 'is_true', value: '' }] },
    actions: [
      { id: 'a1', type: 'add_tag', config: { tag: 'speed-to-lead' }, onError: 'continue' },
      { id: 'a2', type: 'send_sms', config: { message: 'Hi {{firstName}}, thanks for requesting coverage info! {{agentName}} here — is now a good time for a quick 5-min call?' }, onError: 'continue' },
      { id: 'a3', type: 'ai_voice_call', config: { objective: 'Qualify coverage need and book advisor consultation.' }, onError: 'continue' },
      { id: 'a4', type: 'notify_user', config: { title: 'New lead triggered workflow', body: '{{name}} received instant SMS + AI call queue.' }, onError: 'continue' },
    ],
    tags: ['new-lead', 'ai-call', 'sms'],
  },
  {
    id: 'tpl_auto_pending_uw',
    kind: 'automation',
    category: 'Underwriting',
    name: 'Pending UW Requirement Chaser',
    description: 'When a client enters Pending UW, create a verification task and check in by email and SMS after 3 days.',
    trigger: { type: 'kanban_transition', fromStage: 'any', toStage: 'pending_uw' },
    conditions: { match: 'all', rules: [] },
    actions: [
      { id: 'a1', type: 'create_task', config: { title: 'Check UW requirements: {{name}}', dueOffsetDays: 1, priority: 'high', category: 'uw_check' }, onError: 'continue' },
      { id: 'a2', type: 'send_email', config: { subject: 'Your application update', body: 'Hi {{firstName}}, your application is now with underwriting. I will monitor it closely and update you right away.' }, onError: 'continue' },
      { id: 'a3', type: 'wait_delay', config: { duration: 3, unit: 'days' }, onError: 'stop' },
      { id: 'a4', type: 'send_sms', config: { message: 'Quick update {{firstName}} — still tracking your approval with underwriting. Reach out anytime!' }, onError: 'continue' },
    ],
    tags: ['underwriting', 'kanban', 'email'],
  },
  {
    id: 'tpl_auto_issued_welcome',
    kind: 'automation',
    category: 'Retention',
    name: 'Policy Issued Welcome & Referral',
    description: 'Celebrate issued policies with a VIP tag, thank-you email, draft verification task, and 14-day referral SMS.',
    trigger: { type: 'policy_issued' },
    conditions: { match: 'all', rules: [] },
    actions: [
      { id: 'a1', type: 'add_tag', config: { tag: 'vip-client' }, onError: 'continue' },
      { id: 'a2', type: 'send_email', config: { subject: 'Welcome — your coverage is active!', body: 'Congratulations {{firstName}}! Your policy is officially in force. Save my contact for annual reviews.' }, onError: 'continue' },
      { id: 'a3', type: 'create_task', config: { title: 'Verify first draft: {{name}}', dueOffsetDays: 30, priority: 'medium', category: 'draft_verify' }, onError: 'continue' },
      { id: 'a4', type: 'wait_delay', config: { duration: 14, unit: 'days' }, onError: 'stop' },
      { id: 'a5', type: 'send_sms', config: { message: 'Hi {{firstName}}, checking in to make sure you received your policy packet! Know anyone else who needs protection?' }, onError: 'continue' },
    ],
    tags: ['issued', 'retention', 'referral'],
  },
  {
    id: 'tpl_auto_appt_confirm',
    kind: 'automation',
    category: 'Appointments',
    name: 'Appointment Booked Confirmation',
    description: 'Send instant booking confirmation SMS + email and tag the lead when a public appointment is scheduled.',
    trigger: { type: 'appointment_booked' },
    conditions: { match: 'all', rules: [] },
    actions: [
      { id: 'a1', type: 'add_tag', config: { tag: 'appt-booked' }, onError: 'continue' },
      { id: 'a2', type: 'send_sms', config: { message: 'Confirmed! Looking forward to speaking with you, {{firstName}}. Reply here if you need to reschedule.' }, onError: 'continue' },
      { id: 'a3', type: 'create_task', config: { title: 'Prep quote before call: {{name}}', dueOffsetDays: 0, priority: 'high', category: 'call' }, onError: 'continue' },
    ],
    tags: ['booking', 'confirmation'],
  },
  {
    id: 'tpl_auto_noreply_rescue',
    kind: 'automation',
    category: 'Re-engagement',
    name: '48-Hour No-Reply Rescue',
    description: 'When a lead goes quiet for 48 hours, move to Follow-Up, enroll in drip, and trigger a soft check-in.',
    trigger: { type: 'no_reply_timeout', timeoutHours: 48, stage: 'ai_call_center' },
    conditions: { match: 'all', rules: [{ field: 'tag', operator: 'not_contains', value: 'dnc' }] },
    actions: [
      { id: 'a1', type: 'move_stage', config: { toStage: 'follow_up' }, onError: 'continue' },
      { id: 'a2', type: 'send_sms', config: { message: 'Hi {{firstName}}, still hoping to help lock in the best rate for your family. Reply YES when you have 2 minutes.' }, onError: 'continue' },
      { id: 'a3', type: 'add_tag', config: { tag: 're-engaged' }, onError: 'continue' },
    ],
    tags: ['timeout', 're-engage', 'sms'],
  },
  {
    id: 'tpl_auto_tag_veteran',
    kind: 'automation',
    category: 'Segmentation',
    name: 'Veteran Tag Priority Review',
    description: 'Triggers when the veteran tag is added: sends tailored benefits review message and creates advisor task.',
    trigger: { type: 'tag_added', tag: 'veteran' },
    conditions: { match: 'all', rules: [] },
    actions: [
      { id: 'a1', type: 'send_sms', config: { message: 'Thank you for your service, {{firstName}}! Let’s review your SGLI/VGLI and private coverage options together.' }, onError: 'continue' },
      { id: 'a2', type: 'create_task', config: { title: 'Veteran benefits review: {{name}}', dueOffsetDays: 1, priority: 'high', category: 'follow_up' }, onError: 'continue' },
    ],
    tags: ['veteran', 'tag'],
  },
  {
    id: 'tpl_drip_fe_7day',
    kind: 'drip',
    category: 'Final Expense',
    name: '7-Day Final Expense Follow-Up',
    description: 'Balanced AI call + SMS cadence built for fresh inbound final expense leads with A/B subject testing.',
    triggerStage: 'ai_call_center',
    steps: [
      { day: 0, channel: 'call', action: 'AI Outbound Call (Initial Contact)' },
      { day: 0, channel: 'sms', action: 'Missed-Call Text-Back if unanswered' },
      { day: 2, channel: 'call', action: 'AI Follow-Up Call' },
      { day: 4, channel: 'email', action: 'Benefit Comparison & Carrier Ratings Email' },
      { day: 7, channel: 'sms', action: 'Friendly Breakup Check-In Text' },
    ],
    abTest: {
      enabled: true,
      splitPct: 50,
      variantA: { label: 'Warm & Direct', message: 'Hi {{firstName}}, quick question on your final expense quote request.' },
      variantB: { label: 'Rate Lock Angle', message: 'Hi {{firstName}}, rates depend on age — want to lock in today’s option?' },
    },
    tags: ['final-expense', '7-day', 'multi-channel'],
  },
  {
    id: 'tpl_drip_missed_rescue',
    kind: 'drip',
    category: 'Speed to Lead',
    name: 'Missed-Call Rapid Rescue',
    description: 'Tight 48-hour recovery loop for unanswered outbound and inbound callbacks.',
    triggerStage: 'ai_call_center',
    steps: [
      { day: 0, channel: 'sms', action: 'Instant Missed-Call Text-Back' },
      { day: 1, channel: 'call', action: 'Second Attempt AI Voice Call' },
      { day: 2, channel: 'sms', action: 'Schedule-a-Time Quick Reply SMS' },
    ],
    tags: ['missed-call', 'rescue'],
  },
  {
    id: 'tpl_drip_quote_warmup',
    kind: 'drip',
    category: 'Pipeline',
    name: 'Quote Warm-Up Cadence',
    description: 'Gentle 10-day nurture after presenting carrier options to keep momentum high.',
    triggerStage: 'quoted',
    steps: [
      { day: 1, channel: 'sms', action: 'Quote Summary Recap SMS' },
      { day: 3, channel: 'call', action: 'Questions & Options Check-In Call' },
      { day: 6, channel: 'email', action: 'Family Protection Case Study Email' },
      { day: 10, channel: 'sms', action: 'Open-Door Check-In Text' },
    ],
    tags: ['quoted', 'nurture'],
  },
  {
    id: 'tpl_drip_mp_mortgage',
    kind: 'drip',
    category: 'Mortgage Protection',
    name: 'Mortgage Protection 14-Day Drip',
    description: 'Educates homeowners on living benefits and ROP term with multi-touch outreach.',
    triggerStage: 'new_lead',
    steps: [
      { day: 0, channel: 'sms', action: 'Mortgage Protection Intro Text' },
      { day: 1, channel: 'call', action: 'AI Discovery Call (Homeowner Profile)' },
      { day: 5, channel: 'email', action: 'Return-of-Premium vs Living Benefits Guide' },
      { day: 10, channel: 'call', action: 'Advisor Options Review Call' },
      { day: 14, channel: 'sms', action: 'Final Coverage Check-In' },
    ],
    tags: ['mortgage-protection', 'homeowner'],
  },
  {
    id: 'tpl_funnel_quote_social',
    kind: 'funnel',
    category: 'Capture',
    name: '60-Second Social Bio Quote Funnel',
    description: 'High-converting mobile quote link paired with an instant speed-to-lead webhook route.',
    funnelPath: '/quote',
    tags: ['funnel', 'social', 'quote'],
  },
  {
    id: 'tpl_funnel_booking_direct',
    kind: 'funnel',
    category: 'Capture',
    name: 'Direct Advisor Booking Funnel',
    description: 'Self-service calendar scheduler that drops confirmed leads right into AI Call Center.',
    funnelPath: '/book',
    tags: ['funnel', 'calendar', 'booking'],
  },
];

export function isLeaderOrAdmin(user) {
  return Boolean(
    user?.isAdmin ||
    user?.isLeader ||
    user?.role === 'owner' ||
    user?.role === 'leader'
  );
}

export function getUserAgencyKey(user) {
  return getAgencyKey(user?.agencyName || 'Independent Agency');
}

export function canManageCampaignRecord(user, record) {
  if (!user || !record) return false;
  if (user.isAdmin) return true;
  if (record.owner_id === user.id) return true;
  // Agency leaders can manage agency-shared records inside their OWN agency only
  if (
    isLeaderOrAdmin(user) &&
    record.visibility === 'agency' &&
    record.agency_key === getUserAgencyKey(user)
  ) {
    return true;
  }
  return false;
}

export function canViewCampaignRecord(user, record) {
  if (!user || !record) return false;
  if (user.isAdmin) return true;
  if (record.owner_id === user.id) return true;
  if (record.visibility === 'agency' && record.agency_key === getUserAgencyKey(user)) {
    return true;
  }
  return false;
}

export async function initCampaignsSchema(pool) {
  if (!pool) return;

  // Ensure base drip_campaigns table exists before safe additive migrations
  await pool.query(`
    CREATE TABLE IF NOT EXISTS drip_campaigns (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      name TEXT NOT NULL,
      trigger_stage TEXT NOT NULL DEFAULT 'ai_call_center',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      steps JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE drip_campaigns ADD COLUMN IF NOT EXISTS agency_key TEXT NOT NULL DEFAULT 'default';
    ALTER TABLE drip_campaigns ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'private';
    ALTER TABLE drip_campaigns ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
    ALTER TABLE drip_campaigns ADD COLUMN IF NOT EXISTS schedule JSONB NOT NULL DEFAULT '{"enabled":false,"startHour":9,"endHour":19,"timezone":"America/New_York","days":[1,2,3,4,5]}'::jsonb;
    ALTER TABLE drip_campaigns ADD COLUMN IF NOT EXISTS audience JSONB NOT NULL DEFAULT '{"includeTags":[],"excludeTags":[],"stages":[],"states":[],"goals":[]}'::jsonb;
    ALTER TABLE drip_campaigns ADD COLUMN IF NOT EXISTS ab_test JSONB NOT NULL DEFAULT '{"enabled":false,"splitPct":50}'::jsonb;
    ALTER TABLE drip_campaigns ADD COLUMN IF NOT EXISTS metrics JSONB NOT NULL DEFAULT '{"enrolled":0,"sent":0,"replies":0,"appointments":0,"issued":0,"conversions":0,"variantA":{},"variantB":{}}'::jsonb;
    ALTER TABLE drip_campaigns ADD COLUMN IF NOT EXISTS shared_by_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE drip_campaigns ADD COLUMN IF NOT EXISTS cloned_from_id TEXT;

    CREATE INDEX IF NOT EXISTS idx_drip_campaigns_agency ON drip_campaigns(agency_key, visibility);
    CREATE INDEX IF NOT EXISTS idx_drip_campaigns_owner ON drip_campaigns(owner_id);

    CREATE TABLE IF NOT EXISTS campaign_automations (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      agency_key TEXT NOT NULL DEFAULT 'default',
      visibility TEXT NOT NULL DEFAULT 'private',
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      trigger_config JSONB NOT NULL DEFAULT '{"type":"kanban_transition","fromStage":"any","toStage":"quoted"}'::jsonb,
      conditions_config JSONB NOT NULL DEFAULT '{"match":"all","rules":[]}'::jsonb,
      actions_config JSONB NOT NULL DEFAULT '[]'::jsonb,
      schedule JSONB NOT NULL DEFAULT '{"enabled":false,"startHour":9,"endHour":19,"timezone":"America/New_York","days":[1,2,3,4,5]}'::jsonb,
      audience JSONB NOT NULL DEFAULT '{"includeTags":[],"excludeTags":[],"stages":[],"states":[],"goals":[]}'::jsonb,
      ab_test JSONB NOT NULL DEFAULT '{"enabled":false,"splitPct":50}'::jsonb,
      safety JSONB NOT NULL DEFAULT '{"cooldownMinutes":5,"maxRunsPerDay":250,"maxDepth":3}'::jsonb,
      metrics JSONB NOT NULL DEFAULT '{"runs":0,"succeeded":0,"failed":0,"skipped":0,"loopBlocked":0,"conversions":0,"replies":0,"appointments":0,"issued":0}'::jsonb,
      shared_by_name TEXT NOT NULL DEFAULT '',
      cloned_from_id TEXT,
      last_run_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_campaign_automations_owner ON campaign_automations(owner_id);
    CREATE INDEX IF NOT EXISTS idx_campaign_automations_agency ON campaign_automations(agency_key, visibility);
    CREATE INDEX IF NOT EXISTS idx_campaign_automations_active ON campaign_automations(active);

    CREATE TABLE IF NOT EXISTS automation_runs (
      id TEXT PRIMARY KEY,
      automation_id TEXT NOT NULL,
      automation_name TEXT NOT NULL DEFAULT '',
      owner_id TEXT NOT NULL,
      agency_key TEXT NOT NULL DEFAULT 'default',
      client_id TEXT,
      client_name TEXT NOT NULL DEFAULT '',
      trigger_type TEXT NOT NULL,
      trigger_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'completed',
      is_test BOOLEAN NOT NULL DEFAULT FALSE,
      variant TEXT,
      depth INTEGER NOT NULL DEFAULT 0,
      step_results JSONB NOT NULL DEFAULT '[]'::jsonb,
      error_message TEXT NOT NULL DEFAULT '',
      duration_ms INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_automation_runs_owner ON automation_runs(owner_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_automation_runs_automation ON automation_runs(automation_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_automation_runs_agency ON automation_runs(agency_key, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_automation_runs_client ON automation_runs(client_id, automation_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS automation_delayed_jobs (
      id TEXT PRIMARY KEY,
      automation_id TEXT NOT NULL,
      run_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      agency_key TEXT NOT NULL DEFAULT 'default',
      client_id TEXT,
      client_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      remaining_actions JSONB NOT NULL DEFAULT '[]'::jsonb,
      context_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      due_at TIMESTAMPTZ NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      error_message TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      processed_at TIMESTAMPTZ
    );

    CREATE INDEX IF NOT EXISTS idx_delayed_jobs_due ON automation_delayed_jobs(status, due_at);

    CREATE TABLE IF NOT EXISTS campaign_enrollments (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      agency_key TEXT NOT NULL DEFAULT 'default',
      client_id TEXT,
      client_name TEXT NOT NULL DEFAULT '',
      client_phone TEXT NOT NULL DEFAULT '',
      variant TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      source TEXT NOT NULL DEFAULT 'manual',
      enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_campaign_enrollments_campaign ON campaign_enrollments(campaign_id);
  `);
}

// ---------------------------------------------------------------------------
// Template interpolation & condition evaluation (pure, testable helpers)
// ---------------------------------------------------------------------------

export function interpolateTemplate(text, { client = {}, agent = {}, event = {} } = {}) {
  const fullName = String(client.name || event.clientName || 'there').trim();
  const firstName = fullName.split(/\s+/)[0] || 'there';
  const stageLabels = event.stageLabels || PIPELINE_STAGE_LABELS;
  const resolveLabel = (id) =>
    id ? (stageLabels[id] || PIPELINE_STAGE_LABELS[id] || formatStageLabel(id, stageLabels)) : '';
  const vars = {
    name: fullName,
    firstName,
    first_name: firstName,
    phone: String(client.phone || event.clientPhone || ''),
    email: String(client.email || event.clientEmail || ''),
    state: String(client.state || event.state || ''),
    stage: resolveLabel(client.stage || event.toStage),
    fromStage: resolveLabel(event.fromStage),
    toStage: resolveLabel(event.toStage),
    goal: String(client.goal || '').replace(/_/g, ' '),
    agentName: String(agent.name || 'Your Advisor'),
    agencyName: String(agent.agencyName || 'Vithena Financial'),
    bookingUrl: agent.bookingUrl || '',
    quoteUrl: agent.quoteUrl || '',
  };
  return String(text || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key) =>
    vars[key] !== undefined ? String(vars[key]) : ''
  );
}

export function normalizeTags(raw) {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map((t) => String(t || '').trim().toLowerCase()).filter(Boolean)));
  }
  if (typeof raw === 'string') {
    return Array.from(new Set(raw.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean)));
  }
  return [];
}

export function matchesTrigger(triggerConfig = {}, event = {}) {
  const type = String(triggerConfig.type || '').trim();
  if (!type || type !== event.type) return false;

  if (type === 'kanban_transition') {
    const wantFrom = String(triggerConfig.fromStage || 'any').trim();
    const wantTo = String(triggerConfig.toStage || 'any').trim();
    const evFrom = String(event.fromStage || '').trim();
    const evTo = String(event.toStage || '').trim();
    if (!evTo || evFrom === evTo) return false;
    if (wantFrom && wantFrom !== 'any' && wantFrom !== evFrom) return false;
    if (wantTo && wantTo !== 'any' && wantTo !== evTo) return false;
    return true;
  }

  if (type === 'tag_added') {
    const wantTag = String(triggerConfig.tag || '').trim().toLowerCase();
    const added = normalizeTags(event.addedTags || (event.tag ? [event.tag] : []));
    if (added.length === 0) return false;
    if (!wantTag || wantTag === 'any') return true;
    return added.includes(wantTag);
  }

  if (type === 'no_reply_timeout') {
    const wantStage = String(triggerConfig.stage || 'any').trim();
    if (wantStage && wantStage !== 'any' && event.client?.stage !== wantStage) return false;
    const requiredHours = Math.max(1, Number(triggerConfig.timeoutHours) || 48);
    const hoursSilent = Number(event.hoursSilent ?? requiredHours);
    return hoursSilent >= requiredHours;
  }

  return true;
}

export function evaluateSingleCondition(rule, client = {}, event = {}) {
  const field = String(rule?.field || '').trim();
  const op = String(rule?.operator || 'equals').trim();
  const target = rule?.value;
  const tags = normalizeTags(client.tags);

  const getFieldValue = () => {
    switch (field) {
      case 'stage':
        return String(event.toStage || client.stage || '').toLowerCase();
      case 'from_stage':
        return String(event.fromStage || '').toLowerCase();
      case 'tag':
      case 'tags':
        return tags;
      case 'state':
        return String(client.state || '').toUpperCase();
      case 'goal':
        return String(client.goal || '').toLowerCase();
      case 'source':
        return String(client.source || event.source || '').toLowerCase();
      case 'tobacco':
        return String(client.tobacco || '').toLowerCase();
      case 'coverage_amount':
        return Number(client.coverageAmount || 0);
      case 'monthly_budget':
        return Number(client.monthlyBudget || client.policy?.monthlyPremium || 0);
      case 'age':
        return Number(client.age || 0);
      case 'has_phone':
        return Boolean(String(client.phone || event.clientPhone || '').replace(/\D/g, '').length >= 7);
      case 'has_email':
        return Boolean(String(client.email || event.clientEmail || '').includes('@'));
      default:
        return '';
    }
  };

  const val = getFieldValue();

  if (op === 'is_true') return Boolean(val);
  if (op === 'is_false') return !val;

  if (field === 'tag' || field === 'tags') {
    const needles = normalizeTags(target);
    if (op === 'contains' || op === 'has' || op === 'equals') {
      return needles.some((n) => tags.includes(n));
    }
    if (op === 'not_contains' || op === 'not_has' || op === 'not_equals') {
      return needles.every((n) => !tags.includes(n));
    }
    return true;
  }

  if (typeof val === 'number') {
    const numTarget = Number(target) || 0;
    if (op === 'gt') return val > numTarget;
    if (op === 'gte') return val >= numTarget;
    if (op === 'lt') return val < numTarget;
    if (op === 'lte') return val <= numTarget;
    if (op === 'equals') return val === numTarget;
    if (op === 'not_equals') return val !== numTarget;
    return true;
  }

  const strVal = String(val || '').trim().toLowerCase();
  const strTarget = String(target || '').trim().toLowerCase();
  if (op === 'equals') return strVal === strTarget;
  if (op === 'not_equals') return strVal !== strTarget;
  if (op === 'contains') return strVal.includes(strTarget);
  if (op === 'not_contains') return !strVal.includes(strTarget);
  if (op === 'in') {
    const list = strTarget.split(',').map((s) => s.trim()).filter(Boolean);
    return list.includes(strVal);
  }
  return true;
}

export function evaluateConditions(conditionsConfig = {}, audienceConfig = {}, client = {}, event = {}) {
  const details = [];

  // Audience segmentation check (includeTags, excludeTags, stages, states, goals)
  const clientTags = normalizeTags(client.tags);
  const incTags = normalizeTags(audienceConfig?.includeTags);
  const excTags = normalizeTags(audienceConfig?.excludeTags);
  const audStages = Array.isArray(audienceConfig?.stages) ? audienceConfig.stages.filter(Boolean) : [];
  const audStates = Array.isArray(audienceConfig?.states) ? audienceConfig.states.map((s) => String(s).toUpperCase()).filter(Boolean) : [];
  const audGoals = Array.isArray(audienceConfig?.goals) ? audienceConfig.goals.filter(Boolean) : [];

  if (incTags.length > 0) {
    const pass = incTags.some((t) => clientTags.includes(t));
    details.push({ check: `audience.includeTags (${incTags.join(', ')})`, pass });
    if (!pass) return { passed: false, details };
  }
  if (excTags.length > 0) {
    const hit = excTags.find((t) => clientTags.includes(t));
    const pass = !hit;
    details.push({ check: `audience.excludeTags (${excTags.join(', ')})`, pass });
    if (!pass) return { passed: false, details };
  }
  if (audStages.length > 0) {
    const st = String(event.toStage || client.stage || '');
    const pass = audStages.includes(st);
    details.push({ check: `audience.stages (${audStages.join(', ')})`, pass });
    if (!pass) return { passed: false, details };
  }
  if (audStates.length > 0) {
    const st = String(client.state || '').toUpperCase();
    const pass = audStates.includes(st);
    details.push({ check: `audience.states (${audStates.join(', ')})`, pass });
    if (!pass) return { passed: false, details };
  }
  if (audGoals.length > 0) {
    const gl = String(client.goal || '');
    const pass = audGoals.includes(gl);
    details.push({ check: `audience.goals (${audGoals.join(', ')})`, pass });
    if (!pass) return { passed: false, details };
  }

  // Rule conditions check
  const rules = Array.isArray(conditionsConfig?.rules) ? conditionsConfig.rules.filter((r) => r && r.field) : [];
  if (rules.length === 0) {
    return { passed: true, details };
  }

  const matchMode = conditionsConfig?.match === 'any' ? 'any' : 'all';
  const ruleResults = rules.map((r) => {
    const pass = evaluateSingleCondition(r, client, event);
    details.push({ check: `${r.field} ${r.operator} ${r.value ?? ''}`.trim(), pass });
    return pass;
  });

  const passed = matchMode === 'any' ? ruleResults.some(Boolean) : ruleResults.every(Boolean);
  return { passed, details };
}

export function isWithinSchedule(schedule = {}, now = new Date()) {
  if (!schedule?.enabled) return true;
  try {
    const tz = schedule.timezone || 'America/New_York';
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      hour: 'numeric',
      hour12: false,
    });
    const parts = formatter.formatToParts(now);
    const wdMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const wdStr = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
    const dayNum = wdMap[wdStr] ?? now.getDay();
    const hourRaw = Number(parts.find((p) => p.type === 'hour')?.value ?? now.getHours());
    const hour = hourRaw === 24 ? 0 : hourRaw;

    const allowedDays = Array.isArray(schedule.days) && schedule.days.length > 0 ? schedule.days : [0, 1, 2, 3, 4, 5, 6];
    if (!allowedDays.includes(dayNum)) return false;

    const startHour = Math.max(0, Math.min(23, Number(schedule.startHour ?? 8)));
    const endHour = Math.max(1, Math.min(24, Number(schedule.endHour ?? 20)));
    return hour >= startHour && hour < endHour;
  } catch {
    return true;
  }
}

export function pickAbVariant(abTest = {}, seed = '') {
  if (!abTest?.enabled) return null;
  const splitPct = Math.max(5, Math.min(95, Number(abTest.splitPct ?? 50)));
  const digest = crypto.createHash('sha256').update(String(seed || Math.random())).digest();
  const bucket = digest[0] % 100;
  return bucket < splitPct ? 'A' : 'B';
}

export function computeDelayMs(config = {}) {
  const duration = Math.max(1, Math.min(3650, Number(config.duration) || 1));
  const unit = String(config.unit || 'hours').toLowerCase();
  if (unit === 'minutes' || unit === 'minute' || unit === 'min') return duration * 60_000;
  if (unit === 'days' || unit === 'day') return duration * 86_400_000;
  return duration * 3_600_000;
}

// ---------------------------------------------------------------------------
// Sanitization helpers
// ---------------------------------------------------------------------------

function sanitizeActions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 25)
    .map((a, idx) => ({
      id: String(a?.id || `act_${idx + 1}`),
      type: ACTION_TYPES.includes(a?.type) ? a.type : 'send_sms',
      config: a?.config && typeof a.config === 'object' ? a.config : {},
      onError: a?.onError === 'stop' ? 'stop' : 'continue',
    }));
}

function sanitizeTrigger(raw) {
  const t = raw && typeof raw === 'object' ? raw : {};
  const type = TRIGGER_TYPES.includes(t.type) ? t.type : 'kanban_transition';
  return {
    type,
    fromStage: String(t.fromStage || 'any'),
    toStage: String(t.toStage || (type === 'kanban_transition' ? 'quoted' : 'any')),
    tag: String(t.tag || '').trim(),
    stage: String(t.stage || 'any'),
    timeoutHours: Math.max(1, Math.min(720, Number(t.timeoutHours) || 48)),
  };
}

function sanitizeConditions(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const rules = Array.isArray(c.rules)
    ? c.rules.slice(0, 20).map((r) => ({
        field: String(r?.field || 'stage').trim(),
        operator: String(r?.operator || 'equals').trim(),
        value: r?.value !== undefined ? String(r.value) : '',
      }))
    : [];
  return { match: c.match === 'any' ? 'any' : 'all', rules };
}

function sanitizeSchedule(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const days = Array.isArray(s.days)
    ? s.days.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
    : [1, 2, 3, 4, 5];
  return {
    enabled: Boolean(s.enabled),
    startHour: Math.max(0, Math.min(23, Number(s.startHour ?? 9))),
    endHour: Math.max(1, Math.min(24, Number(s.endHour ?? 19))),
    timezone: String(s.timezone || 'America/New_York').slice(0, 64),
    days: days.length > 0 ? days : [1, 2, 3, 4, 5],
    startDate: s.startDate ? String(s.startDate).slice(0, 10) : '',
    endDate: s.endDate ? String(s.endDate).slice(0, 10) : '',
  };
}

function sanitizeAudience(raw) {
  const a = raw && typeof raw === 'object' ? raw : {};
  return {
    includeTags: normalizeTags(a.includeTags),
    excludeTags: normalizeTags(a.excludeTags),
    stages: Array.isArray(a.stages) ? a.stages.map(String).filter(Boolean).slice(0, 12) : [],
    states: Array.isArray(a.states) ? a.states.map((x) => String(x).toUpperCase().slice(0, 2)).filter(Boolean).slice(0, 60) : [],
    goals: Array.isArray(a.goals) ? a.goals.map(String).filter(Boolean).slice(0, 12) : [],
  };
}

function sanitizeAbTest(raw) {
  const ab = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: Boolean(ab.enabled),
    splitPct: Math.max(5, Math.min(95, Number(ab.splitPct ?? 50))),
    variantA: {
      label: String(ab.variantA?.label || 'Variant A').slice(0, 60),
      message: String(ab.variantA?.message || '').slice(0, 1000),
      subject: String(ab.variantA?.subject || '').slice(0, 200),
    },
    variantB: {
      label: String(ab.variantB?.label || 'Variant B').slice(0, 60),
      message: String(ab.variantB?.message || '').slice(0, 1000),
      subject: String(ab.variantB?.subject || '').slice(0, 200),
    },
  };
}

function sanitizeSafety(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    cooldownMinutes: Math.max(0, Math.min(1440, Number(s.cooldownMinutes ?? DEFAULT_COOLDOWN_MINUTES))),
    maxRunsPerDay: Math.max(1, Math.min(5000, Number(s.maxRunsPerDay ?? DEFAULT_MAX_RUNS_PER_DAY))),
    maxDepth: Math.max(1, Math.min(5, Number(s.maxDepth ?? MAX_RECURSION_DEPTH))),
  };
}

// ---------------------------------------------------------------------------
// Action execution engine
// ---------------------------------------------------------------------------

async function sendTwilioSmsIfConfigured({ toNumber, body }) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from || !toNumber) {
    return { simulated: true, status: 'simulated' };
  }
  const params = new URLSearchParams({ From: from, To: toNumber, Body: body });
  const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params,
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Twilio SMS failed (${resp.status}): ${errText.slice(0, 160)}`);
  }
  return { simulated: false, status: 'sent' };
}

async function sendEmailIfConfigured({ toEmail, subject, body }) {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const fromEmail = String(process.env.RESEND_FROM_EMAIL || '').trim();
  if (!apiKey || !fromEmail || !toEmail) {
    if (toEmail && (!apiKey || !fromEmail)) {
      const missing = [];
      if (!apiKey) missing.push('RESEND_API_KEY');
      if (!fromEmail) missing.push('RESEND_FROM_EMAIL');
      console.warn('[campaigns] email skipped (simulated; missing/empty env vars):', { missing });
    }
    return { simulated: true, status: 'simulated' };
  }
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [toEmail],
      subject: subject || 'Update from your advisor',
      text: body || '',
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Email send failed (${resp.status}): ${errText.slice(0, 160)}`);
  }
  const data = await resp.json().catch(() => ({}));
  return { simulated: false, status: 'sent', providerId: data?.id || '' };
}

async function executeActionList(pool, {
  automation,
  actions,
  client,
  owner,
  event,
  variant,
  runId,
  isTest,
  depth,
  seenRuleIds,
  existingSteps = [],
  services = {},
}) {
  const smsSender = services.sendSms || sendTwilioSmsIfConfigured;
  const emailSender = services.sendEmail || sendEmailIfConfigured;
  const stepResults = [...existingSteps];
  let currentClient = { ...client };
  let pausedForDelay = false;
  let errorMessage = '';
  let anyFailed = false;

  const abConfig = automation.ab_test || {};
  const variantOverride = variant && abConfig.enabled
    ? (variant === 'B' ? abConfig.variantB : abConfig.variantA)
    : null;

  for (let i = 0; i < actions.length; i += 1) {
    const action = actions[i];
    const cfg = action.config || {};
    const started = Date.now();
    const stepRecord = {
      index: stepResults.length,
      actionId: action.id,
      type: action.type,
      status: 'completed',
      summary: '',
      error: '',
      durationMs: 0,
    };

    try {
      if (action.type === 'send_sms') {
        const rawMsg = (variantOverride?.message && i === 0) ? variantOverride.message : (cfg.message || 'Hi {{firstName}}, checking in!');
        const body = interpolateTemplate(rawMsg, { client: currentClient, agent: owner, event });
        const toPhone = String(currentClient.phone || event.clientPhone || '').trim();
        if (isTest) {
          stepRecord.status = 'simulated';
          stepRecord.summary = `Would SMS ${toPhone || '(no phone)'}: "${body}"`;
        } else if (!toPhone) {
          stepRecord.status = 'skipped';
          stepRecord.summary = 'Skipped SMS: customer has no phone number.';
        } else if (await isSuppressed(pool, { ownerId: owner.id, clientId: currentClient.id || '', phone: toPhone, email: currentClient.email || '', clientData: currentClient })) {
          stepRecord.status = 'skipped';
          stepRecord.summary = 'Skipped SMS: contact is on shared do-not-contact list.';
        } else {
          const res = await smsSender({ toNumber: toPhone, body, ownerId: owner.id });
          stepRecord.status = res.simulated ? 'simulated' : 'completed';
          stepRecord.summary = `${res.simulated ? 'Simulated' : 'Sent'} SMS to ${toPhone}: "${body.slice(0, 140)}"`;
          if (pool && !isTest) {
            await pool.query(
              `INSERT INTO ai_outreach_messages (id, owner_id, client_id, client_name, client_phone, direction, body, ai_generated, status) VALUES ($1,$2,$3,$4,$5,'outbound',$6,TRUE,$7)`,
              [makeId('msg'), owner.id, currentClient.id || null, currentClient.name || '', toPhone, body, res.simulated ? 'simulated' : 'sent']
            ).catch(() => {});
          }
        }
      } else if (action.type === 'send_email') {
        const rawSubj = (variantOverride?.subject && i === 0) ? variantOverride.subject : (cfg.subject || 'Update from {{agentName}}');
        const rawBody = cfg.body || 'Hi {{firstName}}, wanted to follow up on your coverage options.';
        const subject = interpolateTemplate(rawSubj, { client: currentClient, agent: owner, event });
        const body = interpolateTemplate(rawBody, { client: currentClient, agent: owner, event });
        const toEmail = String(currentClient.email || event.clientEmail || '').trim();
        if (isTest) {
          stepRecord.status = 'simulated';
          stepRecord.summary = `Would email ${toEmail || '(no email)'} · "${subject}"`;
        } else if (!toEmail) {
          stepRecord.status = 'skipped';
          stepRecord.summary = 'Skipped email: customer has no email address.';
        } else {
          const res = await emailSender({ toEmail, subject, body, ownerId: owner.id });
          stepRecord.status = res.simulated ? 'simulated' : 'completed';
          stepRecord.summary = `${res.simulated ? 'Simulated' : 'Sent'} email to ${toEmail}: "${subject}"`;
        }
      } else if (action.type === 'ai_voice_call') {
        const objective = interpolateTemplate(cfg.objective || 'Follow up on coverage options.', { client: currentClient, agent: owner, event });
        const toPhone = String(currentClient.phone || event.clientPhone || '').trim();
        if (isTest) {
          stepRecord.status = 'simulated';
          stepRecord.summary = `Would queue AI voice call to ${toPhone || '(no phone)'} — "${objective}"`;
        } else if (!toPhone) {
          stepRecord.status = 'skipped';
          stepRecord.summary = 'Skipped AI call: customer has no phone number.';
        } else if (await isSuppressed(pool, { ownerId: owner.id, clientId: currentClient.id || '', phone: toPhone, email: currentClient.email || '', clientData: currentClient })) {
          stepRecord.status = 'skipped';
          stepRecord.summary = 'Skipped AI call: contact is on shared do-not-contact list.';
        } else {
          await pool.query(
            `INSERT INTO ai_outreach_queue (id, owner_id, client_id, client_name, client_phone, client_email, pipeline_stage, status) VALUES ($1,$2,$3,$4,$5,$6,$7,'pending') ON CONFLICT (owner_id, client_id) DO NOTHING`,
            [makeId('q'), owner.id, currentClient.id || makeId('c'), currentClient.name || 'Lead', toPhone, currentClient.email || '', currentClient.stage || 'ai_call_center']
          ).catch(() => {});
          stepRecord.summary = `Queued AI voice call to ${toPhone}: "${objective.slice(0, 120)}"`;
        }
      } else if (action.type === 'add_tag') {
        const tagsToAdd = normalizeTags(cfg.tag || cfg.tags);
        if (tagsToAdd.length === 0) {
          stepRecord.status = 'skipped';
          stepRecord.summary = 'No tag specified.';
        } else {
          const merged = Array.from(new Set([...normalizeTags(currentClient.tags), ...tagsToAdd]));
          currentClient.tags = merged;
          if (isTest) {
            stepRecord.status = 'simulated';
            stepRecord.summary = `Would add tag(s): ${tagsToAdd.join(', ')}`;
          } else if (currentClient.id) {
            await pool.query(
              `UPDATE clients SET data = jsonb_set(data, '{tags}', $2::jsonb), updated_at = NOW() WHERE id = $1`,
              [currentClient.id, JSON.stringify(merged)]
            );
            stepRecord.summary = `Added tag(s): ${tagsToAdd.join(', ')}`;
            if (tagsToAdd.some((t) => DNC_TAGS.includes(String(t).toLowerCase()))) {
              await recordDncSuppression(pool, {
                ownerId: owner.id,
                clientId: currentClient.id,
                phone: currentClient.phone || '',
                email: currentClient.email || '',
                sourceChannel: 'campaign',
                reason: `campaign_tag:${tagsToAdd.join(',')}`,
              });
            }
          }
        }
      } else if (action.type === 'remove_tag') {
        const tagsToRemove = normalizeTags(cfg.tag || cfg.tags);
        const filtered = normalizeTags(currentClient.tags).filter((t) => !tagsToRemove.includes(t));
        currentClient.tags = filtered;
        if (isTest) {
          stepRecord.status = 'simulated';
          stepRecord.summary = `Would remove tag(s): ${tagsToRemove.join(', ')}`;
        } else if (currentClient.id) {
          await pool.query(
            `UPDATE clients SET data = jsonb_set(data, '{tags}', $2::jsonb), updated_at = NOW() WHERE id = $1`,
            [currentClient.id, JSON.stringify(filtered)]
          );
          stepRecord.summary = `Removed tag(s): ${tagsToRemove.join(', ')}`;
        }
      } else if (action.type === 'move_stage') {
        const targetStage = String(cfg.toStage || '').trim();
        const prevStage = String(currentClient.stage || '');
        const stageLabels = event.stageLabels || PIPELINE_STAGE_LABELS;
        const targetLabel = stageLabels[targetStage] || PIPELINE_STAGE_LABELS[targetStage] || formatStageLabel(targetStage, stageLabels);
        const prevLabel = stageLabels[prevStage] || PIPELINE_STAGE_LABELS[prevStage] || formatStageLabel(prevStage, stageLabels);
        if (!targetStage) {
          stepRecord.status = 'skipped';
          stepRecord.summary = 'No target stage configured.';
        } else if (prevStage === targetStage) {
          stepRecord.status = 'skipped';
          stepRecord.summary = `Already in ${targetLabel}.`;
        } else if (isTest) {
          currentClient.stage = targetStage;
          stepRecord.status = 'simulated';
          stepRecord.summary = `Would move stage: ${prevLabel || '—'} → ${targetLabel}`;
        } else if (currentClient.id) {
          const updatedData = {
            ...currentClient,
            stage: targetStage,
            updatedAt: new Date().toISOString(),
            activity: [
              {
                id: makeId('act'),
                type: 'stage',
                text: `Automation "${automation.name}" moved stage to ${targetLabel}.`,
                timestamp: new Date().toISOString(),
              },
              ...(Array.isArray(currentClient.activity) ? currentClient.activity.slice(0, 49) : []),
            ],
          };
          await pool.query(
            `UPDATE clients SET data = $2::jsonb, updated_at = NOW() WHERE id = $1`,
            [currentClient.id, JSON.stringify(updatedData)]
          );
          currentClient = updatedData;
          stepRecord.summary = `Moved stage to ${targetLabel}`;

          // Fire downstream transition with loop protection!
          const nextDepth = depth + 1;
          const maxDepth = Number(automation.safety?.maxDepth ?? MAX_RECURSION_DEPTH);
          if (nextDepth <= maxDepth) {
            await evaluateAutomationsForEvent(pool, {
              type: 'kanban_transition',
              ownerId: owner.id,
              agencyKey: automation.agency_key,
              client: currentClient,
              fromStage: prevStage,
              toStage: targetStage,
              stageLabels,
              depth: nextDepth,
              seenRuleIds: [...seenRuleIds, automation.id],
              services,
            });
          } else {
            stepRecord.summary += ` (stopped cascade at max depth ${maxDepth})`;
          }
        }
      } else if (action.type === 'create_task') {
        const title = interpolateTemplate(cfg.title || 'Follow up with {{name}}', { client: currentClient, agent: owner, event });
        const offsetDays = Math.max(0, Math.min(365, Number(cfg.dueOffsetDays ?? 0)));
        const dueDate = new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
        const priority = ['high', 'medium', 'low'].includes(cfg.priority) ? cfg.priority : 'medium';
        const category = ['call', 'follow_up', 'application', 'uw_check', 'draft_verify', 'general'].includes(cfg.category) ? cfg.category : 'follow_up';
        if (isTest) {
          stepRecord.status = 'simulated';
          stepRecord.summary = `Would create ${priority} task "${title}" due ${dueDate}`;
        } else {
          const taskId = makeId('task');
          const taskObj = {
            id: taskId,
            title,
            clientId: currentClient.id || undefined,
            dueDate,
            priority,
            category,
            completed: false,
            notes: `Created by automation: ${automation.name}`,
            createdAt: new Date().toISOString(),
          };
          await pool.query(
            `INSERT INTO tasks (id, owner_id, data, updated_at) VALUES ($1,$2,$3::jsonb,NOW())`,
            [taskId, owner.id, JSON.stringify(taskObj)]
          );
          stepRecord.summary = `Created task "${title}" due ${dueDate}`;
        }
      } else if (action.type === 'notify_user') {
        const title = interpolateTemplate(cfg.title || 'Automation update: {{name}}', { client: currentClient, agent: owner, event });
        const body = interpolateTemplate(cfg.body || 'Triggered by {{stage}}.', { client: currentClient, agent: owner, event });
        if (isTest) {
          stepRecord.status = 'simulated';
          stepRecord.summary = `Would notify advisor: "${title}" — ${body}`;
        } else {
          await emitNotificationSafely(pool, {
            userId: owner.id,
            category: 'workflows',
            eventType: 'workflow.automation_triggered',
            title,
            body,
            deepLinkTab: 'campaigns',
            deepLinkEntityType: 'automation',
            deepLinkEntityId: automation.id,
            severity: 'info',
            meta: { subTab: 'automations', runId },
          });
          stepRecord.summary = `Sent notification: "${title}"`;
        }
      } else if (action.type === 'wait_delay') {
        const delayMs = computeDelayMs(cfg);
        const label = `${cfg.duration || 1} ${cfg.unit || 'hours'}`;
        const remaining = actions.slice(i + 1);
        if (isTest) {
          stepRecord.status = 'simulated';
          stepRecord.summary = `Would wait ${label} before continuing (${remaining.length} step${remaining.length === 1 ? '' : 's'} remaining)`;
        } else if (remaining.length > 0) {
          const dueAt = new Date(Date.now() + delayMs).toISOString();
          await pool.query(
            `
            INSERT INTO automation_delayed_jobs
              (id, automation_id, run_id, owner_id, agency_key, client_id, client_snapshot, remaining_actions, context_json, due_at, status)
            VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10,'pending')
            `,
            [
              makeId('job'),
              automation.id,
              runId,
              owner.id,
              automation.agency_key,
              currentClient.id || null,
              JSON.stringify(currentClient),
              JSON.stringify(remaining),
              JSON.stringify({ event, variant, depth, seenRuleIds }),
              dueAt,
            ]
          );
          stepRecord.status = 'waiting';
          stepRecord.summary = `Paused for ${label} (resumes ${dueAt.slice(0, 16).replace('T', ' ')} UTC)`;
          stepRecord.durationMs = Date.now() - started;
          stepResults.push(stepRecord);
          pausedForDelay = true;
          break;
        } else {
          stepRecord.summary = `Waited ${label} (final step).`;
        }
      } else if (action.type === 'enroll_drip') {
        const campaignId = String(cfg.campaignId || '').trim();
        if (!campaignId) {
          stepRecord.status = 'skipped';
          stepRecord.summary = 'No drip campaign selected.';
        } else if (isTest) {
          stepRecord.status = 'simulated';
          stepRecord.summary = `Would enroll ${currentClient.name || 'client'} in drip campaign ${campaignId}`;
        } else {
          const dripQ = await pool.query('SELECT * FROM drip_campaigns WHERE id = $1 LIMIT 1', [campaignId]);
          if (dripQ.rowCount === 0) {
            throw new Error(`Drip campaign "${campaignId}" not found.`);
          }
          const dripRow = dripQ.rows[0];
          if (!canViewCampaignRecord(owner, dripRow)) {
            throw new Error(`Not authorized to enroll into drip campaign "${campaignId}".`);
          }
          if (await isSuppressed(pool, { ownerId: owner.id, clientId: currentClient.id || '', phone: currentClient.phone || '', email: currentClient.email || '', clientData: currentClient })) {
            stepRecord.status = 'skipped';
            stepRecord.summary = 'Skipped drip enrollment: contact is on shared do-not-contact list.';
          } else {
            await pool.query(
              `INSERT INTO campaign_enrollments (id, campaign_id, owner_id, agency_key, client_id, client_name, client_phone, variant, status, source) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'active','automation')`,
              [makeId('enr'), campaignId, owner.id, automation.agency_key, currentClient.id || null, currentClient.name || '', currentClient.phone || '', variant]
            );
            await pool.query(
              `UPDATE drip_campaigns SET metrics = jsonb_set(COALESCE(metrics, '{}'::jsonb), '{enrolled}', to_jsonb(COALESCE((metrics->>'enrolled')::int, 0) + 1)), updated_at = NOW() WHERE id = $1`,
              [campaignId]
            );
            stepRecord.summary = `Enrolled in drip campaign "${dripRow.name || campaignId}"`;
          }
        }
      }
    } catch (err) {
      anyFailed = true;
      stepRecord.status = 'failed';
      stepRecord.error = err?.message || String(err);
      stepRecord.summary = `Error: ${stepRecord.error}`;
      errorMessage = errorMessage || stepRecord.error;
      stepRecord.durationMs = Date.now() - started;
      stepResults.push(stepRecord);
      if (action.onError === 'stop') {
        break;
      }
      continue;
    }

    stepRecord.durationMs = Date.now() - started;
    stepResults.push(stepRecord);
  }

  return {
    stepResults,
    pausedForDelay,
    anyFailed,
    errorMessage,
    currentClient,
  };
}

// ---------------------------------------------------------------------------
// Core trigger evaluator (exported for direct hook calls & unit tests)
// ---------------------------------------------------------------------------

export async function evaluateAutomationsForEvent(pool, event = {}) {
  if (!pool || !event?.type || !event?.ownerId) return [];

  const depth = Number(event.depth || 0);
  const seenRuleIds = Array.isArray(event.seenRuleIds) ? event.seenRuleIds : [];
  const client = event.client || {};
  const isTest = Boolean(event.isTest);
  const services = event.services || {};
  const now = event.now instanceof Date ? event.now : new Date();

  let owner = event.owner || null;
  if (!owner) {
    const uq = await pool.query('SELECT id, name, agency_name, role, is_admin, is_leader FROM users WHERE id = $1 LIMIT 1', [event.ownerId]);
    if (uq.rowCount === 0) return [];
    const r = uq.rows[0];
    owner = {
      id: r.id,
      name: r.name,
      agencyName: r.agency_name || 'Independent Agency',
      role: r.role,
      isAdmin: Boolean(r.is_admin),
      isLeader: Boolean(r.is_leader),
    };
  }
  const agencyKey = event.agencyKey || getUserAgencyKey(owner);
  const stageLabels = event.stageLabels || (await resolveStageLabelMap(pool, owner));
  const eventWithLabels = event.stageLabels ? event : { ...event, stageLabels };

  // Strict agency scoping: only own automations + agency-shared automations in SAME agency_key
  const aq = await pool.query(
    `SELECT * FROM campaign_automations WHERE active = TRUE AND (owner_id = $1 OR (visibility = 'agency' AND agency_key = $2))`,
    [owner.id, agencyKey]
  );

  const results = [];

  for (const auto of aq.rows) {
    if (!matchesTrigger(auto.trigger_config || {}, event)) continue;

    const runId = makeId('run');
    const startedAt = Date.now();
    const safety = sanitizeSafety(auto.safety);
    const maxDepth = safety.maxDepth || MAX_RECURSION_DEPTH;

    // 1. Loop / Recursion Guard
    if (seenRuleIds.includes(auto.id) || depth >= maxDepth) {
      await recordRun(pool, {
        id: runId,
        automation: auto,
        ownerId: owner.id,
        agencyKey,
        client,
        event,
        status: 'loop_blocked',
        isTest,
        depth,
        stepResults: [],
        errorMessage: seenRuleIds.includes(auto.id)
          ? `Loop prevented: automation "${auto.name}" already ran in this chain.`
          : `Loop prevented: max recursion depth (${maxDepth}) reached.`,
        durationMs: Date.now() - startedAt,
      });
      await bumpAutomationMetric(pool, auto.id, 'loopBlocked');
      results.push({ automationId: auto.id, runId, status: 'loop_blocked' });
      continue;
    }

    // 2. Cooldown guard (per client + rule)
    if (!isTest && client.id && safety.cooldownMinutes > 0) {
      const recentQ = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM automation_runs WHERE automation_id = $1 AND client_id = $2 AND is_test = FALSE AND status IN ('completed','waiting') AND created_at > $3`,
        [auto.id, client.id, new Date(now.getTime() - safety.cooldownMinutes * 60_000).toISOString()]
      );
      if ((recentQ.rows[0]?.cnt || 0) > 0) {
        await recordRun(pool, {
          id: runId,
          automation: auto,
          ownerId: owner.id,
          agencyKey,
          client,
          event,
          status: 'skipped',
          isTest,
          depth,
          stepResults: [{ index: 0, type: 'guard', status: 'skipped', summary: `Cooldown active (${safety.cooldownMinutes}m window).` }],
          errorMessage: '',
          durationMs: Date.now() - startedAt,
        });
        await bumpAutomationMetric(pool, auto.id, 'skipped');
        results.push({ automationId: auto.id, runId, status: 'skipped', reason: 'cooldown' });
        continue;
      }
    }

    // 3. Daily rate cap guard
    if (!isTest && safety.maxRunsPerDay > 0) {
      const dayStart = new Date(now);
      dayStart.setUTCHours(0, 0, 0, 0);
      const dayQ = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM automation_runs WHERE automation_id = $1 AND is_test = FALSE AND created_at >= $2`,
        [auto.id, dayStart.toISOString()]
      );
      if ((dayQ.rows[0]?.cnt || 0) >= safety.maxRunsPerDay) {
        await recordRun(pool, {
          id: runId,
          automation: auto,
          ownerId: owner.id,
          agencyKey,
          client,
          event,
          status: 'skipped',
          isTest,
          depth,
          stepResults: [{ index: 0, type: 'guard', status: 'skipped', summary: `Daily run cap reached (${safety.maxRunsPerDay}).` }],
          errorMessage: '',
          durationMs: Date.now() - startedAt,
        });
        await bumpAutomationMetric(pool, auto.id, 'skipped');
        results.push({ automationId: auto.id, runId, status: 'skipped', reason: 'daily_cap' });
        continue;
      }
    }

    // 4. Schedule window guard
    if (!isTest && !isWithinSchedule(auto.schedule, now)) {
      await recordRun(pool, {
        id: runId,
        automation: auto,
        ownerId: owner.id,
        agencyKey,
        client,
        event,
        status: 'skipped',
        isTest,
        depth,
        stepResults: [{ index: 0, type: 'schedule', status: 'skipped', summary: 'Outside scheduled send window.' }],
        errorMessage: '',
        durationMs: Date.now() - startedAt,
      });
      await bumpAutomationMetric(pool, auto.id, 'skipped');
      results.push({ automationId: auto.id, runId, status: 'skipped', reason: 'schedule' });
      continue;
    }

    // 5. Audience segmentation & conditions evaluation
    const condEval = evaluateConditions(auto.conditions_config, auto.audience, client, event);
    if (!condEval.passed) {
      await recordRun(pool, {
        id: runId,
        automation: auto,
        ownerId: owner.id,
        agencyKey,
        client,
        event,
        status: 'skipped',
        isTest,
        depth,
        stepResults: condEval.details.map((d, idx) => ({
          index: idx,
          type: 'condition',
          status: d.pass ? 'completed' : 'skipped',
          summary: `${d.check} → ${d.pass ? 'PASS' : 'FAIL'}`,
        })),
        errorMessage: '',
        durationMs: Date.now() - startedAt,
      });
      await bumpAutomationMetric(pool, auto.id, 'skipped');
      results.push({ automationId: auto.id, runId, status: 'skipped', reason: 'conditions' });
      continue;
    }

    // 6. Pick A/B variant if enabled
    const variant = pickAbVariant(auto.ab_test, `${auto.id}:${client.id || event.clientPhone || runId}`);

    // 7. Execute actions
    const execRes = await executeActionList(pool, {
      automation: auto,
      actions: Array.isArray(auto.actions_config) ? auto.actions_config : [],
      client,
      owner,
      event: eventWithLabels,
      variant,
      runId,
      isTest,
      depth,
      seenRuleIds,
      services,
    });

    const finalStatus = isTest
      ? 'test_run'
      : execRes.pausedForDelay
      ? 'waiting'
      : execRes.anyFailed
      ? 'failed'
      : 'completed';

    await recordRun(pool, {
      id: runId,
      automation: auto,
      ownerId: owner.id,
      agencyKey,
      client,
      event,
      status: finalStatus,
      isTest,
      variant,
      depth,
      stepResults: execRes.stepResults,
      errorMessage: execRes.errorMessage,
      durationMs: Date.now() - startedAt,
    });

    if (!isTest) {
      await bumpAutomationMetric(pool, auto.id, finalStatus === 'failed' ? 'failed' : 'succeeded', {
        incrementRuns: true,
        eventType: event.type,
      });
    }

    results.push({ automationId: auto.id, runId, status: finalStatus, variant, stepResults: execRes.stepResults });
  }

  return results;
}

async function recordRun(pool, { id, automation, ownerId, agencyKey, client, event, status, isTest, variant = null, depth = 0, stepResults = [], errorMessage = '', durationMs = 0 }) {
  try {
    await pool.query(
      `
      INSERT INTO automation_runs
        (id, automation_id, automation_name, owner_id, agency_key, client_id, client_name, trigger_type, trigger_payload, status, is_test, variant, depth, step_results, error_message, duration_ms)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14::jsonb,$15,$16)
      `,
      [
        id,
        automation.id,
        automation.name || '',
        ownerId,
        agencyKey,
        client?.id || null,
        String(client?.name || event?.clientName || '').slice(0, 120),
        String(event?.type || 'unknown'),
        JSON.stringify({ fromStage: event?.fromStage || '', toStage: event?.toStage || '', tag: event?.tag || '', source: event?.source || '' }),
        status,
        Boolean(isTest),
        variant,
        depth,
        JSON.stringify(stepResults),
        String(errorMessage || '').slice(0, 500),
        Math.max(0, Number(durationMs) || 0),
      ]
    );
  } catch (err) {
    console.error('[campaigns/recordRun]', err.message);
  }
}

async function bumpAutomationMetric(pool, automationId, field, { incrementRuns = false, eventType = '' } = {}) {
  try {
    const q = await pool.query('SELECT metrics FROM campaign_automations WHERE id = $1 LIMIT 1', [automationId]);
    if (q.rowCount === 0) return;
    const m = { ...(q.rows[0].metrics || {}) };
    if (incrementRuns) m.runs = Number(m.runs || 0) + 1;
    m[field] = Number(m[field] || 0) + 1;
    if (eventType === 'appointment_booked') m.appointments = Number(m.appointments || 0) + 1;
    if (eventType === 'policy_issued') {
      m.issued = Number(m.issued || 0) + 1;
      m.conversions = Number(m.conversions || 0) + 1;
    }
    await pool.query(
      'UPDATE campaign_automations SET metrics = $2::jsonb, last_run_at = NOW(), updated_at = NOW() WHERE id = $1',
      [automationId, JSON.stringify(m)]
    );
  } catch (err) {
    console.error('[campaigns/bumpMetric]', err.message);
  }
}

// ---------------------------------------------------------------------------
// Delayed jobs & timeout scheduler
// ---------------------------------------------------------------------------

export async function processDueDelayedJobs(pool, services = {}) {
  if (!pool) return 0;
  try {
    const q = await pool.query(
      `SELECT * FROM automation_delayed_jobs WHERE status = 'pending' AND due_at <= NOW() ORDER BY due_at ASC LIMIT 25`
    );
    let processed = 0;
    for (const job of q.rows) {
      await pool.query(`UPDATE automation_delayed_jobs SET status = 'processing' WHERE id = $1`, [job.id]);
      const autoQ = await pool.query('SELECT * FROM campaign_automations WHERE id = $1 LIMIT 1', [job.automation_id]);
      const userQ = await pool.query('SELECT id, name, agency_name FROM users WHERE id = $1 LIMIT 1', [job.owner_id]);
      if (autoQ.rowCount === 0 || userQ.rowCount === 0) {
        await pool.query(`UPDATE automation_delayed_jobs SET status = 'cancelled', processed_at = NOW() WHERE id = $1`, [job.id]);
        continue;
      }
      const auto = autoQ.rows[0];
      const owner = { id: userQ.rows[0].id, name: userQ.rows[0].name, agencyName: userQ.rows[0].agency_name || 'Independent Agency' };
      const ctx = job.context_json || {};
      const res = await executeActionList(pool, {
        automation: auto,
        actions: Array.isArray(job.remaining_actions) ? job.remaining_actions : [],
        client: job.client_snapshot || {},
        owner,
        event: ctx.event || { type: 'delayed_resume' },
        variant: ctx.variant || null,
        runId: job.run_id,
        isTest: false,
        depth: Number(ctx.depth || 0),
        seenRuleIds: Array.isArray(ctx.seenRuleIds) ? ctx.seenRuleIds : [auto.id],
        services,
      });
      await pool.query(
        `UPDATE automation_delayed_jobs SET status = $2, error_message = $3, processed_at = NOW() WHERE id = $1`,
        [job.id, res.anyFailed ? 'failed' : 'completed', res.errorMessage || '']
      );
      processed += 1;
    }
    return processed;
  } catch (err) {
    console.error('[campaigns/delayedJobs]', err.message);
    return 0;
  }
}

export function startCampaignsScheduler(pool) {
  if (!pool) return null;
  const interval = setInterval(() => {
    processDueDelayedJobs(pool).catch((err) => console.error('[campaigns/scheduler]', err.message));
  }, 60_000);
  if (typeof interval.unref === 'function') interval.unref();
  return interval;
}

// ---------------------------------------------------------------------------
// Safe helper for hooking triggers from other route modules
// ---------------------------------------------------------------------------

export function triggerAutomationsSafely(pool, event) {
  if (!pool) return;
  evaluateAutomationsForEvent(pool, event).catch((err) => {
    console.error('[campaigns/trigger]', err?.message || err);
  });
}

// ---------------------------------------------------------------------------
// Express API Routes
// ---------------------------------------------------------------------------

export function mountCampaigns(app, pool, requireDb, requireAuth) {
  const paidCampaignView = requireStarterAccess(pool, {
    code: 'campaign_upgrade_required',
    error: 'Campaigns require Starter ($49.99/month) or higher. Growth and above unlock campaign building and automations.',
  });
  // 1. Unified Overview & Analytics
  app.get('/api/campaigns/overview', requireDb, requireAuth, paidCampaignView, async (req, res) => {
    try {
      const agencyKey = getUserAgencyKey(req.user);
      const isLeader = isLeaderOrAdmin(req.user);

      const scopeClause = req.user.isAdmin
        ? ''
        : `WHERE (owner_id = $1 OR (visibility = 'agency' AND agency_key = $2))`;
      const scopeParams = req.user.isAdmin ? [] : [req.user.id, agencyKey];

      const [dripsQ, autosQ, runsQ, bookingsQ, clientsQ] = await Promise.all([
        pool.query(`SELECT * FROM drip_campaigns ${scopeClause} ORDER BY updated_at DESC`, scopeParams),
        pool.query(`SELECT * FROM campaign_automations ${scopeClause} ORDER BY updated_at DESC`, scopeParams),
        pool.query(
          req.user.isAdmin
            ? `SELECT status, COUNT(*)::int AS cnt FROM automation_runs WHERE is_test = FALSE GROUP BY status`
            : isLeader
            ? `SELECT status, COUNT(*)::int AS cnt FROM automation_runs WHERE is_test = FALSE AND agency_key = $1 GROUP BY status`
            : `SELECT status, COUNT(*)::int AS cnt FROM automation_runs WHERE is_test = FALSE AND owner_id = $1 GROUP BY status`,
          req.user.isAdmin ? [] : [isLeader ? agencyKey : req.user.id]
        ),
        pool.query(`SELECT COUNT(*)::int AS cnt FROM public_bookings WHERE agent_id = $1`, [req.user.id]).catch(() => ({ rows: [{ cnt: 0 }] })),
        pool.query(`SELECT data FROM clients WHERE owner_id = $1`, [req.user.id]).catch(() => ({ rows: [] })),
      ]);

      const runsByStatus = {};
      for (const r of runsQ.rows) runsByStatus[r.status] = Number(r.cnt || 0);

      let totalEnrolled = 0;
      let totalReplies = 0;
      let totalAppointments = Number(bookingsQ.rows[0]?.cnt || 0);
      let totalIssued = 0;
      let totalConversions = 0;

      for (const d of dripsQ.rows) {
        const m = d.metrics || {};
        totalEnrolled += Number(m.enrolled || 0);
        totalReplies += Number(m.replies || 0);
        totalAppointments += Number(m.appointments || 0);
        totalIssued += Number(m.issued || 0);
        totalConversions += Number(m.conversions || 0);
      }

      let automationRuns = 0;
      let automationSucceeded = 0;
      let automationFailed = 0;
      let loopBlocked = 0;
      for (const a of autosQ.rows) {
        const m = a.metrics || {};
        automationRuns += Number(m.runs || 0);
        automationSucceeded += Number(m.succeeded || 0);
        automationFailed += Number(m.failed || 0);
        loopBlocked += Number(m.loopBlocked || 0);
        totalIssued += Number(m.issued || 0);
        totalConversions += Number(m.conversions || 0);
      }

      const issuedFromClients = clientsQ.rows.filter(
        (r) => r.data?.stage === 'issued' || r.data?.policy?.status === 'issued'
      ).length;
      const conversionBase = Math.max(totalEnrolled + automationRuns, clientsQ.rows.length, 1);
      const conversionRatePct = Math.min(
        100,
        Math.round(((Math.max(totalIssued, issuedFromClients) + totalConversions) / conversionBase) * 1000) / 10
      );

      const perCampaign = [
        ...dripsQ.rows.map((d) => {
          const m = d.metrics || {};
          const volume = Number(m.enrolled || m.sent || 0);
          const conv = Number(m.issued || m.conversions || 0);
          return {
            id: d.id,
            kind: 'drip',
            name: d.name,
            active: Boolean(d.active),
            visibility: d.visibility || 'private',
            volume,
            replies: Number(m.replies || 0),
            appointments: Number(m.appointments || 0),
            issued: Number(m.issued || 0),
            conversionRatePct: volume > 0 ? Math.round((conv / volume) * 1000) / 10 : 0,
            abEnabled: Boolean(d.ab_test?.enabled),
            abTest: d.ab_test || { enabled: false },
          };
        }),
        ...autosQ.rows.map((a) => {
          const m = a.metrics || {};
          const volume = Number(m.runs || 0);
          const conv = Number(m.issued || m.conversions || 0);
          return {
            id: a.id,
            kind: 'automation',
            name: a.name,
            active: Boolean(a.active),
            visibility: a.visibility || 'private',
            volume,
            replies: Number(m.replies || 0),
            appointments: Number(m.appointments || 0),
            issued: Number(m.issued || 0),
            failed: Number(m.failed || 0),
            loopBlocked: Number(m.loopBlocked || 0),
            conversionRatePct: volume > 0 ? Math.round((conv / volume) * 1000) / 10 : 0,
            abEnabled: Boolean(a.ab_test?.enabled),
            abTest: a.ab_test || { enabled: false },
          };
        }),
      ];

      return res.json({
        summary: {
          totalCampaigns: dripsQ.rowCount + autosQ.rowCount,
          dripCount: dripsQ.rowCount,
          automationCount: autosQ.rowCount,
          activeCount:
            dripsQ.rows.filter((d) => d.active).length +
            autosQ.rows.filter((a) => a.active).length,
          agencySharedCount:
            dripsQ.rows.filter((d) => d.visibility === 'agency').length +
            autosQ.rows.filter((a) => a.visibility === 'agency').length,
          totalEnrolled,
          totalReplies,
          totalAppointments,
          totalIssued: Math.max(totalIssued, issuedFromClients),
          automationRuns,
          automationSucceeded,
          automationFailed,
          loopBlocked,
          conversionRatePct,
          runsByStatus,
        },
        perCampaign,
        permissions: {
          canShareAgency: isLeader,
          canManageAgency: isLeader,
          agencyKey,
        },
      });
    } catch (err) {
      console.error('[campaigns/overview]', err.message);
      return res.status(500).json({ error: 'Could not load campaigns overview.' });
    }
  });

  // 2. Templates Library
  app.get('/api/campaigns/templates', requireDb, requireAuth, paidCampaignView, (_req, res) => {
    return res.json({ templates: CURATED_TEMPLATES });
  });

  // 3. Drip Campaigns (unified + agency scoped + cloning + A/B + scheduling + segmentation)
  app.get('/api/campaigns/drips', requireDb, requireAuth, paidCampaignView, async (req, res) => {
    try {
      const agencyKey = getUserAgencyKey(req.user);
      const q = req.user.isAdmin
        ? await pool.query(`SELECT * FROM drip_campaigns ORDER BY updated_at DESC`)
        : await pool.query(
            `SELECT * FROM drip_campaigns WHERE owner_id = $1 OR (visibility = 'agency' AND agency_key = $2) ORDER BY updated_at DESC`,
            [req.user.id, agencyKey]
          );
      return res.json({
        drips: q.rows.map((row) => ({
          ...row,
          canEdit: canManageCampaignRecord(req.user, row),
          isOwner: row.owner_id === req.user.id,
        })),
      });
    } catch (err) {
      console.error('[campaigns/drips GET]', err.message);
      return res.status(500).json({ error: 'Could not load drip campaigns.' });
    }
  });

  app.post('/api/campaigns/drips', requireDb, requireAuth, campaignWriteGate(pool), async (req, res) => {
    try {
      const b = req.body || {};
      const agencyKey = getUserAgencyKey(req.user);
      const isEditing = Boolean(b.id);
      let id = isEditing ? String(b.id).trim() : makeId('drip');
      let ownerId = req.user.id;
      let existingRow = null;

      if (isEditing) {
        const ex = await pool.query('SELECT * FROM drip_campaigns WHERE id = $1 LIMIT 1', [id]);
        if (ex.rowCount > 0) {
          existingRow = ex.rows[0];
          if (!canManageCampaignRecord(req.user, existingRow)) {
            return res.status(403).json({ error: 'Not authorized to edit this campaign.' });
          }
          ownerId = existingRow.owner_id;
        }
      }

      const wantVisibility = b.visibility === 'agency' ? 'agency' : 'private';
      if (wantVisibility === 'agency' && !isLeaderOrAdmin(req.user)) {
        return res.status(403).json({ error: 'Only agency leaders or admins can share campaigns agency-wide.' });
      }

      const name = String(b.name || 'New Drip Campaign').trim().slice(0, 140);
      const description = String(b.description || '').trim().slice(0, 400);
      const triggerStage = String(b.triggerStage || b.trigger_stage || 'ai_call_center');
      const active = b.active !== false;
      const steps = Array.isArray(b.steps) ? b.steps.slice(0, 30) : [];
      const schedule = sanitizeSchedule(b.schedule);
      const audience = sanitizeAudience(b.audience);
      const abTest = sanitizeAbTest(b.abTest || b.ab_test);
      const sharedByName = wantVisibility === 'agency' ? (req.user.name || 'Leader') : '';
      const clonedFromId = b.clonedFromId ? String(b.clonedFromId) : null;

      const saved = await pool.query(
        `
        INSERT INTO drip_campaigns
          (id, owner_id, agency_key, visibility, name, description, trigger_stage, active, steps, schedule, audience, ab_test, shared_by_name, cloned_from_id, updated_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11::jsonb,$12::jsonb,$13,$14,NOW())
        ON CONFLICT (id) DO UPDATE SET
          visibility = EXCLUDED.visibility,
          name = EXCLUDED.name,
          description = EXCLUDED.description,
          trigger_stage = EXCLUDED.trigger_stage,
          active = EXCLUDED.active,
          steps = EXCLUDED.steps,
          schedule = EXCLUDED.schedule,
          audience = EXCLUDED.audience,
          ab_test = EXCLUDED.ab_test,
          shared_by_name = EXCLUDED.shared_by_name,
          updated_at = NOW()
        RETURNING *
        `,
        [
          id,
          ownerId,
          existingRow?.agency_key || agencyKey,
          wantVisibility,
          name,
          description,
          triggerStage,
          active,
          JSON.stringify(steps),
          JSON.stringify(schedule),
          JSON.stringify(audience),
          JSON.stringify(abTest),
          sharedByName,
          clonedFromId,
        ]
      );

      return res.json({
        ok: true,
        drip: {
          ...saved.rows[0],
          canEdit: true,
          isOwner: saved.rows[0].owner_id === req.user.id,
        },
      });
    } catch (err) {
      console.error('[campaigns/drips POST]', err.message);
      return res.status(500).json({ error: 'Could not save drip campaign.' });
    }
  });

  app.post('/api/campaigns/drips/:id/clone', requireDb, requireAuth, campaignWriteGate(pool), async (req, res) => {
    try {
      const ex = await pool.query('SELECT * FROM drip_campaigns WHERE id = $1 LIMIT 1', [req.params.id]);
      if (ex.rowCount === 0) return res.status(404).json({ error: 'Campaign not found.' });
      const src = ex.rows[0];
      if (!canViewCampaignRecord(req.user, src)) {
        return res.status(403).json({ error: 'Not authorized to clone this campaign.' });
      }
      const newId = makeId('drip');
      const agencyKey = getUserAgencyKey(req.user);
      const saved = await pool.query(
        `
        INSERT INTO drip_campaigns
          (id, owner_id, agency_key, visibility, name, description, trigger_stage, active, steps, schedule, audience, ab_test, cloned_from_id, updated_at)
        VALUES ($1,$2,$3,'private',$4,$5,$6,FALSE,$7::jsonb,$8::jsonb,$9::jsonb,$10::jsonb,$11,NOW())
        RETURNING *
        `,
        [
          newId,
          req.user.id,
          agencyKey,
          `${src.name} (Copy)`.slice(0, 140),
          src.description || '',
          src.trigger_stage,
          JSON.stringify(src.steps || []),
          JSON.stringify(src.schedule || {}),
          JSON.stringify(src.audience || {}),
          JSON.stringify(src.ab_test || {}),
          src.id,
        ]
      );
      return res.status(201).json({ ok: true, drip: { ...saved.rows[0], canEdit: true, isOwner: true } });
    } catch (err) {
      console.error('[campaigns/drips clone]', err.message);
      return res.status(500).json({ error: 'Could not clone campaign.' });
    }
  });

  app.delete('/api/campaigns/drips/:id', requireDb, requireAuth, campaignWriteGate(pool), async (req, res) => {
    try {
      const ex = await pool.query('SELECT * FROM drip_campaigns WHERE id = $1 LIMIT 1', [req.params.id]);
      if (ex.rowCount === 0) return res.json({ ok: true });
      if (!canManageCampaignRecord(req.user, ex.rows[0])) {
        return res.status(403).json({ error: 'Not authorized to delete this campaign.' });
      }
      await pool.query('DELETE FROM drip_campaigns WHERE id = $1', [req.params.id]);
      return res.json({ ok: true });
    } catch (err) {
      console.error('[campaigns/drips DELETE]', err.message);
      return res.status(500).json({ error: 'Could not delete campaign.' });
    }
  });

  // 4. Custom Automations CRUD + Clone + Toggle + Test/Preview Mode
  app.get('/api/campaigns/automations', requireDb, requireAuth, paidCampaignView, async (req, res) => {
    try {
      const agencyKey = getUserAgencyKey(req.user);
      const q = req.user.isAdmin
        ? await pool.query(`SELECT * FROM campaign_automations ORDER BY updated_at DESC`)
        : await pool.query(
            `SELECT * FROM campaign_automations WHERE owner_id = $1 OR (visibility = 'agency' AND agency_key = $2) ORDER BY updated_at DESC`,
            [req.user.id, agencyKey]
          );
      return res.json({
        automations: q.rows.map((row) => ({
          ...row,
          canEdit: canManageCampaignRecord(req.user, row),
          isOwner: row.owner_id === req.user.id,
        })),
      });
    } catch (err) {
      console.error('[campaigns/automations GET]', err.message);
      return res.status(500).json({ error: 'Could not load automations.' });
    }
  });

  app.post('/api/campaigns/automations', requireDb, requireAuth, campaignWriteGate(pool), async (req, res) => {
    try {
      const b = req.body || {};
      const agencyKey = getUserAgencyKey(req.user);
      const isEditing = Boolean(b.id);
      const id = isEditing ? String(b.id).trim() : makeId('auto');
      let ownerId = req.user.id;
      let existingRow = null;

      if (isEditing) {
        const ex = await pool.query('SELECT * FROM campaign_automations WHERE id = $1 LIMIT 1', [id]);
        if (ex.rowCount > 0) {
          existingRow = ex.rows[0];
          if (!canManageCampaignRecord(req.user, existingRow)) {
            return res.status(403).json({ error: 'Not authorized to edit this automation.' });
          }
          ownerId = existingRow.owner_id;
        }
      }

      const wantVisibility = b.visibility === 'agency' ? 'agency' : 'private';
      if (wantVisibility === 'agency' && !isLeaderOrAdmin(req.user)) {
        return res.status(403).json({ error: 'Only agency leaders or admins can share automations agency-wide.' });
      }

      const name = String(b.name || 'New Kanban Automation').trim().slice(0, 140);
      const description = String(b.description || '').trim().slice(0, 400);
      const active = b.active !== false;
      const triggerConfig = sanitizeTrigger(b.trigger || b.trigger_config);
      const conditionsConfig = sanitizeConditions(b.conditions || b.conditions_config);
      const actionsConfig = sanitizeActions(b.actions || b.actions_config);
      const schedule = sanitizeSchedule(b.schedule);
      const audience = sanitizeAudience(b.audience);
      const abTest = sanitizeAbTest(b.abTest || b.ab_test);
      const safety = sanitizeSafety(b.safety);
      const sharedByName = wantVisibility === 'agency' ? (req.user.name || 'Leader') : '';
      const clonedFromId = b.clonedFromId ? String(b.clonedFromId) : null;

      if (actionsConfig.length === 0) {
        return res.status(400).json({ error: 'Add at least one action step to save this automation.' });
      }

      const saved = await pool.query(
        `
        INSERT INTO campaign_automations
          (id, owner_id, agency_key, visibility, name, description, active, trigger_config, conditions_config, actions_config, schedule, audience, ab_test, safety, shared_by_name, cloned_from_id, updated_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,$12::jsonb,$13::jsonb,$14::jsonb,$15,$16,NOW())
        ON CONFLICT (id) DO UPDATE SET
          visibility = EXCLUDED.visibility,
          name = EXCLUDED.name,
          description = EXCLUDED.description,
          active = EXCLUDED.active,
          trigger_config = EXCLUDED.trigger_config,
          conditions_config = EXCLUDED.conditions_config,
          actions_config = EXCLUDED.actions_config,
          schedule = EXCLUDED.schedule,
          audience = EXCLUDED.audience,
          ab_test = EXCLUDED.ab_test,
          safety = EXCLUDED.safety,
          shared_by_name = EXCLUDED.shared_by_name,
          updated_at = NOW()
        RETURNING *
        `,
        [
          id,
          ownerId,
          existingRow?.agency_key || agencyKey,
          wantVisibility,
          name,
          description,
          active,
          JSON.stringify(triggerConfig),
          JSON.stringify(conditionsConfig),
          JSON.stringify(actionsConfig),
          JSON.stringify(schedule),
          JSON.stringify(audience),
          JSON.stringify(abTest),
          JSON.stringify(safety),
          sharedByName,
          clonedFromId,
        ]
      );

      emitNotificationSafely(pool, {
        userId: req.user.id,
        category: 'workflows',
        eventType: 'workflow.automation_saved',
        title: `Automation ${active ? 'active' : 'paused'}: ${name}`,
        body: `${actionsConfig.length} action${actionsConfig.length === 1 ? '' : 's'} · Trigger: ${triggerConfig.type.replace(/_/g, ' ')}`,
        deepLinkTab: 'campaigns',
        deepLinkEntityType: 'automation',
        deepLinkEntityId: id,
        severity: active ? 'success' : 'info',
        meta: { subTab: 'automations' },
      });

      return res.json({
        ok: true,
        automation: {
          ...saved.rows[0],
          canEdit: true,
          isOwner: saved.rows[0].owner_id === req.user.id,
        },
      });
    } catch (err) {
      console.error('[campaigns/automations POST]', err.message);
      return res.status(500).json({ error: 'Could not save automation.' });
    }
  });

  app.patch('/api/campaigns/automations/:id/toggle', requireDb, requireAuth, campaignWriteGate(pool), async (req, res) => {
    try {
      const ex = await pool.query('SELECT * FROM campaign_automations WHERE id = $1 LIMIT 1', [req.params.id]);
      if (ex.rowCount === 0) return res.status(404).json({ error: 'Automation not found.' });
      if (!canManageCampaignRecord(req.user, ex.rows[0])) {
        return res.status(403).json({ error: 'Not authorized to toggle this automation.' });
      }
      const nextActive = req.body?.active !== undefined ? Boolean(req.body.active) : !ex.rows[0].active;
      const updated = await pool.query(
        'UPDATE campaign_automations SET active = $2, updated_at = NOW() WHERE id = $1 RETURNING *',
        [req.params.id, nextActive]
      );
      return res.json({ ok: true, automation: { ...updated.rows[0], canEdit: true, isOwner: updated.rows[0].owner_id === req.user.id } });
    } catch (err) {
      console.error('[campaigns/automations toggle]', err.message);
      return res.status(500).json({ error: 'Could not update automation status.' });
    }
  });

  app.post('/api/campaigns/automations/:id/clone', requireDb, requireAuth, campaignWriteGate(pool), async (req, res) => {
    try {
      const ex = await pool.query('SELECT * FROM campaign_automations WHERE id = $1 LIMIT 1', [req.params.id]);
      if (ex.rowCount === 0) return res.status(404).json({ error: 'Automation not found.' });
      const src = ex.rows[0];
      if (!canViewCampaignRecord(req.user, src)) {
        return res.status(403).json({ error: 'Not authorized to clone this automation.' });
      }
      const newId = makeId('auto');
      const agencyKey = getUserAgencyKey(req.user);
      const saved = await pool.query(
        `
        INSERT INTO campaign_automations
          (id, owner_id, agency_key, visibility, name, description, active, trigger_config, conditions_config, actions_config, schedule, audience, ab_test, safety, cloned_from_id, updated_at)
        VALUES ($1,$2,$3,'private',$4,$5,FALSE,$6::jsonb,$7::jsonb,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,$12::jsonb,$13,NOW())
        RETURNING *
        `,
        [
          newId,
          req.user.id,
          agencyKey,
          `${src.name} (Copy)`.slice(0, 140),
          src.description || '',
          JSON.stringify(src.trigger_config || {}),
          JSON.stringify(src.conditions_config || {}),
          JSON.stringify(src.actions_config || []),
          JSON.stringify(src.schedule || {}),
          JSON.stringify(src.audience || {}),
          JSON.stringify(src.ab_test || {}),
          JSON.stringify(src.safety || {}),
          src.id,
        ]
      );
      return res.status(201).json({ ok: true, automation: { ...saved.rows[0], canEdit: true, isOwner: true } });
    } catch (err) {
      console.error('[campaigns/automations clone]', err.message);
      return res.status(500).json({ error: 'Could not clone automation.' });
    }
  });

  app.delete('/api/campaigns/automations/:id', requireDb, requireAuth, campaignWriteGate(pool), async (req, res) => {
    try {
      const ex = await pool.query('SELECT * FROM campaign_automations WHERE id = $1 LIMIT 1', [req.params.id]);
      if (ex.rowCount === 0) return res.json({ ok: true });
      if (!canManageCampaignRecord(req.user, ex.rows[0])) {
        return res.status(403).json({ error: 'Not authorized to delete this automation.' });
      }
      await pool.query('DELETE FROM campaign_automations WHERE id = $1', [req.params.id]);
      return res.json({ ok: true });
    } catch (err) {
      console.error('[campaigns/automations DELETE]', err.message);
      return res.status(500).json({ error: 'Could not delete automation.' });
    }
  });

  // Test / Preview Mode (works for unsaved draft OR saved automation — zero side effects!)
  app.post('/api/campaigns/automations/test', requireDb, requireAuth, campaignWriteGate(pool), async (req, res) => {
    try {
      const b = req.body || {};
      let auto = null;
      if (b.id && !b.draft) {
        const ex = await pool.query('SELECT * FROM campaign_automations WHERE id = $1 LIMIT 1', [b.id]);
        if (ex.rowCount === 0) return res.status(404).json({ error: 'Automation not found.' });
        if (!canViewCampaignRecord(req.user, ex.rows[0])) {
          return res.status(403).json({ error: 'Not authorized to test this automation.' });
        }
        auto = ex.rows[0];
      } else {
        const d = b.draft || b;
        auto = {
          id: String(d.id || 'preview_draft'),
          name: String(d.name || 'Draft Automation'),
          owner_id: req.user.id,
          agency_key: getUserAgencyKey(req.user),
          trigger_config: sanitizeTrigger(d.trigger || d.trigger_config),
          conditions_config: sanitizeConditions(d.conditions || d.conditions_config),
          actions_config: sanitizeActions(d.actions || d.actions_config),
          schedule: sanitizeSchedule(d.schedule),
          audience: sanitizeAudience(d.audience),
          ab_test: sanitizeAbTest(d.abTest || d.ab_test),
          safety: sanitizeSafety(d.safety),
        };
      }

      const sampleClient = b.client && typeof b.client === 'object'
        ? b.client
        : {
            id: 'sim_client',
            name: 'Jordan Mercer',
            phone: '+14435550199',
            email: 'jordan@example.com',
            state: 'MD',
            stage: auto.trigger_config?.fromStage && auto.trigger_config.fromStage !== 'any'
              ? auto.trigger_config.fromStage
              : 'new_lead',
            goal: 'final_expense',
            source: 'quote_funnel',
            tags: ['inbound'],
            coverageAmount: 25000,
            monthlyBudget: 85,
            age: 58,
            tobacco: 'non_smoker',
          };

      const simEvent = {
        type: b.event?.type || auto.trigger_config?.type || 'kanban_transition',
        fromStage: b.event?.fromStage ?? auto.trigger_config?.fromStage ?? 'new_lead',
        toStage: b.event?.toStage ?? auto.trigger_config?.toStage ?? 'quoted',
        tag: b.event?.tag || auto.trigger_config?.tag || '',
        addedTags: b.event?.addedTags || (b.event?.tag ? [b.event.tag] : (auto.trigger_config?.tag ? [auto.trigger_config.tag] : [])),
        hoursSilent: Number(b.event?.hoursSilent ?? auto.trigger_config?.timeoutHours ?? 48),
        client: sampleClient,
        ownerId: req.user.id,
        isTest: true,
      };

      const triggerMatched = matchesTrigger(auto.trigger_config, simEvent);
      const condEval = evaluateConditions(auto.conditions_config, auto.audience, sampleClient, simEvent);
      const withinSchedule = isWithinSchedule(auto.schedule);
      const variant = pickAbVariant(auto.ab_test, `${auto.id}:${sampleClient.id || 'sim'}`);

      const execRes = await executeActionList(pool, {
        automation: auto,
        actions: auto.actions_config || [],
        client: sampleClient,
        owner: { id: req.user.id, name: req.user.name || 'Advisor', agencyName: req.user.agencyName || 'Vithena Financial' },
        event: simEvent,
        variant,
        runId: makeId('test'),
        isTest: true,
        depth: 0,
        seenRuleIds: [],
      });

      if (b.persistLog !== false && auto.id !== 'preview_draft') {
        await recordRun(pool, {
          id: makeId('run'),
          automation: auto,
          ownerId: req.user.id,
          agencyKey: getUserAgencyKey(req.user),
          client: sampleClient,
          event: simEvent,
          status: 'test_run',
          isTest: true,
          variant,
          depth: 0,
          stepResults: execRes.stepResults,
          errorMessage: execRes.errorMessage,
          durationMs: 0,
        });
      }

      return res.json({
        ok: true,
        triggerMatched,
        conditionsPassed: condEval.passed,
        conditionDetails: condEval.details,
        withinSchedule,
        variant,
        wouldRun: triggerMatched && condEval.passed,
        stepResults: execRes.stepResults,
        resultingClient: execRes.currentClient,
      });
    } catch (err) {
      console.error('[campaigns/automations test]', err.message);
      return res.status(500).json({ error: 'Could not simulate automation.' });
    }
  });

  // 5. Run History / Audit Logs
  app.get('/api/campaigns/runs', requireDb, requireAuth, paidCampaignView, async (req, res) => {
    try {
      const agencyKey = getUserAgencyKey(req.user);
      const isLeader = isLeaderOrAdmin(req.user);
      const status = String(req.query.status || '').trim();
      const automationId = String(req.query.automationId || '').trim();
      const limit = Math.max(10, Math.min(200, Number(req.query.limit) || 80));

      const where = [];
      const params = [];

      if (req.user.isAdmin) {
        // admin sees all
      } else if (isLeader) {
        params.push(agencyKey);
        where.push(`agency_key = $${params.length}`);
      } else {
        params.push(req.user.id);
        where.push(`owner_id = $${params.length}`);
      }

      if (status && status !== 'all') {
        params.push(status);
        where.push(`status = $${params.length}`);
      }
      if (automationId) {
        params.push(automationId);
        where.push(`automation_id = $${params.length}`);
      }

      params.push(limit);
      const sql = `SELECT * FROM automation_runs ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT $${params.length}`;
      const q = await pool.query(sql, params);
      return res.json({ runs: q.rows });
    } catch (err) {
      console.error('[campaigns/runs GET]', err.message);
      return res.status(500).json({ error: 'Could not load run logs.' });
    }
  });
}
