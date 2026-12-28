import crypto from 'node:crypto';
import {
  DEFAULT_PIPELINE_COLUMNS,
  formatStageLabel,
  resolveKanbanColumns,
  resolveStageLabelMap,
} from './kanbanColumns.mjs';
import {
  canViewCampaignRecord,
  getUserAgencyKey,
  triggerAutomationsSafely,
} from './campaigns.mjs';
import { optedOut } from './dripDelivery.mjs';
import { campaignReadiness } from './dripProviders.mjs';
import { emitNotificationSafely } from './notifications.mjs';

const makeId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;

export const VALID_GOALS = new Set([
  'final_expense',
  'mortgage_protection',
  'level_term',
  'rop_term_iul',
  'living_benefits',
  'fast_no_exam',
  'iul_cash_value',
]);

export const GOAL_LABELS = {
  final_expense: 'Final Expense',
  mortgage_protection: 'Mortgage Protection',
  level_term: 'Level Term',
  rop_term_iul: 'ROP Term / IUL',
  living_benefits: 'Living Benefits',
  fast_no_exam: 'Fast No-Exam',
  iul_cash_value: 'IUL Cash Value',
};

const US_STATE_NAMES = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA',
  colorado: 'CO', connecticut: 'CT', delaware: 'DE', florida: 'FL', georgia: 'GA',
  hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA',
  kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD',
  massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO',
  montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ',
  'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH',
  oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC',
  'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT',
  virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
  'district of columbia': 'DC',
};

const US_STATE_CODES = new Set(Object.values(US_STATE_NAMES));

const STATE_TIMEZONES = {
  CA: 'America/Los_Angeles', OR: 'America/Los_Angeles', WA: 'America/Los_Angeles', NV: 'America/Los_Angeles',
  AZ: 'America/Phoenix',
  CO: 'America/Denver', MT: 'America/Denver', NM: 'America/Denver', UT: 'America/Denver', WY: 'America/Denver', ID: 'America/Denver',
  TX: 'America/Chicago', IL: 'America/Chicago', WI: 'America/Chicago', MN: 'America/Chicago', IA: 'America/Chicago',
  MO: 'America/Chicago', AR: 'America/Chicago', LA: 'America/Chicago', MS: 'America/Chicago', AL: 'America/Chicago',
  TN: 'America/Chicago', OK: 'America/Chicago', KS: 'America/Chicago', NE: 'America/Chicago', SD: 'America/Chicago', ND: 'America/Chicago',
  AK: 'America/Anchorage', HI: 'Pacific/Honolulu',
};

export function guessTimezoneFromState(stateCode) {
  const code = String(stateCode || '').trim().toUpperCase();
  return STATE_TIMEZONES[code] || 'America/New_York';
}

export function isValidTimezone(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format();
    return true;
  } catch {
    return false;
  }
}

export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) {
    const d = digits.slice(1);
    return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  const trimmed = String(raw || '').trim();
  return digits.length >= 7 ? trimmed.slice(0, 28) : '';
}

function titleCaseWords(raw) {
  return String(raw || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      if (w.length <= 1) return w.toUpperCase();
      if (/^(jr|sr|ii|iii|iv)\.?$/i.test(w)) return w.toUpperCase();
      if (w.includes('-')) return w.split('-').map((p) => p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : '').join('-');
      return w[0].toUpperCase() + w.slice(1).toLowerCase();
    })
    .join(' ');
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---------------------------------------------------------------------------
// Intent detectors
// ---------------------------------------------------------------------------

export function isCreateContactIntent(message) {
  const q = String(message || '').trim();
  if (!q) return false;
  // Don't hijack questions like "how do I add a contact?" or "tell me about John"
  if (/^(how|what|why|where|when|who|can you explain|explain|show me|list|do i)\b/i.test(q)) {
    return false;
  }
  return (
    /\b(add|create|new|save|put|log|enter|insert|make)\s+(a\s+|an\s+|me\s+a\s+)?(new\s+)?(crm\s+)?(contact|client|lead|prospect)\b/i.test(q) ||
    /\b(?:[Aa]dd|[Cc]reate|[Pp]ut|[Ss]ave)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z'-]+){0,2}\s+(?:to|into|in)\s+(?:my\s+|the\s+)?(?:[Cc][Rr][Mm]|pipeline|kanban|contacts?|clients?|leads?)\b/.test(q) ||
    /\b(?:[Aa]dd|[Cc]reate|[Ss]ave|[Pp]ut)\s+[A-Z][a-z'-]+\s+[A-Z][a-z'-]+(?:\s*[,;:\n]|\s+(?:\+?\d|\(|age\b|email\b|phone\b|from\b|in\b))/.test(q) ||
    /^(new lead|new client|new contact|new prospect)\b[:\s-]/i.test(q)
  );
}

export function isCancelIntent(message) {
  const ql = String(message || '').trim().toLowerCase();
  return /^(cancel|nevermind|never mind|discard|stop|abort|forget it|exit|quit|start over)\b/.test(ql);
}

export function isConfirmIntent(message) {
  const ql = String(message || '').trim().toLowerCase().replace(/[.!]+$/, '');
  return /^(yes|yep|yeah|yup|confirm|confirm & save|save|save it|save contact|save client|looks good|looks great|ship it|do it|go ahead|add them|add him|add her|perfect|approved?)$/.test(ql);
}

export function isSkipIntent(message) {
  const ql = String(message || '').trim().toLowerCase().replace(/[.!]+$/, '');
  return /^(skip|none|no|nope|no thanks|not now|no drip|skip drip|no campaign|don't add|dont add|don't enroll|dont enroll|without drip|later|pass|n\/a)$/.test(ql)
    || /\b(don't|dont|do not)\s+(add|enroll|put)\b.*\b(drip|campaign|sequence)\b/.test(ql)
    || /\b(no|skip|without)\s+(a\s+)?(saved\s+)?(drip|campaign|sequence)\b/.test(ql);
}

export function isEditRequestIntent(message) {
  const ql = String(message || '').trim().toLowerCase();
  return /^(edit|change|update|modify|fix|set|make|move|put|switch)\b/.test(ql);
}

// ---------------------------------------------------------------------------
// Matching helpers for Kanban columns & saved drip campaigns
// ---------------------------------------------------------------------------

export function matchKanbanColumn(text, columns = DEFAULT_PIPELINE_COLUMNS) {
  const list = Array.isArray(columns) && columns.length > 0 ? columns : DEFAULT_PIPELINE_COLUMNS;
  const raw = String(text || '').trim();
  const ql = raw.toLowerCase();
  if (!ql) return null;

  // Direct ID or exact label match
  const exact = list.find((c) => c.id.toLowerCase() === ql || c.label.toLowerCase() === ql);
  if (exact) return exact;

  // Numeric selection (e.g. "1", "option 2") when user picks from numbered list
  const numMatch = ql.match(/^(?:option\s+|column\s+|#)?(\d{1,2})$/);
  if (numMatch) {
    const idx = Number(numMatch[1]) - 1;
    if (idx >= 0 && idx < list.length) return list[idx];
  }

  // Sort longest label first so "App Submitted" beats shorter substrings
  const sorted = [...list].sort((a, b) => b.label.length - a.label.length);
  for (const col of sorted) {
    const labelLower = col.label.toLowerCase();
    const idWords = col.id.toLowerCase().replace(/_/g, ' ');
    if (labelLower.length >= 3 && new RegExp(`\\b${escapeRegExp(labelLower)}\\b`, 'i').test(ql)) {
      return col;
    }
    if (idWords.length >= 3 && new RegExp(`\\b${escapeRegExp(idWords)}\\b`, 'i').test(ql)) {
      return col;
    }
  }

  // Common synonyms mapped to default stages only when present in the user's columns
  const synMap = [
    { re: /\b(new leads?|fresh lead|inbound)\b/i, id: 'new_lead' },
    { re: /\b(ai call|call center|dialer)\b/i, id: 'ai_call_center' },
    { re: /\b(follow[\s-]?up|callback|nurture)\b/i, id: 'follow_up' },
    { re: /\b(quoted?|sent quote)\b/i, id: 'quoted' },
    { re: /\b(app submitted|submitted|application submitted|e-?app)\b/i, id: 'app_submitted' },
    { re: /\b(pending uw|underwriting|in uw)\b/i, id: 'pending_uw' },
    { re: /\b(issued|in force|closed won|policy issued)\b/i, id: 'issued' },
  ];
  for (const syn of synMap) {
    if (syn.re.test(ql)) {
      const hit = list.find((c) => c.id === syn.id);
      if (hit) return hit;
    }
  }

  // Fuzzy partial match for custom columns (require explicit column/stage/pipeline phrasing or short message)
  if (ql.length <= 42 || /\b(column|stage|pipeline|kanban|move to|put in|place in)\b/i.test(ql)) {
    for (const col of sorted) {
      const words = col.label.toLowerCase().split(/\s+/).filter((w) => w.length >= 4);
      if (words.length > 0 && words.every((w) => ql.includes(w))) return col;
    }
  }

  return null;
}

export function matchDripCampaign(text, dripCampaigns = []) {
  const list = Array.isArray(dripCampaigns) ? dripCampaigns : [];
  if (list.length === 0) return null;
  const raw = String(text || '').trim();
  const ql = raw.toLowerCase();
  if (!ql) return null;

  const exact = list.find(
    (c) => String(c.id).toLowerCase() === ql || String(c.name || '').toLowerCase() === ql
  );
  if (exact) return exact;

  const numMatch = ql.match(/^(?:option\s+|campaign\s+|#)?(\d{1,2})$/);
  if (numMatch) {
    const idx = Number(numMatch[1]) - 1;
    if (idx >= 0 && idx < list.length) return list[idx];
  }

  const sorted = [...list].sort((a, b) => String(b.name || '').length - String(a.name || '').length);
  for (const camp of sorted) {
    const nameLower = String(camp.name || '').trim().toLowerCase();
    if (nameLower.length >= 3 && ql.includes(nameLower)) return camp;
  }

  // Word-overlap match for phrases like "7 day follow up" vs "FE 7-Day Follow-Up"
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const qlNorm = norm(ql);
  const scored = list
    .map((camp) => {
      const cWords = norm(camp.name).split(' ').filter((w) => w.length >= 3);
      if (cWords.length === 0) return { camp, score: 0 };
      const hits = cWords.filter((w) => qlNorm.includes(w)).length;
      return { camp, score: hits / cWords.length, hits };
    })
    .filter((x) => (x.hits >= 2 && x.score >= 0.5) || (x.hits === 1 && x.score === 1 && qlNorm.length <= 36))
    .sort((a, b) => b.score - a.score || b.hits - a.hits);

  return scored[0]?.camp || null;
}

// ---------------------------------------------------------------------------
// Conversational field extraction
// ---------------------------------------------------------------------------

function extractMoney(str) {
  const s = String(str || '').replace(/,/g, '').trim();
  const m = s.match(/\$?\s*(\d+(?:\.\d+)?)\s*(k|thousand|m|million)?/i);
  if (!m) return 0;
  let val = Number(m[1]);
  const unit = (m[2] || '').toLowerCase();
  if (unit === 'k' || unit === 'thousand') val *= 1000;
  else if (unit === 'm' || unit === 'million') val *= 1_000_000;
  return Number.isFinite(val) ? Math.round(val) : 0;
}

function extractNameCandidate(text, step) {
  const raw = String(text || '').trim();
  if (!raw) return '';

  const patterns = [
    /\b(?:name\s+is|named|name\s*[:=])\s*([A-Za-z][A-Za-z'-]*(?:\s+[A-Za-z][A-Za-z'-]*){0,2})/i,
    /\b(?:add|create|save|put|log|enter)\s+(?:a\s+|an\s+|new\s+|crm\s+)*(?:contact|client|lead|prospect)\s+(?:for\s+|named\s+|called\s+)?([A-Za-z][A-Za-z'-]*(?:\s+[A-Za-z][A-Za-z'-]*){0,2})/i,
    /^(?:new\s+)?(?:lead|client|contact|prospect)\s*[:,-]\s*([A-Za-z][A-Za-z'-]*(?:\s+[A-Za-z][A-Za-z'-]*){0,2})/i,
    /\b(?:add|create|put|save)\s+([A-Z][a-z'-]+(?:\s+[A-Z][a-z'-]+){1,2})\s+(?:to|into|in)\s+(?:my\s+|the\s+)?(?:crm|pipeline|kanban|contacts?|clients?|leads?)/,
    /^(?:please\s+|can you\s+)?(?:add|create|save|put|log|enter)\s+([A-Za-z][A-Za-z'-]+\s+[A-Za-z][A-Za-z'-]+(?:\s+[A-Za-z][A-Za-z'-]+)?)(?=\s*[,;:\n|]|\s+(?:to|into|in|with|at|from|age|phone|email|\+?\d|\(|$))/i,
  ];

  const badWords = new Set([
    'a', 'an', 'the', 'to', 'in', 'into', 'for', 'my', 'new', 'crm', 'lead', 'client',
    'contact', 'prospect', 'please', 'named', 'called', 'with', 'phone', 'email',
    'column', 'stage', 'pipeline', 'kanban', 'drip', 'campaign', 'skip', 'none', 'no', 'yes',
    'cancel', 'confirm', 'save', 'edit', 'age', 'state', 'city', 'budget', 'coverage', 'notes',
    'facebook', 'referral', 'website', 'google', 'smoker', 'male', 'female', 'final', 'mortgage',
    'add', 'create', 'put', 'log', 'enter', 'make', 'insert', 'want', 'need', 'help', 'me', 'can', 'you',
  ]);

  for (const re of patterns) {
    const m = raw.match(re);
    if (m && m[1]) {
      const words = m[1]
        .trim()
        .split(/\s+/)
        .filter((w) => w && !badWords.has(w.toLowerCase()));
      if (words.length >= 1 && words.length <= 3) {
        return titleCaseWords(words.join(' '));
      }
    }
  }

  // When CoachAI explicitly asked for the contact's name, treat a clean leading name segment as the name
  if (step === 'collect_name' && !isCreateContactIntent(raw)) {
    const firstChunk = raw.split(/[,;\n|]/)[0] || '';
    const stripped = firstChunk
      .replace(/^(it'?s|his name is|her name is|their name is|that'?s|call him|call her)\s+/i, '')
      .replace(/\b(\d{3}[-.\s)]*\d{3}[-.\s]*\d{4}|\S+@\S+)\b/g, '')
      .replace(/\b(age\s*\d+|smoker|non[\s-]?smoker|final expense|mortgage|term|iul|budget|coverage|\$\d[\dk,]*)\b.*$/i, '')
      .trim();
    const words = stripped.split(/\s+/).filter((w) => /^[A-Za-z][A-Za-z'-]*$/.test(w) && !badWords.has(w.toLowerCase()));
    if (words.length >= 1 && words.length <= 3) {
      return titleCaseWords(words.join(' '));
    }
  }

  return '';
}

function extractGoal(ql) {
  if (/\b(final\s*expense|burial|fe\b|funeral)\b/i.test(ql)) return 'final_expense';
  if (/\b(mortgage\s*protection|mortgage|mp\b)\b/i.test(ql)) return 'mortgage_protection';
  if (/\b(rop\s*term|return\s*of\s*premium)\b/i.test(ql)) return 'rop_term_iul';
  if (/\b(living\s*benefits)\b/i.test(ql)) return 'living_benefits';
  if (/\b(no[\s-]?exam|fast\s*no[\s-]?exam|instant\s*issue|simplified\s*issue)\b/i.test(ql)) return 'fast_no_exam';
  if (/\b(iul|indexed\s*universal|cash\s*value)\b/i.test(ql)) return 'iul_cash_value';
  if (/\b(level\s*term|term\s*life|\bterm\b)\b/i.test(ql)) return 'level_term';
  return '';
}

function extractState(raw) {
  const ql = raw.toLowerCase();
  // Full state name match (longest first)
  const names = Object.keys(US_STATE_NAMES).sort((a, b) => b.length - a.length);
  for (const name of names) {
    if (new RegExp(`\\b${escapeRegExp(name)}\\b`, 'i').test(ql)) {
      return US_STATE_NAMES[name];
    }
  }
  // Explicit "state: TX" / "in TX" / "from FL" / ", TX" / "TX 78701"
  const explicitPatterns = [
    /\b(?:state|st)\s*[:=\s]\s*([A-Za-z]{2})\b/i,
    /,\s*([A-Z]{2})\b(?:\s+\d{5})?/,
    /\b([A-Z]{2})\s+\d{5}\b/,
    /\b(?:in|from|lives\s+in|located\s+in)\s+([A-Z]{2})\b/,
  ];
  for (const re of explicitPatterns) {
    const m = raw.match(re);
    if (m && m[1]) {
      const code = m[1].toUpperCase();
      if (US_STATE_CODES.has(code)) return code;
    }
  }
  // Standalone uppercase 2-letter token separated by commas/spaces (exclude ambiguous common words like IN/OR/ME/HI/OK/ID/OH/PA unless uppercase)
  const ambiguous = new Set(['IN', 'OR', 'ME', 'HI', 'OK', 'ID', 'OH', 'MA', 'PA', 'CO', 'LA', 'MD', 'NE', 'SD']);
  const tokens = raw.match(/(?:^|[\s,])([A-Z]{2})(?=$|[\s,.;])/g) || [];
  for (const t of tokens) {
    const code = t.replace(/[\s,.;]/g, '').toUpperCase();
    if (US_STATE_CODES.has(code) && !ambiguous.has(code)) {
      return code;
    }
  }
  return '';
}

function extractCity(raw) {
  const explicit = raw.match(/\bcity\s*[:=]\s*([A-Za-z][A-Za-z\s.'-]{1,30}?)(?=[,;|\n]|$|\s+(?:state|phone|email|age|zip|budget|coverage)\b)/i);
  if (explicit && explicit[1]) return titleCaseWords(explicit[1]);
  const cityState = raw.match(/(?:^|[,;\n]\s*|\bfrom\s+|\bin\s+|\blives in\s+)([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?),\s*([A-Z]{2})\b/);
  if (cityState && US_STATE_CODES.has(cityState[2].toUpperCase())) {
    return titleCaseWords(cityState[1]);
  }
  return '';
}

export function extractContactFields(text, { existingDraft = {}, step = '', columns = DEFAULT_PIPELINE_COLUMNS, dripCampaigns = [] } = {}) {
  const raw = String(text || '').trim();
  const ql = raw.toLowerCase();
  const patch = {};

  // Name
  const name = extractNameCandidate(raw, step);
  if (name) patch.name = name;

  // Email
  const emailMatch = raw.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (emailMatch) patch.email = emailMatch[0].toLowerCase();

  // Phone (avoid matching ZIP codes or coverage amounts)
  const phoneMatch = raw.match(/(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\b\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/);
  if (phoneMatch) {
    const normalized = normalizePhone(phoneMatch[0]);
    if (normalized) patch.phone = normalized;
  }

  // State & City
  const state = extractState(raw);
  if (state) patch.state = state;
  const city = extractCity(raw);
  if (city) patch.city = city;

  // Address (explicit only)
  const addrMatch = raw.match(/\baddress\s*[:=]\s*([^,;\n|]{5,80})/i);
  if (addrMatch) patch.address = addrMatch[1].trim();

  // Age
  const ageMatch =
    raw.match(/\b(?:age|aged)\s*[:=]?\s*(\d{2})\b/i) ||
    raw.match(/\b(\d{2})\s*(?:y\/?o|yrs?\s*old|years?\s*old)\b/i);
  if (ageMatch) {
    const age = Number(ageMatch[1]);
    if (age >= 18 && age <= 100) patch.age = age;
  }

  // Gender
  if (/\b(female|woman|she\/her|lady|wife|mom|mother)\b/i.test(ql)) patch.gender = 'female';
  else if (/\b(male|man|he\/him|gentleman|husband|dad|father)\b/i.test(ql)) patch.gender = 'male';

  // Tobacco
  if (/\b(non[\s-]?smoker|never\s*smoked|no\s*tobacco|nonsmoker|doesn'?t\s*smoke)\b/i.test(ql)) {
    patch.tobacco = 'non_smoker';
  } else if (/\b(recent\s*quit|quit\s*smoking|former\s*smoker|ex[\s-]?smoker)\b/i.test(ql)) {
    patch.tobacco = 'recent_quit';
  } else if (/\b(smoker|smokes|tobacco\s*user|nicotine)\b/i.test(ql)) {
    patch.tobacco = 'smoker';
  }

  // Goal
  const goal = extractGoal(ql);
  if (goal) patch.goal = goal;

  // Coverage amount
  const covMatch =
    raw.match(/\b(?:coverage|face(?:\s+amount)?|benefit|death\s*benefit|policy\s*size)\s*[:=]?\s*(\$?\s*\d[\d,]*(?:\.\d+)?\s*(?:k|thousand|m|million)?)/i) ||
    raw.match(/(\$\s*\d[\d,]*(?:\.\d+)?\s*(?:k|thousand|m|million)?)\s*(?:coverage|face|benefit|policy|death\s*benefit|fe\b|final\s*expense|term|mortgage)/i);
  if (covMatch) {
    const amt = extractMoney(covMatch[1]);
    if (amt >= 1000 && amt <= 10_000_000) patch.coverageAmount = amt;
  } else {
    // Bare $15k / $25,000 (at least $1,000 and not followed by /mo)
    const bareCov = raw.match(/(\$\s*\d[\d,]*(?:\.\d+)?\s*(?:k|thousand|m|million)?)(?!\s*(?:\/|\s*per\s*)\s*(?:mo|month))/i);
    if (bareCov) {
      const amt = extractMoney(bareCov[1]);
      if (amt >= 1000 && amt <= 10_000_000) patch.coverageAmount = amt;
    }
  }

  // Monthly budget
  const budgetMatch =
    raw.match(/\b(?:budget|monthly(?:\s+budget)?|premium)\s*[:=]?\s*(\$?\s*\d[\d,]*(?:\.\d+)?)/i) ||
    raw.match(/\$?\s*(\d{2,4})\s*(?:\/\s*mo(?:nth)?|per\s+month|a\s+month|monthly)\b/i);
  if (budgetMatch) {
    const b = extractMoney(budgetMatch[1]);
    if (b >= 10 && b <= 5000) patch.monthlyBudget = b;
  }

  // Lead Source
  const srcExplicit = raw.match(/\bsource\s*[:=]\s*([A-Za-z0-9\s/-]{2,32}?)(?=[,;|\n]|$)/i);
  if (srcExplicit) {
    patch.source = srcExplicit[1].trim();
  } else if (/\b(facebook|fb\s+lead|meta\s+ad)\b/i.test(ql)) patch.source = 'Facebook';
  else if (/\breferral|referred\s+by\b/i.test(ql)) patch.source = 'Referral';
  else if (/\b(tiktok|tik\s*tok)\b/i.test(ql)) patch.source = 'TikTok';
  else if (/\binstagram|ig\s+lead\b/i.test(ql)) patch.source = 'Instagram';
  else if (/\bgoogle\s+ad|google\b/i.test(ql)) patch.source = 'Google';
  else if (/\bwebsite|web\s+lead|funnel\b/i.test(ql)) patch.source = 'Website';
  else if (/\bcold\s*call\b/i.test(ql)) patch.source = 'Cold Call';
  else if (/\bdirect\s*mail|mailer\b/i.test(ql)) patch.source = 'Direct Mail';

  // Tags (#tag or tags: a, b)
  const foundTags = new Set(Array.isArray(existingDraft.tags) ? existingDraft.tags : []);
  const hashTags = raw.match(/#([A-Za-z0-9_-]{2,24})/g) || [];
  for (const t of hashTags) foundTags.add(t.slice(1).toLowerCase());
  const tagsExplicit = raw.match(/\btags?\s*[:=]\s*([^;\n|]+)/i);
  if (tagsExplicit) {
    for (const t of tagsExplicit[1].split(',').map((s) => s.trim()).filter(Boolean).slice(0, 8)) {
      foundTags.add(t.slice(0, 24));
    }
  }
  if (foundTags.size > (Array.isArray(existingDraft.tags) ? existingDraft.tags.length : 0)) {
    patch.tags = Array.from(foundTags).slice(0, 10);
  }

  // Notes (explicit)
  const notesMatch = raw.match(/\bnotes?\s*[:=]\s*(.+)$/i);
  if (notesMatch && notesMatch[1].trim()) {
    const prev = String(existingDraft.notes || '').trim();
    const added = notesMatch[1].trim().slice(0, 400);
    patch.notes = prev ? `${prev}\n${added}`.slice(0, 800) : added;
  }

  // Timezone explicit
  if (/\b(pst|pacific|los\s+angeles)\b/i.test(ql)) patch.timezone = 'America/Los_Angeles';
  else if (/\b(mst|mountain|denver)\b/i.test(ql)) patch.timezone = 'America/Denver';
  else if (/\b(cst|central|chicago|texas\s+time)\b/i.test(ql)) patch.timezone = 'America/Chicago';
  else if (/\b(est|edt|eastern|new\s+york\s+time)\b/i.test(ql)) patch.timezone = 'America/New_York';
  else if (patch.state) {
    patch.timezone = guessTimezoneFromState(patch.state);
  }

  // Pipeline / Kanban column matching
  const shouldCheckStage =
    step === 'choose_stage' ||
    /\b(column|stage|pipeline|kanban|move\s+to|put\s+in|place\s+in|into\s+the)\b/i.test(ql) ||
    Boolean(matchKanbanColumn(raw, columns) && (step === 'confirm' || step === 'choose_stage'));
  if (shouldCheckStage) {
    const matchedCol = matchKanbanColumn(raw, columns);
    if (matchedCol) {
      patch.stage = matchedCol.id;
      patch.stageLabel = matchedCol.label;
    }
  } else {
    // Even on first message, catch explicit column mention like "in Quoted column" or "to Follow-Up"
    const inStage = raw.match(/\b(?:in|into|to|under|column|stage)\s+["']?([A-Za-z0-9\s/_-]{3,32})["']?(?:\s+(?:column|stage|pipeline|kanban))?\b/i);
    if (inStage) {
      const col = matchKanbanColumn(inStage[1], columns);
      if (col) {
        patch.stage = col.id;
        patch.stageLabel = col.label;
      }
    }
  }

  // Drip campaign matching
  const shouldCheckDrip =
    step === 'choose_drip' ||
    /\b(drip|campaign|sequence|enroll|nurture)\b/i.test(ql);
  if (shouldCheckDrip) {
    if (isSkipIntent(raw) && !matchDripCampaign(raw, dripCampaigns)) {
      patch.dripDecision = 'skip';
      patch.dripCampaignId = null;
      patch.dripCampaignName = '';
    } else {
      const matchedCamp = matchDripCampaign(raw, dripCampaigns);
      if (matchedCamp) {
        patch.dripDecision = 'enroll';
        patch.dripCampaignId = matchedCamp.id;
        patch.dripCampaignName = matchedCamp.name;
      }
    }
  }

  // Consent confirmation spoken explicitly
  if (/\b(has\s+consented|gave\s+consent|consent\s+confirmed|opted\s+in|permission\s+to\s+contact|agreed\s+to\s+(?:texts?|calls?|emails?|drip))\b/i.test(ql)) {
    patch.consentToContact = true;
  }

  return patch;
}

export function mergeDraft(existing = {}, patch = {}) {
  const next = {
    name: '',
    phone: '',
    email: '',
    state: '',
    city: '',
    address: '',
    age: null,
    gender: 'other',
    tobacco: 'non_smoker',
    goal: 'final_expense',
    coverageAmount: 0,
    monthlyBudget: 0,
    source: 'CoachAI Chat',
    tags: [],
    notes: '',
    stage: null,
    stageLabel: '',
    dripDecision: 'pending', // 'pending' | 'enroll' | 'skip'
    dripCampaignId: null,
    dripCampaignName: '',
    consentToContact: false,
    timezone: '',
    contactInfoSkipped: false,
    ...existing,
  };

  for (const [key, val] of Object.entries(patch || {})) {
    if (val === undefined) continue;
    if (key === 'tags') {
      next.tags = Array.isArray(val)
        ? Array.from(new Set(val.map((t) => String(t).trim()).filter(Boolean))).slice(0, 10)
        : next.tags;
    } else if (key === 'age') {
      if (val === null || val === '') next.age = null;
      else {
        const n = Number(val);
        if (Number.isFinite(n) && n >= 18 && n <= 100) next.age = Math.round(n);
      }
    } else if (key === 'coverageAmount' || key === 'monthlyBudget') {
      const n = Number(val);
      next[key] = Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
    } else if (key === 'goal') {
      if (VALID_GOALS.has(val)) next.goal = val;
    } else if (key === 'gender') {
      if (['male', 'female', 'other'].includes(val)) next.gender = val;
    } else if (key === 'tobacco') {
      if (['non_smoker', 'smoker', 'recent_quit'].includes(val)) next.tobacco = val;
    } else if (key === 'consentToContact' || key === 'contactInfoSkipped') {
      next[key] = Boolean(val);
    } else if (key === 'dripDecision') {
      if (['pending', 'enroll', 'skip'].includes(val)) next.dripDecision = val;
    } else if (key === 'dripCampaignId') {
      next.dripCampaignId = val ? String(val).trim() : null;
    } else if (key === 'stage') {
      next.stage = val ? String(val).trim() : null;
    } else if (key === 'timezone') {
      if (isValidTimezone(val)) next.timezone = String(val).trim();
    } else if (key === 'phone') {
      next.phone = val ? normalizePhone(val) : '';
    } else if (key === 'state') {
      const s = String(val || '').trim();
      const upper = s.toUpperCase();
      next.state = US_STATE_CODES.has(upper) ? upper : (US_STATE_NAMES[s.toLowerCase()] || s.slice(0, 20));
    } else if (typeof val === 'string') {
      next[key] = val.trim();
    } else {
      next[key] = val;
    }
  }

  if (!next.timezone) {
    next.timezone = guessTimezoneFromState(next.state);
  }
  return next;
}

export function buildCollectedSummary(draft, columns = DEFAULT_PIPELINE_COLUMNS) {
  const parts = [];
  if (draft.name) parts.push(`**${draft.name}**`);
  if (draft.phone) parts.push(draft.phone);
  if (draft.email) parts.push(draft.email);
  if (draft.city || draft.state) parts.push([draft.city, draft.state].filter(Boolean).join(', '));
  if (draft.age) parts.push(`${draft.age} yrs`);
  if (draft.coverageAmount > 0) parts.push(`$${draft.coverageAmount.toLocaleString('en-US')} ${GOAL_LABELS[draft.goal] || ''}`.trim());
  else if (draft.goal) parts.push(GOAL_LABELS[draft.goal] || draft.goal);
  if (draft.monthlyBudget > 0) parts.push(`$${draft.monthlyBudget}/mo`);
  if (draft.stage) {
    const col = columns.find((c) => c.id === draft.stage);
    parts.push(`Column: ${col?.label || draft.stageLabel || formatStageLabel(draft.stage)}`);
  }
  if (draft.dripDecision === 'enroll' && draft.dripCampaignName) {
    parts.push(`Drip: ${draft.dripCampaignName}`);
  } else if (draft.dripDecision === 'skip') {
    parts.push('No drip');
  }
  return parts;
}

export function sanitizeCampaignSummary(row) {
  const steps = Array.isArray(row.steps) ? row.steps : [];
  return {
    id: String(row.id),
    name: String(row.name || 'Saved Drip Campaign').slice(0, 80),
    description: String(row.description || '').slice(0, 140),
    active: row.active !== false,
    deliveryEnabled: row.delivery_enabled === true,
    stepCount: steps.length,
    triggerStage: String(row.trigger_stage || ''),
    visibility: String(row.visibility || 'private'),
  };
}

export function buildNextContactStep({ draft, columns = DEFAULT_PIPELINE_COLUMNS, dripCampaigns = [], justUpdated = [] }) {
  const safeCols = Array.isArray(columns) && columns.length > 0 ? columns : DEFAULT_PIPELINE_COLUMNS;
  const safeCamps = Array.isArray(dripCampaigns) ? dripCampaigns : [];
  const collected = buildCollectedSummary(draft, safeCols);
  const savedNotice = justUpdated.length > 0 ? `Got it — captured **${justUpdated.join(', ')}**.` : '';

  // 1. Need Name
  if (!draft.name) {
    return {
      step: 'collect_name',
      draft,
      title: 'Add a New CRM Contact',
      badge: 'New Contact',
      reply: `Happy to help you add a contact to your CRM! **Who should we add?**\n\nYou can share just their name, or drop everything at once (phone, email, state, age, goal, coverage, budget, and notes).`,
      contactFlow: {
        step: 'collect_name',
        options: [],
        allowCancel: true,
      },
      followUps: ['Cancel'],
    };
  }

  // 2. Need Contact Info (phone or email) unless user skipped
  if (!draft.phone && !draft.email && !draft.contactInfoSkipped) {
    return {
      step: 'collect_contact',
      draft,
      title: `Contact Details for ${draft.name}`,
      badge: 'Step 1 of 3',
      reply: `${savedNotice ? `${savedNotice}\n\n` : ''}What's the best **phone number** or **email** for **${draft.name}**? Feel free to include state, age, coverage goal, monthly budget, or notes too — or skip for now.`,
      bullets: collected.length > 1 ? collected : undefined,
      contactFlow: {
        step: 'collect_contact',
        options: [
          { kind: 'skip_contact', label: 'Skip for now' },
        ],
        allowCancel: true,
      },
      followUps: ['Skip'],
    };
  }

  // 3. Ask which pipeline / Kanban column
  if (!draft.stage || !safeCols.some((c) => c.id === draft.stage)) {
    return {
      step: 'choose_stage',
      draft,
      title: 'Which Pipeline / Kanban Column?',
      badge: 'Step 2 of 3',
      reply: `${savedNotice ? `${savedNotice}\n\n` : ''}Which **pipeline / Kanban column** should **${draft.name}** go into?`,
      bullets: collected.length > 0 ? collected : undefined,
      contactFlow: {
        step: 'choose_stage',
        options: safeCols.map((c) => ({
          kind: 'stage',
          id: c.id,
          label: c.label,
          color: c.color,
          bg: c.bg,
        })),
        allowCancel: true,
      },
    };
  }

  const chosenCol = safeCols.find((c) => c.id === draft.stage);
  const normalizedDraft = {
    ...draft,
    stageLabel: chosenCol?.label || draft.stageLabel || formatStageLabel(draft.stage),
  };

  // 4. Ask whether to add to a saved drip campaign or not
  if (normalizedDraft.dripDecision === 'pending') {
    if (safeCamps.length === 0) {
      normalizedDraft.dripDecision = 'skip';
      normalizedDraft.dripCampaignId = null;
      normalizedDraft.dripCampaignName = '';
      // Fall straight through to confirm card with a friendly note
      return buildConfirmCardResponse({
        draft: normalizedDraft,
        columns: safeCols,
        dripCampaigns: safeCamps,
        extraNote: 'You don’t have any saved drip campaigns yet, so I set drip enrollment to **None** (you can create one anytime in Campaigns).',
      });
    }

    return {
      step: 'choose_drip',
      draft: normalizedDraft,
      title: 'Add to a Saved Drip Campaign?',
      badge: 'Step 3 of 3',
      reply: `${savedNotice ? `${savedNotice}\n\n` : ''}Would you like to add **${normalizedDraft.name}** to one of your **saved drip campaigns**?`,
      bullets: collected.length > 0 ? collected : undefined,
      contactFlow: {
        step: 'choose_drip',
        options: [
          ...safeCamps.map((c) => ({
            kind: 'drip',
            id: c.id,
            label: c.name,
            stepCount: c.stepCount,
            active: c.active,
            visibility: c.visibility,
          })),
          {
            kind: 'skip_drip',
            id: '__none__',
            label: 'No, skip drip campaign',
          },
        ],
        allowCancel: true,
      },
    };
  }

  // 5. Ready -> Confirm Card before saving!
  return buildConfirmCardResponse({
    draft: normalizedDraft,
    columns: safeCols,
    dripCampaigns: safeCamps,
    extraNote: savedNotice,
  });
}

function buildConfirmCardResponse({ draft, columns, dripCampaigns, extraNote = '' }) {
  const chosenCol = columns.find((c) => c.id === draft.stage) || columns[0];
  const chosenCamp = draft.dripDecision === 'enroll' && draft.dripCampaignId
    ? dripCampaigns.find((c) => c.id === draft.dripCampaignId) || null
    : null;

  return {
    step: 'confirm',
    draft: {
      ...draft,
      stage: chosenCol?.id || draft.stage || 'new_lead',
      stageLabel: chosenCol?.label || draft.stageLabel || formatStageLabel(draft.stage || 'new_lead'),
      dripCampaignName: chosenCamp?.name || draft.dripCampaignName || '',
    },
    title: 'Review & Confirm Contact',
    badge: 'Confirm',
    reply: `${extraNote ? `${extraNote}\n\n` : ''}Here's your **CRM contact card** for **${draft.name}**. Nothing is saved yet — click **Confirm & Save**, **Edit** any detail, or reply with changes.`,
    contactCard: {
      status: 'pending_confirm',
      draft: {
        ...draft,
        stage: chosenCol?.id || draft.stage || 'new_lead',
        stageLabel: chosenCol?.label || draft.stageLabel || formatStageLabel(draft.stage || 'new_lead'),
        dripCampaignName: chosenCamp?.name || draft.dripCampaignName || '',
      },
      stageMeta: chosenCol
        ? { id: chosenCol.id, label: chosenCol.label, color: chosenCol.color, bg: chosenCol.bg }
        : { id: 'new_lead', label: 'New Lead', color: '#475569', bg: 'rgba(71,85,105,0.10)' },
      dripCampaign: chosenCamp
        ? { id: chosenCamp.id, name: chosenCamp.name, stepCount: chosenCamp.stepCount, active: chosenCamp.active, deliveryEnabled: chosenCamp.deliveryEnabled }
        : null,
      columns: columns.map((c) => ({ id: c.id, label: c.label, color: c.color, bg: c.bg })),
      dripCampaigns: dripCampaigns.map((c) => ({
        id: c.id,
        name: c.name,
        stepCount: c.stepCount,
        active: c.active,
        deliveryEnabled: c.deliveryEnabled,
        visibility: c.visibility,
      })),
    },
    followUps: [],
  };
}

// ---------------------------------------------------------------------------
// Database helpers
// ---------------------------------------------------------------------------

export async function initCoachContactsSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS coach_contact_drafts (
      owner_id TEXT NOT NULL,
      session_id TEXT NOT NULL DEFAULT 'coach_sheet',
      step TEXT NOT NULL DEFAULT 'collect_name',
      draft_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'active',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (owner_id, session_id)
    );
  `);
}

export async function loadUserDripCampaigns(pool, user) {
  if (!pool || !user?.id) return [];
  const agencyKey = getUserAgencyKey(user);
  try {
    const q = user.isAdmin
      ? await pool.query(
          `SELECT id, owner_id, agency_key, visibility, name, description, active, trigger_stage, steps, delivery_enabled
           FROM drip_campaigns ORDER BY updated_at DESC LIMIT 50`
        )
      : await pool.query(
          `SELECT id, owner_id, agency_key, visibility, name, description, active, trigger_stage, steps, delivery_enabled
           FROM drip_campaigns
           WHERE owner_id = $1 OR (visibility = 'agency' AND agency_key = $2)
           ORDER BY updated_at DESC LIMIT 50`,
          [user.id, agencyKey]
        );
    return q.rows.filter((r) => canViewCampaignRecord(user, r)).map(sanitizeCampaignSummary);
  } catch {
    // Fallback if delivery_enabled column does not exist yet
    try {
      const q = user.isAdmin
        ? await pool.query(
            `SELECT id, owner_id, agency_key, visibility, name, description, active, trigger_stage, steps
             FROM drip_campaigns ORDER BY updated_at DESC LIMIT 50`
          )
        : await pool.query(
            `SELECT id, owner_id, agency_key, visibility, name, description, active, trigger_stage, steps
             FROM drip_campaigns
             WHERE owner_id = $1 OR (visibility = 'agency' AND agency_key = $2)
             ORDER BY updated_at DESC LIMIT 50`,
            [user.id, agencyKey]
          );
      return q.rows.filter((r) => canViewCampaignRecord(user, r)).map(sanitizeCampaignSummary);
    } catch {
      return [];
    }
  }
}

export async function getActiveContactDraft(pool, ownerId, sessionId = 'coach_sheet') {
  if (!pool || !ownerId) return null;
  try {
    const q = await pool.query(
      `SELECT step, draft_json, status, updated_at
       FROM coach_contact_drafts
       WHERE owner_id = $1 AND session_id = $2 AND status = 'active'
       LIMIT 1`,
      [ownerId, sessionId]
    );
    if (q.rowCount === 0) return null;
    return {
      step: q.rows[0].step || 'collect_name',
      draft: q.rows[0].draft_json && typeof q.rows[0].draft_json === 'object' ? q.rows[0].draft_json : {},
      updatedAt: q.rows[0].updated_at,
    };
  } catch {
    return null;
  }
}

async function saveContactDraft(pool, ownerId, sessionId, step, draft) {
  if (!pool || !ownerId) return;
  await pool.query(
    `INSERT INTO coach_contact_drafts (owner_id, session_id, step, draft_json, status, updated_at)
     VALUES ($1, $2, $3, $4::jsonb, 'active', NOW())
     ON CONFLICT (owner_id, session_id) DO UPDATE SET
       step = EXCLUDED.step,
       draft_json = EXCLUDED.draft_json,
       status = 'active',
       updated_at = NOW()`,
    [ownerId, sessionId, step, JSON.stringify(draft)]
  );
}

async function closeContactDraft(pool, ownerId, sessionId, status = 'confirmed') {
  if (!pool || !ownerId) return;
  await pool.query(
    `UPDATE coach_contact_drafts SET status = $3, updated_at = NOW() WHERE owner_id = $1 AND session_id = $2`,
    [ownerId, sessionId, status]
  );
}

function buildClientRecordFromDraft(draft, ownerId, existingClient = null) {
  const nowIso = new Date().toISOString();
  const id = existingClient?.id || `cl_${crypto.randomBytes(6).toString('hex')}`;
  const state = String(draft.state || '').trim();
  const timezone = isValidTimezone(draft.timezone) ? draft.timezone : guessTimezoneFromState(state);

  const client = {
    ...(existingClient || {}),
    id,
    ownerId,
    name: String(draft.name || '').trim().slice(0, 120),
    phone: normalizePhone(draft.phone || ''),
    email: String(draft.email || '').trim().toLowerCase().slice(0, 160),
    state: state.slice(0, 20),
    city: String(draft.city || '').trim().slice(0, 80),
    address: String(draft.address || '').trim().slice(0, 160),
    dob: String(existingClient?.dob || draft.dob || '').trim(),
    age: Number.isFinite(Number(draft.age)) && Number(draft.age) >= 18 ? Math.round(Number(draft.age)) : 0,
    gender: ['male', 'female', 'other'].includes(draft.gender) ? draft.gender : 'other',
    tobacco: ['non_smoker', 'smoker', 'recent_quit'].includes(draft.tobacco) ? draft.tobacco : 'non_smoker',
    goal: VALID_GOALS.has(draft.goal) ? draft.goal : 'final_expense',
    stage: String(draft.stage || 'new_lead').trim(),
    source: String(draft.source || 'CoachAI Chat').trim().slice(0, 60),
    tags: Array.isArray(draft.tags)
      ? Array.from(new Set(draft.tags.map((t) => String(t).trim()).filter(Boolean))).slice(0, 12)
      : [],
    coverageAmount: Math.max(0, Math.round(Number(draft.coverageAmount) || 0)),
    monthlyBudget: Math.max(0, Math.round(Number(draft.monthlyBudget) || 0)),
    conditions: Array.isArray(existingClient?.conditions) ? existingClient.conditions : [],
    followUpAnswers: existingClient?.followUpAnswers && typeof existingClient.followUpAnswers === 'object' ? existingClient.followUpAnswers : {},
    medications: Array.isArray(existingClient?.medications) ? existingClient.medications : [],
    contract: existingClient?.contract && typeof existingClient.contract === 'object' ? existingClient.contract : {},
    notes: String(draft.notes || '').trim().slice(0, 2000),
    timezone,
    createdAt: existingClient?.createdAt || nowIso,
    updatedAt: nowIso,
    activity: Array.isArray(existingClient?.activity) ? [...existingClient.activity] : [],
  };

  if (draft.consentToContact === true) {
    client.consentToContact = true;
    client.consentRecordedAt = existingClient?.consentRecordedAt || nowIso;
    client.consentRecordedBy = existingClient?.consentRecordedBy || ownerId;
  }

  if (!existingClient) {
    client.activity = [
      {
        id: makeId('act'),
        type: 'note',
        text: `Created via CoachAI chat${client.source && client.source !== 'CoachAI Chat' ? ` (Source: ${client.source})` : ''}.`,
        timestamp: nowIso,
      },
    ];
  }

  return client;
}

async function enrollClientInDrip(pool, user, client, campaignRow) {
  if (!campaignRow) return { status: 'skipped', enrollment: null };
  const steps = Array.isArray(campaignRow.steps) ? campaignRow.steps : [];

  // Check DNC / opt-out strictly
  if (steps.some((step) => optedOut(client, step?.channel))) {
    return {
      status: 'opted_out',
      enrollment: null,
      note: 'Client is marked do-not-contact or opted out.',
    };
  }

  let enrollmentStatus = 'active';
  let statusCode = 'enrolled';
  let note = `Enrolled in ${campaignRow.name}.`;

  let readiness = {};
  try {
    readiness = await campaignReadiness(pool, user.id);
  } catch {
    readiness = {};
  }
  const channelsReady =
    steps.length > 0 &&
    steps.every((s) => readiness?.[s.channel]?.ready === true);

  if (client.consentToContact !== true || !client.timezone) {
    statusCode = 'enrolled_pending_consent';
    enrollmentStatus = 'paused';
    note = `Added to ${campaignRow.name} (paused until contact consent is confirmed).`;
  } else if (campaignRow.delivery_enabled !== true || !channelsReady) {
    statusCode = 'enrolled_setup_required';
    note = `Enrolled in ${campaignRow.name} (automated sending starts once campaign delivery is turned live).`;
  }

  const enrollmentId = `coach:${campaignRow.id}:${client.id}`;
  const agencyKey = campaignRow.agency_key || getUserAgencyKey(user);

  await pool.query(
    `INSERT INTO campaign_enrollments (id, campaign_id, owner_id, agency_key, client_id, client_name, client_phone, status, source, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'coach_ai',NOW())
     ON CONFLICT (id) DO UPDATE SET
       client_name = EXCLUDED.client_name,
       client_phone = EXCLUDED.client_phone,
       status = EXCLUDED.status,
       updated_at = NOW()`,
    [enrollmentId, campaignRow.id, user.id, agencyKey, client.id, client.name || '', client.phone || '', enrollmentStatus]
  );

  try {
    await pool.query(
      `UPDATE drip_campaigns
       SET metrics = jsonb_set(COALESCE(metrics, '{}'::jsonb), '{enrolled}', to_jsonb(COALESCE((metrics->>'enrolled')::int, 0) + 1)),
           updated_at = NOW()
       WHERE id = $1`,
      [campaignRow.id]
    );
  } catch {
    // non-fatal for older schema / mocks
  }

  return {
    status: statusCode,
    note,
    enrollment: {
      id: enrollmentId,
      campaignId: campaignRow.id,
      campaignName: campaignRow.name,
      status: enrollmentStatus,
      statusCode,
      note,
    },
  };
}

async function fetchAuthorizedCampaign(pool, user, campaignId) {
  if (!campaignId) return null;
  const q = await pool.query(`SELECT * FROM drip_campaigns WHERE id = $1 LIMIT 1`, [campaignId]);
  if (q.rowCount === 0) return null;
  const row = q.rows[0];
  return canViewCampaignRecord(user, row) ? row : null;
}

async function updateCoachMessageCard(pool, ownerId, messageId, clientId, updater) {
  if (!pool || !ownerId) return;
  try {
    if (messageId) {
      const q = await pool.query(
        `SELECT id, meta FROM coach_messages WHERE id = $1 AND owner_id = $2 LIMIT 1`,
        [messageId, ownerId]
      );
      if (q.rowCount > 0) {
        const nextMeta = updater(q.rows[0].meta || {});
        await pool.query(
          `UPDATE coach_messages SET meta = $3::jsonb WHERE id = $1 AND owner_id = $2`,
          [messageId, ownerId, JSON.stringify(nextMeta)]
        );
        return;
      }
    }
    if (clientId) {
      const q = await pool.query(
        `SELECT id, meta FROM coach_messages
         WHERE owner_id = $1 AND meta->'contactCard'->>'clientId' = $2
         ORDER BY created_at DESC LIMIT 1`,
        [ownerId, clientId]
      );
      if (q.rowCount > 0) {
        const nextMeta = updater(q.rows[0].meta || {});
        await pool.query(
          `UPDATE coach_messages SET meta = $3::jsonb WHERE id = $1 AND owner_id = $2`,
          [q.rows[0].id, ownerId, JSON.stringify(nextMeta)]
        );
      }
    }
  } catch {
    // non-fatal
  }
}

export async function confirmAndSaveCoachContact(pool, user, { draftInput, sessionId = 'coach_sheet', messageId = '' }) {
  const columnsState = await resolveKanbanColumns(pool, user);
  const columns = columnsState.columns || DEFAULT_PIPELINE_COLUMNS;
  const dripCampaigns = await loadUserDripCampaigns(pool, user);
  const draft = mergeDraft({}, draftInput || {});

  if (!draft.name || draft.name.trim().length < 2) {
    return { ok: false, status: 400, error: 'Please provide a contact name before saving.' };
  }

  // Ensure valid Kanban column
  const chosenCol = columns.find((c) => c.id === draft.stage) || columns[0];
  draft.stage = chosenCol.id;
  draft.stageLabel = chosenCol.label;

  // Verify drip campaign access if requested
  let campaignRow = null;
  if (draft.dripDecision === 'enroll' && draft.dripCampaignId) {
    campaignRow = await fetchAuthorizedCampaign(pool, user, draft.dripCampaignId);
    if (!campaignRow) {
      return { ok: false, status: 404, error: 'Selected drip campaign was not found or is not accessible.' };
    }
    draft.dripCampaignName = campaignRow.name;
  } else {
    draft.dripDecision = 'skip';
    draft.dripCampaignId = null;
    draft.dripCampaignName = '';
  }

  const client = buildClientRecordFromDraft(draft, user.id, null);

  await pool.query(
    `INSERT INTO clients (id, owner_id, data, updated_at) VALUES ($1, $2, $3::jsonb, NOW())`,
    [client.id, user.id, JSON.stringify(client)]
  );

  // Drip enrollment (optional)
  const enrollResult = campaignRow
    ? await enrollClientInDrip(pool, user, client, campaignRow)
    : { status: 'skipped', enrollment: null, note: 'Not added to a drip campaign.' };

  if (enrollResult.enrollment) {
    client.activity.push({
      id: makeId('act'),
      type: 'note',
      text: enrollResult.note,
      timestamp: new Date().toISOString(),
    });
    await pool.query(
      `UPDATE clients SET data = $3::jsonb, updated_at = NOW() WHERE id = $1 AND owner_id = $2`,
      [client.id, user.id, JSON.stringify(client)]
    );
  }

  // Stage label & notifications
  const stageLabels = await resolveStageLabelMap(pool, user);
  const stageLabel = formatStageLabel(client.stage, stageLabels) || chosenCol.label;

  const notifications = [];
  const clientNotifTitle = `New contact saved: ${client.name}`;
  const clientNotifBodyParts = [
    client.state || '',
    `Column: ${stageLabel}`,
    enrollResult.enrollment ? `Drip: ${enrollResult.enrollment.campaignName}` : 'No drip',
  ].filter(Boolean);
  emitNotificationSafely(pool, {
    userId: user.id,
    category: 'crm',
    eventType: 'crm.client_created',
    title: clientNotifTitle,
    body: clientNotifBodyParts.join(' · '),
    deepLinkTab: 'crm',
    deepLinkEntityType: 'client',
    deepLinkEntityId: client.id,
    severity: 'success',
  });
  notifications.push({ type: 'crm.client_created', title: clientNotifTitle });

  if (enrollResult.enrollment) {
    const dripTitle = `Added to drip: ${enrollResult.enrollment.campaignName}`;
    emitNotificationSafely(pool, {
      userId: user.id,
      category: 'workflows',
      eventType: 'workflows.drip_enrolled',
      title: dripTitle,
      body: `${client.name} · ${enrollResult.note}`,
      deepLinkTab: 'campaigns',
      deepLinkEntityType: 'client',
      deepLinkEntityId: client.id,
      severity: 'info',
    });
    notifications.push({ type: 'workflows.drip_enrolled', title: dripTitle });
  }

  // Trigger CRM automations for new lead
  try {
    triggerAutomationsSafely(pool, {
      type: 'new_lead',
      ownerId: user.id,
      client,
      toStage: client.stage,
      stageLabels,
      source: client.source || 'coach_ai',
    });
  } catch {
    // non-fatal
  }

  await closeContactDraft(pool, user.id, sessionId, 'confirmed');

  const contactCard = {
    status: 'saved',
    clientId: client.id,
    savedAt: client.createdAt,
    undoAvailable: true,
    draft: {
      ...draft,
      name: client.name,
      phone: client.phone,
      email: client.email,
      state: client.state,
      city: client.city,
      address: client.address,
      age: client.age || null,
      gender: client.gender,
      tobacco: client.tobacco,
      goal: client.goal,
      coverageAmount: client.coverageAmount,
      monthlyBudget: client.monthlyBudget,
      source: client.source,
      tags: client.tags,
      notes: client.notes,
      stage: client.stage,
      stageLabel,
      dripDecision: enrollResult.enrollment ? 'enroll' : 'skip',
      dripCampaignId: enrollResult.enrollment?.campaignId || null,
      dripCampaignName: enrollResult.enrollment?.campaignName || '',
      consentToContact: Boolean(client.consentToContact),
      timezone: client.timezone || 'America/New_York',
    },
    stageMeta: { id: chosenCol.id, label: stageLabel, color: chosenCol.color, bg: chosenCol.bg },
    enrollment: enrollResult.enrollment,
    enrollmentStatus: enrollResult.status,
    enrollmentNote: enrollResult.note,
    columns: columns.map((c) => ({ id: c.id, label: c.label, color: c.color, bg: c.bg })),
    dripCampaigns: dripCampaigns.map((c) => ({
      id: c.id,
      name: c.name,
      stepCount: c.stepCount,
      active: c.active,
      deliveryEnabled: c.deliveryEnabled,
      visibility: c.visibility,
    })),
  };

  if (messageId) {
    await updateCoachMessageCard(pool, user.id, messageId, client.id, (prev) => ({
      ...prev,
      title: `Saved: ${client.name}`,
      badge: 'Saved',
      followUps: ['Add a new CRM contact'],
      contactCard,
    }));
  }

  return {
    ok: true,
    client,
    enrollment: enrollResult.enrollment,
    enrollmentStatus: enrollResult.status,
    enrollmentNote: enrollResult.note,
    contactCard,
    notifications,
  };
}

export async function updateSavedCoachContact(pool, user, clientId, patch = {}, messageId = '') {
  const existingQ = await pool.query(`SELECT owner_id, data FROM clients WHERE id = $1 LIMIT 1`, [clientId]);
  if (existingQ.rowCount === 0) {
    return { ok: false, status: 404, error: 'Contact not found.' };
  }
  if (existingQ.rows[0].owner_id !== user.id) {
    return { ok: false, status: 403, error: 'Not authorized to edit this contact.' };
  }

  const existing = existingQ.rows[0].data || {};
  const columnsState = await resolveKanbanColumns(pool, user);
  const columns = columnsState.columns || DEFAULT_PIPELINE_COLUMNS;
  const dripCampaigns = await loadUserDripCampaigns(pool, user);

  const mergedDraft = mergeDraft(
    {
      name: existing.name,
      phone: existing.phone,
      email: existing.email,
      state: existing.state,
      city: existing.city,
      address: existing.address,
      age: existing.age || null,
      gender: existing.gender,
      tobacco: existing.tobacco,
      goal: existing.goal,
      coverageAmount: existing.coverageAmount,
      monthlyBudget: existing.monthlyBudget,
      source: existing.source,
      tags: existing.tags,
      notes: existing.notes,
      stage: existing.stage,
      consentToContact: existing.consentToContact,
      timezone: existing.timezone,
    },
    patch
  );

  if (!mergedDraft.name || mergedDraft.name.trim().length < 2) {
    return { ok: false, status: 400, error: 'Contact name is required.' };
  }

  const chosenCol = columns.find((c) => c.id === mergedDraft.stage) || columns[0];
  mergedDraft.stage = chosenCol.id;
  mergedDraft.stageLabel = chosenCol.label;

  const updated = buildClientRecordFromDraft(mergedDraft, user.id, existing);
  updated.activity.push({
    id: makeId('act'),
    type: 'note',
    text: 'Updated via CoachAI chat card.',
    timestamp: new Date().toISOString(),
  });

  await pool.query(
    `UPDATE clients SET data = $3::jsonb, updated_at = NOW() WHERE id = $1 AND owner_id = $2`,
    [clientId, user.id, JSON.stringify(updated)]
  );

  // Sync drip enrollment if patch specifies dripDecision / dripCampaignId
  let enrollResult = null;
  if ('dripDecision' in patch || 'dripCampaignId' in patch) {
    const wantsEnroll = mergedDraft.dripDecision === 'enroll' && Boolean(mergedDraft.dripCampaignId);
    // Cancel previous coach enrollments for other campaigns
    try {
      const prevEnrQ = await pool.query(
        `SELECT id, campaign_id FROM campaign_enrollments WHERE client_id = $1 AND owner_id = $2 AND status IN ('active','paused')`,
        [clientId, user.id]
      );
      for (const row of prevEnrQ.rows) {
        if (!wantsEnroll || row.campaign_id !== mergedDraft.dripCampaignId) {
          await pool.query(
            `UPDATE campaign_enrollments SET status = 'cancelled', updated_at = NOW() WHERE id = $1 AND owner_id = $2`,
            [row.id, user.id]
          );
          try {
            await pool.query(
              `UPDATE drip_deliveries SET status = 'cancelled', updated_at = NOW() WHERE enrollment_id = $1 AND status IN ('pending','setup_required')`,
              [row.id]
            );
          } catch {
            // table may not exist in older env
          }
        }
      }
    } catch {
      // non-fatal
    }

    if (wantsEnroll) {
      const campaignRow = await fetchAuthorizedCampaign(pool, user, mergedDraft.dripCampaignId);
      if (!campaignRow) {
        return { ok: false, status: 404, error: 'Selected drip campaign was not found or is not accessible.' };
      }
      enrollResult = await enrollClientInDrip(pool, user, updated, campaignRow);
      if (enrollResult.enrollment) {
        emitNotificationSafely(pool, {
          userId: user.id,
          category: 'workflows',
          eventType: 'workflows.drip_enrolled',
          title: `Added to drip: ${enrollResult.enrollment.campaignName}`,
          body: `${updated.name} · ${enrollResult.note}`,
          deepLinkTab: 'campaigns',
          deepLinkEntityType: 'client',
          deepLinkEntityId: clientId,
          severity: 'info',
        });
      }
    } else {
      enrollResult = { status: 'skipped', enrollment: null, note: 'Removed from drip campaign.' };
    }
  }

  const stageLabels = await resolveStageLabelMap(pool, user);
  const stageLabel = formatStageLabel(updated.stage, stageLabels) || chosenCol.label;
  if (existing.stage && existing.stage !== updated.stage) {
    emitNotificationSafely(pool, {
      userId: user.id,
      category: 'crm',
      eventType: 'crm.stage_changed',
      title: `Stage updated: ${updated.name}`,
      body: `Moved to ${stageLabel}.`,
      deepLinkTab: 'crm',
      deepLinkEntityType: 'client',
      deepLinkEntityId: clientId,
      severity: 'info',
    });
  }

  await updateCoachMessageCard(pool, user.id, messageId, clientId, (prev) => {
    const prevCard = prev.contactCard || {};
    const enrollment = enrollResult ? enrollResult.enrollment : prevCard.enrollment || null;
    const enrollmentStatus = enrollResult ? enrollResult.status : prevCard.enrollmentStatus || 'skipped';
    const enrollmentNote = enrollResult ? enrollResult.note : prevCard.enrollmentNote || '';
    return {
      ...prev,
      title: `Saved: ${updated.name}`,
      contactCard: {
        ...prevCard,
        status: 'saved',
        clientId: updated.id,
        undoAvailable: true,
        draft: {
          ...(prevCard.draft || {}),
          ...mergedDraft,
          stage: updated.stage,
          stageLabel,
          dripDecision: enrollment ? 'enroll' : 'skip',
          dripCampaignId: enrollment?.campaignId || null,
          dripCampaignName: enrollment?.campaignName || '',
          consentToContact: Boolean(updated.consentToContact),
          timezone: updated.timezone || 'America/New_York',
        },
        stageMeta: { id: chosenCol.id, label: stageLabel, color: chosenCol.color, bg: chosenCol.bg },
        enrollment,
        enrollmentStatus,
        enrollmentNote,
        columns: columns.map((c) => ({ id: c.id, label: c.label, color: c.color, bg: c.bg })),
        dripCampaigns: dripCampaigns.map((c) => ({
          id: c.id,
          name: c.name,
          stepCount: c.stepCount,
          active: c.active,
          deliveryEnabled: c.deliveryEnabled,
          visibility: c.visibility,
        })),
      },
    };
  });

  return {
    ok: true,
    client: updated,
    enrollment: enrollResult?.enrollment || null,
    enrollmentStatus: enrollResult?.status || undefined,
    enrollmentNote: enrollResult?.note || undefined,
    stageMeta: { id: chosenCol.id, label: stageLabel, color: chosenCol.color, bg: chosenCol.bg },
  };
}

export async function undoCoachContact(pool, user, clientId, messageId = '') {
  const existingQ = await pool.query(`SELECT owner_id, data FROM clients WHERE id = $1 LIMIT 1`, [clientId]);
  if (existingQ.rowCount === 0) {
    return { ok: false, status: 404, error: 'Contact not found or already removed.' };
  }
  if (existingQ.rows[0].owner_id !== user.id) {
    return { ok: false, status: 403, error: 'Not authorized to undo this contact.' };
  }
  const clientName = String(existingQ.rows[0].data?.name || 'Contact').trim();

  // Cancel any linked campaign enrollments and pending drip deliveries
  let cancelledEnrollments = 0;
  try {
    const enrQ = await pool.query(
      `UPDATE campaign_enrollments
       SET status = 'cancelled', updated_at = NOW()
       WHERE client_id = $1 AND owner_id = $2 AND status IN ('active','paused')
       RETURNING id`,
      [clientId, user.id]
    );
    cancelledEnrollments = enrQ.rowCount || 0;
    for (const row of enrQ.rows || []) {
      try {
        await pool.query(
          `UPDATE drip_deliveries
           SET status = 'cancelled', updated_at = NOW()
           WHERE enrollment_id = $1 AND status IN ('pending','setup_required')`,
          [row.id]
        );
      } catch {
        // non-fatal
      }
    }
  } catch {
    // non-fatal
  }

  await pool.query(`DELETE FROM clients WHERE id = $1 AND owner_id = $2`, [clientId, user.id]);

  emitNotificationSafely(pool, {
    userId: user.id,
    category: 'crm',
    eventType: 'crm.client_undone',
    title: `Contact undone: ${clientName}`,
    body: cancelledEnrollments > 0
      ? `Removed from CRM and cancelled ${cancelledEnrollments} drip enrollment${cancelledEnrollments === 1 ? '' : 's'}.`
      : 'Removed from CRM.',
    deepLinkTab: 'crm',
    severity: 'info',
  });

  await updateCoachMessageCard(pool, user.id, messageId, clientId, (prev) => ({
    ...prev,
    title: `Undone: ${clientName}`,
    badge: 'Undone',
    followUps: ['Add a new CRM contact'],
    contactCard: {
      ...(prev.contactCard || {}),
      status: 'undone',
      undoAvailable: false,
      undoneAt: new Date().toISOString(),
    },
  }));

  return { ok: true, clientId, clientName, cancelledEnrollments };
}

/**
 * Intercepts CoachAI chat messages that start or continue a conversational CRM contact creation flow.
 * Returns null if the message is unrelated to contact creation and there is no active draft.
 */
export async function handleCoachContactChatTurn(
  pool,
  user,
  { message = '', sessionId = 'coach_sheet', contactAction = null } = {}
) {
  const existing = await getActiveContactDraft(pool, user.id, sessionId);
  const startsNew =
    contactAction?.type === 'start' ||
    isCreateContactIntent(message);

  if (!existing && !startsNew && !contactAction) {
    return null;
  }

  const columnsState = await resolveKanbanColumns(pool, user);
  const columns = columnsState.columns || DEFAULT_PIPELINE_COLUMNS;
  const dripCampaigns = await loadUserDripCampaigns(pool, user);

  // Explicit cancel via button or text
  if (contactAction?.type === 'cancel' || (existing && isCancelIntent(message))) {
    await closeContactDraft(pool, user.id, sessionId, 'cancelled');
    return {
      title: 'Contact Draft Cancelled',
      badge: 'Cancelled',
      reply: 'No problem — I discarded that contact draft and nothing was saved to your CRM.',
      followUps: ['Add a new CRM contact', 'Give me a daily briefing'],
      contactCard: existing?.draft?.name
        ? { status: 'cancelled', draft: existing.draft }
        : undefined,
    };
  }

  // Handle structured UI picker actions
  let workingDraft = startsNew && !existing ? mergeDraft({}, {}) : mergeDraft({}, existing?.draft || {});
  let currentStep = startsNew && !existing ? 'collect_name' : existing?.step || 'collect_name';
  const justUpdated = [];

  if (contactAction && typeof contactAction === 'object') {
    if (contactAction.type === 'skip_contact_info') {
      workingDraft.contactInfoSkipped = true;
      justUpdated.push('contact info skipped');
    } else if (contactAction.type === 'select_stage' && contactAction.stage) {
      const col = columns.find((c) => c.id === String(contactAction.stage));
      if (col) {
        workingDraft.stage = col.id;
        workingDraft.stageLabel = col.label;
        justUpdated.push(`Column → ${col.label}`);
      }
    } else if (contactAction.type === 'select_drip') {
      if (!contactAction.dripCampaignId || contactAction.dripCampaignId === '__none__') {
        workingDraft.dripDecision = 'skip';
        workingDraft.dripCampaignId = null;
        workingDraft.dripCampaignName = '';
        justUpdated.push('Drip → None');
      } else {
        const camp = dripCampaigns.find((c) => c.id === String(contactAction.dripCampaignId));
        if (camp) {
          workingDraft.dripDecision = 'enroll';
          workingDraft.dripCampaignId = camp.id;
          workingDraft.dripCampaignName = camp.name;
          justUpdated.push(`Drip → ${camp.name}`);
        }
      }
    } else if (contactAction.type === 'edit_draft' && contactAction.patch && typeof contactAction.patch === 'object') {
      workingDraft = mergeDraft(workingDraft, contactAction.patch);
      if ('dripCampaignId' in contactAction.patch) {
        if (contactAction.patch.dripCampaignId && contactAction.patch.dripCampaignId !== '__none__') {
          const camp = dripCampaigns.find((c) => c.id === String(contactAction.patch.dripCampaignId));
          if (camp) {
            workingDraft.dripDecision = 'enroll';
            workingDraft.dripCampaignId = camp.id;
            workingDraft.dripCampaignName = camp.name;
          }
        } else {
          workingDraft.dripDecision = 'skip';
          workingDraft.dripCampaignId = null;
          workingDraft.dripCampaignName = '';
        }
      }
      if ('stage' in contactAction.patch && contactAction.patch.stage) {
        const col = columns.find((c) => c.id === String(contactAction.patch.stage));
        if (col) {
          workingDraft.stage = col.id;
          workingDraft.stageLabel = col.label;
        }
      }
      justUpdated.push('details updated');
    }
  } else {
    // Conversational confirmation when on confirm step
    if (existing && existing.step === 'confirm' && isConfirmIntent(message)) {
      const saved = await confirmAndSaveCoachContact(pool, user, {
        draftInput: workingDraft,
        sessionId,
      });
      if (!saved.ok) {
        return {
          title: 'Could Not Save Contact',
          badge: 'Check Details',
          reply: saved.error || 'Please double-check the contact details and try again.',
          contactCard: buildNextContactStep({ draft: workingDraft, columns, dripCampaigns }).contactCard,
        };
      }
      return {
        title: `Saved: ${saved.client.name}`,
        badge: 'Saved',
        reply: `**${saved.client.name}** is now in your CRM under **${saved.contactCard.stageMeta.label}**${saved.enrollment ? ` — ${String(saved.enrollmentNote || '').replace(/\.$/, '')}` : ' (no drip campaign)'}.\n\nYou can **Open in CRM**, **Edit**, or **Undo** anytime from this card.`,
        contactCard: saved.contactCard,
        followUps: ['Add a new CRM contact', 'Give me a daily briefing'],
        savedClient: saved.client,
      };
    }

    // Check if the user is on an active flow and asking an unrelated question (e.g. "what if a client takes Eliquis?")
    if (
      existing &&
      !startsNew &&
      /\?$/.test(message.trim()) &&
      /\b(eliquis|carrier|medication|pivot|chargeback|my ap|overdue|briefing|permission)\b/i.test(message)
    ) {
      return null;
    }

    // Skip contact info when prompted
    if (existing && existing.step === 'collect_contact' && isSkipIntent(message)) {
      workingDraft.contactInfoSkipped = true;
      justUpdated.push('contact info skipped');
    }

    // If user is saying "add a new contact..." while a previous draft exists, start fresh
    if (existing && startsNew) {
      workingDraft = mergeDraft({}, {});
      currentStep = 'collect_name';
    }

    // Extract structured details from natural language
    const extracted = extractContactFields(message, {
      existingDraft: workingDraft,
      step: currentStep,
      columns,
      dripCampaigns,
    });

    const labelMap = {
      name: 'name',
      phone: 'phone',
      email: 'email',
      state: 'state',
      city: 'city',
      age: 'age',
      goal: 'goal',
      coverageAmount: 'coverage',
      monthlyBudget: 'budget',
      source: 'source',
      tags: 'tags',
      notes: 'notes',
      stage: 'column',
      dripDecision: 'drip',
    };
    for (const [k, v] of Object.entries(extracted)) {
      if (v === undefined || v === null || v === '') continue;
      if (labelMap[k] && JSON.stringify(workingDraft[k]) !== JSON.stringify(v)) {
        justUpdated.push(labelMap[k]);
      }
    }
    workingDraft = mergeDraft(workingDraft, extracted);
  }

  const next = buildNextContactStep({
    draft: workingDraft,
    columns,
    dripCampaigns,
    justUpdated: Array.from(new Set(justUpdated)),
  });

  await saveContactDraft(pool, user.id, sessionId, next.step, next.draft);

  return {
    title: next.title,
    badge: next.badge,
    reply: next.reply,
    bullets: next.bullets,
    contactFlow: next.contactFlow,
    contactCard: next.contactCard,
    followUps: next.followUps,
  };
}
