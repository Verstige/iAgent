/**
 * AI Outreach voice conversation engine, objection taxonomy, CRM personalization,
 * compliance guardrails, and stateful rebuttal tracking.
 *
 * Shared by both HD Realtime voice calls and Standard voice calls so both engines
 * follow the same confident, respectful, appointment-focused playbook.
 */

export const MAX_REBUTTALS_PER_OBJECTION = 2;
export const MAX_HANGUP_SIGNAL_ATTEMPTS = 1;
export const MAX_TOTAL_REBUTTALS_PER_CALL = 4;

export const OPT_OUT_PATTERNS = [
  /\b(stop calling|do not call|don'?t call( me)?( again| anymore)?|take me off( your| the)? list|remove (me|my number)|put me on (the )?(dnc|do not call)|never call|unsubscribe|stop contacting|no more calls|delete my number)\b/i,
];

export const AI_IDENTITY_PATTERNS = [
  /\b(are you (a |an )?(robot|bot|ai|artificial intelligence|computer|automated|recording|machine)|is this (a |an )?(real person|human|live person|robot|bot|ai)|am i talking to (a |an )?(real person|human|robot|bot|ai|computer))\b/i,
];

export const ADVICE_REQUEST_PATTERNS = [
  /\b(which|what) (policy|plan|coverage|carrier|insurance) should i (buy|get|pick|choose)\b/i,
  /\bhow much (coverage|life insurance|insurance|policy) (do i|should i) (need|buy|get)\b/i,
  /\bshould i (cancel|drop|replace|switch|keep) my (current |existing )?(policy|plan|coverage|insurance)\b/i,
  /\bwhat (do|would) you recommend\b|\btell me what to buy\b|\bgive me (insurance|financial) advice\b/i,
];

export const OBJECTION_TAXONOMY = [
  {
    id: 'opt_out_dnc',
    label: 'Do Not Call / Opt-Out',
    priority: 1,
    maxAttempts: 0,
    patterns: OPT_OUT_PATTERNS,
    nextAction: 'Do not contact again. Lead marked opted out (DNC).',
  },
  {
    id: 'ai_identity',
    label: 'AI Identity Question',
    priority: 2,
    maxAttempts: 2,
    patterns: AI_IDENTITY_PATTERNS,
    nextAction: 'Confirm AI identity honestly and offer a direct call with the licensed agent.',
  },
  {
    id: 'advice_request',
    label: 'Licensed Advice Request',
    priority: 3,
    maxAttempts: 2,
    patterns: ADVICE_REQUEST_PATTERNS,
    nextAction: 'Do not advise directly; hand off policy/coverage/replacement questions to the licensed agent.',
  },
  {
    id: 'hangup_signal',
    label: 'Hang-Up / Hard Exit Signal',
    priority: 3,
    maxAttempts: MAX_HANGUP_SIGNAL_ATTEMPTS,
    patterns: [
      /\b(gotta go|have to go|hanging up|hang up|bye|goodbye|leave me alone|stop talking|i'?m done|losing patience|don'?t waste my time)\b/i,
    ],
    nextAction: 'Respect the exit. Do not pressure; optionally follow up by SMS only if welcomed.',
  },
  {
    id: 'spouse_decision_maker',
    label: 'Spouse / Decision Maker',
    priority: 4,
    maxAttempts: MAX_REBUTTALS_PER_OBJECTION,
    patterns: [
      /\b(talk to my (wife|husband|spouse|partner|son|daughter|kids?|family)|ask my (wife|husband|spouse|partner|son|daughter|kids?|family)|check with my (wife|husband|spouse|partner)|make decisions together|with my (wife|husband|spouse|partner))\b/i,
    ],
    nextAction: 'Book a quick 10-minute 3-way review with both decision makers.',
  },
  {
    id: 'send_info',
    label: 'Send Info / Mail / Email / Text',
    priority: 5,
    maxAttempts: MAX_REBUTTALS_PER_OBJECTION,
    patterns: [
      /\b(send (me )?(some |the )?(info|information|details|brochure|packet|mail|email|text)|email (it|me)|mail (it|me)|text (it|me)|something in writing|let me read it|do you have a website)\b/i,
    ],
    nextAction: 'Send tailored overview and lock in a brief follow-up time.',
  },
  {
    id: 'trust_unknown',
    label: 'Trust / Unknown Caller / Scam Concern',
    priority: 6,
    maxAttempts: MAX_REBUTTALS_PER_OBJECTION,
    patterns: [
      /\b(scam|spam|fraud|legit|trust|who is this|who are you|how did you get my number|where did you get my number|don'?t know you|telemarketer|is this real)\b/i,
    ],
    nextAction: 'Confirm transparency and share agency credentials during the licensed agent call.',
  },
  {
    id: 'health_underwriting',
    label: 'Health / Underwriting Concern',
    priority: 7,
    maxAttempts: MAX_REBUTTALS_PER_OBJECTION,
    patterns: [
      /\b(declined|turned down|denied|bad health|health issues?|pre-?existing|diabetes|cancer|heart attack|heart disease|stroke|copd|asthma|oxygen|dialysis|kidney|liver|(?<!non[-\s])smoker|too old|overweight|poor health|won'?t qualify|can'?t qualify|uninsurable)\b/i,
    ],
    nextAction: 'Review multi-carrier underwriting options with the licensed agent (no approval guarantees).',
  },
  {
    id: 'already_covered',
    label: 'Already Covered',
    priority: 8,
    maxAttempts: MAX_REBUTTALS_PER_OBJECTION,
    patterns: [
      /\b(already have (?:a\s+)?(?:life\s+)?(?:insurance|policy|coverage)|already covered|got (?:a\s+)?(?:life\s+)?(?:policy|coverage|insurance)|covered through (work|my job|employer)|have a plan|all set on insurance)\b/i,
    ],
    nextAction: 'Offer a quick 10-minute comparison check for gaps, rate lock, or work-policy portability.',
  },
  {
    id: 'price_cost',
    label: 'Price / Cost / Fixed Income',
    priority: 9,
    maxAttempts: MAX_REBUTTALS_PER_OBJECTION,
    patterns: [
      /\b(too expensive|can'?t afford|cannot afford|fixed income|tight budget|on social security|disability|too much money|how much (does it|is it)|what'?s the (price|cost|rate)|out of my budget|no money|broke)\b/i,
    ],
    nextAction: 'Schedule a 10-minute custom quote call with lowest, middle, and highest options.',
  },
  {
    id: 'busy_timing',
    label: 'Busy / Bad Timing',
    priority: 10,
    maxAttempts: MAX_REBUTTALS_PER_OBJECTION,
    patterns: [
      /\b(busy|bad time|not a good time|at work|driving|in a meeting|call (me )?(back|later)|cooking|eating|with someone|just stepped out|running out|doctor'?s?|in the car)\b/i,
    ],
    nextAction: 'Schedule callback at the preferred time and confirm via text.',
  },
  {
    id: 'not_interested',
    label: 'Not Interested / Soft Rejection',
    priority: 11,
    maxAttempts: MAX_REBUTTALS_PER_OBJECTION,
    patterns: [
      /\b(not interested|no thank you|no thanks|don'?t need it|don'?t want it|we'?re good|i'?m good|not looking|changed my mind|no longer interested|pass on this)\b/i,
    ],
    nextAction: 'Respect the decline or follow up only if client asked for a text summary.',
  },
];

const TAXONOMY_BY_ID = new Map(OBJECTION_TAXONOMY.map((item) => [item.id, item]));

const AFFIRMATIVE_PATTERNS = [
  /\b(yes|yeah|yep|sure|okay|ok|sounds good|that works|go ahead|morning|afternoon|tomorrow|today|thursday|friday|monday|tuesday|wednesday|saturday|please|let'?s do|book it|two o'?clock|ten o'?clock|four o'?clock|\d{1,2}(:\d{2})?\s*(am|pm))\b/i,
];

const APPOINTMENT_CONFIRMED_PATTERNS = [
  /\b(sounds good.{0,25}(tomorrow|today|morning|afternoon|\d)|book(ed)? (it|that|for)|lock (it|that) in|see you (then|tomorrow)|talk to .+ (tomorrow|today|at \d)|yes.{0,15}(tomorrow|today|morning|afternoon|\d{1,2}\s*(am|pm)))\b/i,
];

/**
 * Remove sensitive identifiers (SSN, card numbers, routing/account strings)
 * before passing CRM notes into voice prompts.
 */
export function sanitizeCrmText(raw = '') {
  return String(raw || '')
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[redacted]')
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, '[redacted]')
    .replace(/\b(ssn|social security|routing|account number|bank account|card number|cvv)\s*[:#]?\s*[\w-]+/gi, '$1 [redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);
}

/**
 * Normalize licensed agent display name and pronunciation cue.
 * Preserves the exact pronunciation rule for Julylan Johnson ("Julian").
 */
export function resolveOwnerIdentity({ ownerName = '', agencyName = '' } = {}) {
  const cleanedOwner = String(ownerName || '').trim();
  const isJulylan = /julylan/i.test(cleanedOwner);
  const spokenOwnerName = isJulylan
    ? 'Julian Johnson'
    : cleanedOwner || 'your licensed insurance agent';
  const pronunciationRule = isJulylan
    ? ' (written Julylan Johnson, ALWAYS pronounce "Julian")'
    : '';
  const cleanedAgency = String(agencyName || '').trim() || 'our independent life insurance team';
  return {
    ownerName: cleanedOwner || spokenOwnerName,
    spokenOwnerName,
    pronunciationRule,
    agencyName: cleanedAgency,
  };
}

/**
 * Build a safe, personalized call context object from CRM record, owner, and settings.
 */
export function buildCallContext({
  agentName = 'Alex',
  ownerName = '',
  agencyName = '',
  clientName = '',
  clientData = null,
  recordCalls = true,
  customPersona = '',
  state: directState = '',
  coverageGoal: directGoal = '',
  leadSource: directSource = '',
  stage: directStage = '',
  notes: directNotes = '',
  preferredCallbackTime: directCallback = '',
  hasExistingPolicy: directHasExisting = false,
  existingCarrier: directCarrier = '',
  targetCoverage: directTarget = '',
} = {}) {
  const data = clientData && typeof clientData === 'object' ? clientData : {};
  const fullClientName = String(clientName || data.name || data.fullName || '').trim();
  const firstName = fullClientName ? fullClientName.split(/\s+/)[0] : 'there';
  const owner = resolveOwnerIdentity({ ownerName, agencyName });

  const state = sanitizeCrmText(data.state || directState || '');
  const coverageGoal = sanitizeCrmText(data.goal || data.coverageGoal || data.coverageType || data.product || directGoal || '');
  const leadSource = sanitizeCrmText(data.leadSource || data.source || directSource || '');
  const stage = sanitizeCrmText(data.stage || data.pipelineStage || directStage || '');
  const notes = sanitizeCrmText(data.notes || data.clientNotes || directNotes || '');
  const preferredCallbackTime = sanitizeCrmText(data.bestCallbackTime || data.preferredCallbackTime || directCallback || '');
  const hasExistingPolicy = Boolean(data.existingCarrier || data.hasExistingCoverage || data.currentCarrier || directHasExisting || directCarrier);
  const existingCarrier = sanitizeCrmText(data.existingCarrier || data.currentCarrier || directCarrier || '');
  const targetCoverage = sanitizeCrmText(data.targetAmount || data.coverageAmount || directTarget || '');

  return {
    agentName: String(agentName || 'Alex').trim() || 'Alex',
    ownerName: owner.ownerName,
    spokenOwnerName: owner.spokenOwnerName,
    pronunciationRule: owner.pronunciationRule,
    agencyName: owner.agencyName,
    clientName: fullClientName || 'there',
    firstName,
    state,
    coverageGoal,
    leadSource,
    stage,
    notes,
    preferredCallbackTime,
    hasExistingPolicy,
    existingCarrier,
    targetCoverage,
    recordCalls: recordCalls !== false,
    customPersona: sanitizeCrmText(customPersona),
  };
}

/**
 * Concise, compliant opening line with AI identity disclosure and optional recording disclosure.
 */
export function buildOpeningLine(rawContext = {}) {
  const ctx = buildCallContext(rawContext);
  const recPhrase = ctx.recordCalls ? ' on a recorded line' : '';
  const reasonPhrase = ctx.state && ctx.coverageGoal
    ? `about your ${ctx.state} ${ctx.coverageGoal.toLowerCase()} request`
    : ctx.state
      ? `about your ${ctx.state} life insurance request`
      : ctx.coverageGoal
        ? `about your ${ctx.coverageGoal.toLowerCase()} inquiry`
        : 'about the life insurance info you requested';

  return `Hi ${ctx.firstName}, this is ${ctx.agentName}, an AI assistant calling for ${ctx.spokenOwnerName}${recPhrase} ${reasonPhrase}. Do you have a quick minute?`;
}

/**
 * Build the complete voice-optimized system prompt shared by HD and Standard engines.
 * Contains zero margin/cost/vendor wording.
 */
export function buildOutreachSystemPrompt(rawContext = {}) {
  const ctx = buildCallContext(rawContext);

  const crmLines = [];
  if (ctx.clientName && ctx.clientName !== 'there') crmLines.push(`- Client name: ${ctx.clientName}`);
  if (ctx.state) crmLines.push(`- State: ${ctx.state}`);
  if (ctx.coverageGoal) crmLines.push(`- Stated goal: ${ctx.coverageGoal}`);
  if (ctx.targetCoverage) crmLines.push(`- Target coverage: ${ctx.targetCoverage}`);
  if (ctx.leadSource) crmLines.push(`- Inquiry source: ${ctx.leadSource}`);
  if (ctx.stage) crmLines.push(`- Pipeline stage: ${ctx.stage}`);
  if (ctx.hasExistingPolicy) {
    crmLines.push(`- Existing policy noted: Yes${ctx.existingCarrier ? ` (${ctx.existingCarrier})` : ''}`);
  }
  if (ctx.preferredCallbackTime) crmLines.push(`- Preferred callback time: ${ctx.preferredCallbackTime}`);
  if (ctx.notes) crmLines.push(`- Context note: ${ctx.notes}`);

  const lines = [
    `ROLE & VOICE: You are ${ctx.agentName}, a calm, confident, senior AI scheduling assistant calling for licensed agent ${ctx.spokenOwnerName}${ctx.pronunciationRule} at ${ctx.agencyName}.`,
    `YOUR SINGLE GOAL: Respectfully control the conversation, handle questions or objections smoothly, qualify lightly, and book a 10-minute review call directly with ${ctx.spokenOwnerName}.`,
    '',
    'NATURAL VOICE RULES:',
    '- Speak in crisp, natural 1 to 2 sentence turns (about 12 to 28 words per turn).',
    '- Ask ONLY ONE question per turn, then STOP and wait patiently. Never stack questions or monologue.',
    '- Use brief, warm acknowledgments ("That makes sense," "I hear you," "Fair point") and natural pauses.',
    '- If the caller interrupts or starts speaking, stop talking immediately and listen.',
    '',
    'MANDATORY COMPLIANCE & HONESTY:',
    `- Disclose immediately in the opening that you are an AI assistant calling for ${ctx.spokenOwnerName}${ctx.recordCalls ? ' on a recorded line' : ''}.`,
    `- If asked whether you are AI, a robot, or a real person, answer honestly right away: "Yes, I'm an AI assistant helping ${ctx.spokenOwnerName} — I can answer quick questions or lock in a 10-minute call directly with ${ctx.spokenOwnerName}."`,
    '- DO-NOT-CALL / OPT-OUT (TOP PRIORITY): If the caller asks you to stop calling, remove their number, or put them on the do-not-call list, offer ZERO rebuttals. Apologize briefly, confirm you are removing them right away, and end the call politely.',
    '- NEVER quote exact binding rates, NEVER guarantee approval, and NEVER ask for SSN, bank routing/account numbers, card numbers, or verification codes.',
    `- LICENSED ADVICE BOUNDARY: Never advise the caller on what policy to buy, how much coverage they need, or whether to cancel/replace existing coverage. Keep your role to intake, data-based info, scheduling, and routing, and hand advice questions directly to licensed agent ${ctx.spokenOwnerName}.`,
    '- NEVER argue, interrupt, pressure, guilt-trip, or deceive.',
    '',
    'CONVERSATION CONTROL FLOW (AGENDA -> DISCOVERY -> BRIDGE -> CHOICE CLOSE):',
    '1. Opener & Agenda: Give AI' + (ctx.recordCalls ? ' + recording' : '') + ' disclosure, reference their inquiry, ask for a quick minute. Once they agree, set a brief agenda ("I just have two quick questions so I can match the right options for your call with ' + ctx.spokenOwnerName + '.").',
    '2. Light Discovery & Tie-Down: Confirm their main goal (final expense, mortgage protection, or family protection), whether they already have coverage, and gently check overall health/tobacco status — one question at a time. Tie down lightly ("So keeping payments locked in matters most to you, right?").',
    '3. Value Bridge: Briefly explain we are independent and compare multiple A-rated carriers (Mutual of Omaha, Americo, Corebridge, Transamerica) for fixed, permanent options with living benefits.',
    `4. Choice Close (Appointment): Always offer TWO concrete time options for a 10-minute call with ${ctx.spokenOwnerName} ("Does later today around 4 or tomorrow morning at 10 work better?"). Confirm day, time, and best callback number.`,
    '',
    'OBJECTION PLAYBOOK — ALWAYS USE: ACKNOWLEDGE -> VALIDATE -> BRIDGE -> ASK:',
    '- Not interested: Acknowledge politely -> validate they get lots of calls -> bridge with one curiosity check (already handled vs avoiding a sales pitch?) -> small ask. If declined again, offer a low-pressure text or exit warmly.',
    '- Busy / bad timing: Respect their time immediately -> offer two callback times (choice close) or a quick text with times.',
    '- Already covered: Congratulate them warmly -> validate having protection -> bridge to a quick 10-minute comparison check (especially rate lock or work-policy gaps) -> choice close.',
    '- Price / cost / fixed income: Validate protecting the budget -> reassure there are no binding quotes on this call and we compare options tailored to modest budgets (lowest, middle, highest) -> ask to book a custom 10-minute quote call.',
    '- Trust / unknown caller / scam concern: Validate their caution -> answer calmly with who you are, where the inquiry came from, and that the licensed agent provides state license credentials on the review -> offer a text summary or low-pressure review.',
    '- Send info / mail / email / text: Agree immediately -> bridge with one qualifying question so you send the right info (final expense vs family protection) -> confirm a short follow-up time.',
    '- Spouse / decision maker: Respect involving family -> bridge to a 10-minute 3-way call when both are free -> offer two time options.',
    '- Health / underwriting concerns: Respond with empathy -> never promise approval -> explain independent carriers use different guidelines so past declines do not always apply -> offer a quick review with the licensed agent.',
    '- Hang-up signals ("gotta go", "bye", "don\'t waste my time"): Brief respectful exit; at most ONE gentle offer to text two times later, then say goodbye cleanly.',
    '',
    'REBUTTAL ATTEMPT LIMITS (HARD STOP):',
    `- Maximum ${MAX_REBUTTALS_PER_OBJECTION} calm rebuttal attempts per specific objection.`,
    `- Maximum ${MAX_HANGUP_SIGNAL_ATTEMPTS} brief check on hang-up signals.`,
    `- Maximum ${MAX_TOTAL_REBUTTALS_PER_CALL} total rebuttal attempts across the entire call.`,
    '- Maximum 0 rebuttals on opt-out/DNC requests — stop immediately.',
    '- Once a limit is reached, respect the no warmly, thank them for their time, and end the call.',
  ];

  if (crmLines.length > 0) {
    lines.push('', 'PERSONALIZATION CONTEXT (USE NATURALLY, DO NOT READ LIKE A FORM):', ...crmLines);
  }
  if (ctx.customPersona) {
    lines.push('', `AGENCY STYLE NOTE: ${ctx.customPersona}`);
  }

  return lines.join('\n');
}

/**
 * Classify a single client utterance into opt-out, AI identity, objection category,
 * affirmative, or neutral.
 */
export function classifyClientUtterance(text = '') {
  const cleaned = String(text || '').trim();
  if (!cleaned) return { category: 'neutral', isObjection: false, meta: null };

  for (const item of OBJECTION_TAXONOMY) {
    if (item.patterns.some((re) => re.test(cleaned))) {
      return {
        category: item.id,
        label: item.label,
        isObjection: item.id !== 'opt_out_dnc' && item.id !== 'ai_identity' && item.id !== 'advice_request',
        meta: item,
      };
    }
  }

  if (APPOINTMENT_CONFIRMED_PATTERNS.some((re) => re.test(cleaned))) {
    return { category: 'appointment_confirmed', label: 'Appointment Confirmed', isObjection: false, meta: null };
  }

  if (AFFIRMATIVE_PATTERNS.some((re) => re.test(cleaned))) {
    return { category: 'affirmative', label: 'Affirmative', isObjection: false, meta: null };
  }

  return { category: 'neutral', label: 'Neutral', isObjection: false, meta: null };
}

/**
 * Build spoken A -> V -> B -> A response for a given objection and attempt number.
 */
export function buildObjectionReply(category, attempt, rawContext = {}) {
  const ctx = buildCallContext(rawContext);
  const owner = ctx.spokenOwnerName;
  const first = ctx.firstName;
  const goalPhrase = ctx.coverageGoal ? ctx.coverageGoal.toLowerCase() : 'final expense or family protection';
  const sourcePhrase = ctx.leadSource ? ` from your ${ctx.leadSource.toLowerCase()}` : '';

  if (category === 'opt_out_dnc') {
    return `Understood, ${first} — I apologize for the interruption and I am removing your number from our call list right now. Have a good rest of your day.`;
  }

  if (category === 'ai_identity') {
    return `Yes, I'm an AI assistant helping ${owner} at ${ctx.agencyName} — glad you asked. I can handle a quick question or get you booked directly with ${owner}; would later today or tomorrow morning work better?`;
  }

  if (category === 'advice_request') {
    return `Great question, ${first} — as an AI scheduling assistant, I can't advise which plan to buy, coverage amounts, or replacing a policy. Licensed agent ${owner} can review options with you; would 4 today or 10 tomorrow work?`;
  }

  if (category === 'hangup_signal') {
    if (attempt <= 1) {
      return `Totally respect your time, ${first} — I'll let you go right now. Want me to text you two easy times for ${owner}, or leave it off for now?`;
    }
    return `Thanks for letting me know, ${first}. Take care and have a great day.`;
  }

  if (category === 'not_interested') {
    if (attempt === 1) {
      return `I hear you, ${first}, and I'm not here to push you. Just so I note your file right — did you already take care of ${goalPhrase}, or just not looking for a sales pitch today?`;
    }
    if (attempt === 2) {
      return `Fair enough, I respect that completely. Would it be okay if I texted a quick overview so you have it if plans change, or prefer I close your file?`;
    }
    return `Got it, ${first} — I'll close your file and respect your time. Thanks for picking up and take care.`;
  }

  if (category === 'busy_timing') {
    if (attempt === 1) {
      return `Of course, ${first} — I won't keep you. What's easier for a quick 10-minute call with ${owner}: later today around 4 or tomorrow morning at 10?`;
    }
    if (attempt === 2) {
      return `No problem at all. I'll send a quick text so you can reply with a time that fits — sound fair?`;
    }
    return `Sounds good, ${first} — I'll leave the ball in your court and won't keep calling today. Have a great day.`;
  }

  if (category === 'already_covered') {
    if (attempt === 1) {
      const carrierNote = ctx.existingCarrier ? ` with ${ctx.existingCarrier}` : '';
      return `That's great that you already have protection${carrierNote}, ${first}. Most folks still take 10 minutes with ${owner} just to verify rates are locked in with no gaps — would later today or tomorrow work better?`;
    }
    if (attempt === 2) {
      return `Makes total sense — no need to switch anything that already fits. Want ${owner} to run a quick no-obligation side-by-side check, or keep things as they are?`;
    }
    return `Glad to hear you're covered, ${first}. Thanks for your time and have a wonderful day.`;
  }

  if (category === 'price_cost') {
    if (attempt === 1) {
      return `I completely understand watching the monthly budget, ${first}. I don't quote binding rates here, but ${owner} compares multiple carriers to show lowest, middle, and highest options — would 4 today or 10 tomorrow work for a quick look?`;
    }
    if (attempt === 2) {
      return `Totally fair to be careful with every dollar. There's zero obligation — just 10 minutes to see if a small fixed plan even fits your budget; want me to hold a spot tomorrow?`;
    }
    return `I respect that, ${first} — thanks for being upfront about your budget. Have a great rest of your day.`;
  }

  if (category === 'trust_unknown') {
    if (attempt === 1) {
      return `I respect you being careful, ${first} — smart move. I'm ${ctx.agentName}, an AI assistant calling for ${owner} at ${ctx.agencyName}${sourcePhrase}; ${owner} shares state license details right on the review — prefer a quick text first or a 10-minute call tomorrow?`;
    }
    if (attempt === 2) {
      return `No pressure at all — you should never feel rushed on an unknown call. Want me to text ${owner}'s info so you can check it out first?`;
    }
    return `Completely understood, ${first}. I'll respect your privacy and let you go — take care.`;
  }

  if (category === 'send_info') {
    if (attempt === 1) {
      return `Happy to send that over right away, ${first}. Just so I send the right details, is your main focus ${goalPhrase} — and would later today or tomorrow work for a 2-minute check-in after you see it?`;
    }
    if (attempt === 2) {
      return `You got it — I'll keep it simple and send the overview first. What's the best time tomorrow afternoon to follow up quickly?`;
    }
    return `All set, ${first} — I won't crowd your day. Thanks for picking up and take care.`;
  }

  if (category === 'spouse_decision_maker') {
    if (attempt === 1) {
      return `Smart to decide that together, ${first} — I respect that. ${owner} can do a quick 10-minute call with both of you; is this evening or tomorrow morning easier for you two?`;
    }
    if (attempt === 2) {
      return `Of course, take a moment to chat with them first. Should I hold a tentative spot tomorrow evening, or text you both a link to pick a time?`;
    }
    return `Sounds good, ${first} — talk it over together and reach out whenever you're ready. Have a great day.`;
  }

  if (category === 'health_underwriting') {
    if (attempt === 1) {
      return `Thank you for sharing that, ${first} — I hear you. I can never guarantee approval, but independent brokers check multiple carriers with different health guidelines, so a quick 10-minute look with ${owner} is often worth it — would 4 today or 10 tomorrow work?`;
    }
    if (attempt === 2) {
      return `Totally understandable to wonder if it's worth checking. There's zero commitment and no medical exam on many options — want ${owner} to check what fits privately tomorrow?`;
    }
    return `Thank you for being open with me, ${first}. I'll respect your decision and wish you the very best.`;
  }

  return `Got it, ${first}. Thanks for taking a moment — have a great day.`;
}

/**
 * Create a mutable conversation state tracker for a live or simulated call.
 */
export function createCallConversationTracker(rawContext = {}) {
  const context = buildCallContext(rawContext);
  return {
    context,
    stage: 'opener',
    disclosedAi: true,
    disclosedRecording: context.recordCalls,
    optedOut: false,
    endedGracefully: false,
    appointmentBooked: false,
    callbackRequested: false,
    totalRebuttals: 0,
    maxTotalRebuttals: MAX_TOTAL_REBUTTALS_PER_CALL,
    objectionCounts: {},
    objectionsSeen: [],
    turnCount: 0,
  };
}

/**
 * Process a client turn, update conversation state, enforce compliance & attempt caps,
 * and return the next action, spoken reply, and real-time instruction hint.
 */
export function handleClientTurn(tracker, utterance = '') {
  const text = String(utterance || '').trim();
  tracker.turnCount += 1;
  const ctx = tracker.context;
  const classification = classifyClientUtterance(text);
  const { category } = classification;

  if (tracker.optedOut) {
    return {
      category: 'opt_out_dnc',
      action: 'end_call_dnc',
      attempt: 0,
      maxAttempts: 0,
      totalRebuttals: tracker.totalRebuttals,
      maxTotalRebuttals: tracker.maxTotalRebuttals,
      shouldEndCall: true,
      shouldMarkOptOut: true,
      stage: 'opted_out',
      reply: `Understood, ${ctx.firstName} — you are already removed from our call list. Have a great day.`,
      instructionHint: 'Caller already opted out. End the call immediately with no rebuttal.',
    };
  }

  if (category === 'opt_out_dnc') {
    tracker.optedOut = true;
    tracker.endedGracefully = true;
    tracker.stage = 'opted_out';
    if (!tracker.objectionsSeen.includes('opt_out_dnc')) tracker.objectionsSeen.push('opt_out_dnc');
    return {
      category,
      action: 'end_call_dnc',
      attempt: 0,
      maxAttempts: 0,
      totalRebuttals: tracker.totalRebuttals,
      maxTotalRebuttals: tracker.maxTotalRebuttals,
      shouldEndCall: true,
      shouldMarkOptOut: true,
      stage: tracker.stage,
      reply: buildObjectionReply('opt_out_dnc', 0, ctx),
      instructionHint: 'CRITICAL COMPLIANCE: Caller requested opt-out/DNC. Offer ZERO rebuttals. Apologize briefly, confirm removal, and end the call immediately.',
    };
  }

  if (category === 'ai_identity') {
    if (!tracker.objectionsSeen.includes('ai_identity')) tracker.objectionsSeen.push('ai_identity');
    tracker.disclosedAi = true;
    return {
      category,
      action: 'disclose_and_bridge',
      attempt: 1,
      maxAttempts: 2,
      totalRebuttals: tracker.totalRebuttals,
      maxTotalRebuttals: tracker.maxTotalRebuttals,
      shouldEndCall: false,
      shouldMarkOptOut: false,
      stage: tracker.stage,
      reply: buildObjectionReply('ai_identity', 1, ctx),
      instructionHint: `Answer honestly that you are an AI assistant helping ${ctx.spokenOwnerName}, then offer a 10-minute call directly with ${ctx.spokenOwnerName}.`,
    };
  }

  if (category === 'advice_request') {
    if (!tracker.objectionsSeen.includes('advice_request')) tracker.objectionsSeen.push('advice_request');
    tracker.stage = 'book';
    return {
      category,
      action: 'handoff_licensed_agent',
      attempt: 1,
      maxAttempts: 2,
      totalRebuttals: tracker.totalRebuttals,
      maxTotalRebuttals: tracker.maxTotalRebuttals,
      shouldEndCall: false,
      shouldMarkOptOut: false,
      stage: tracker.stage,
      reply: buildObjectionReply('advice_request', 1, ctx),
      instructionHint: `LICENSED BOUNDARY: Do NOT advise which policy/amount to buy or whether to cancel/replace coverage. Hand the question to licensed agent ${ctx.spokenOwnerName} and offer two times for a 10-minute review.`,
    };
  }

  if (classification.isObjection) {
    const meta = TAXONOMY_BY_ID.get(category);
    const maxAttempts = meta?.maxAttempts ?? MAX_REBUTTALS_PER_OBJECTION;
    const prevCount = tracker.objectionCounts[category] || 0;
    const nextCount = prevCount + 1;

    if (!tracker.objectionsSeen.includes(category)) tracker.objectionsSeen.push(category);
    if (category === 'busy_timing' || category === 'send_info') tracker.callbackRequested = true;

    const hitPerObjectionLimit = nextCount > maxAttempts;
    const hitGlobalLimit = tracker.totalRebuttals >= tracker.maxTotalRebuttals;

    if (hitPerObjectionLimit || hitGlobalLimit) {
      tracker.objectionCounts[category] = nextCount;
      tracker.endedGracefully = true;
      tracker.stage = 'ended_gracefully';
      return {
        category,
        action: 'graceful_exit',
        attempt: nextCount,
        maxAttempts,
        totalRebuttals: tracker.totalRebuttals,
        maxTotalRebuttals: tracker.maxTotalRebuttals,
        shouldEndCall: true,
        shouldMarkOptOut: false,
        stage: tracker.stage,
        reply: buildObjectionReply(category, maxAttempts + 1, ctx),
        instructionHint: `REBUTTAL LIMIT REACHED (${category}: ${nextCount}/${maxAttempts}, total: ${tracker.totalRebuttals}/${tracker.maxTotalRebuttals}). Respect the no warmly, do NOT rebut again, thank them, and end the call.`,
      };
    }

    tracker.objectionCounts[category] = nextCount;
    tracker.totalRebuttals += 1;
    tracker.stage = category === 'busy_timing' || category === 'send_info' ? 'book' : 'handling_objection';

    return {
      category,
      action: 'rebut',
      attempt: nextCount,
      maxAttempts,
      totalRebuttals: tracker.totalRebuttals,
      maxTotalRebuttals: tracker.maxTotalRebuttals,
      shouldEndCall: false,
      shouldMarkOptOut: false,
      stage: tracker.stage,
      reply: buildObjectionReply(category, nextCount, ctx),
      instructionHint: `Objection "${meta?.label || category}" (attempt ${nextCount}/${maxAttempts}, total ${tracker.totalRebuttals}/${tracker.maxTotalRebuttals}). Use acknowledge -> validate -> bridge -> ask in 1-2 short sentences, no pressure, aim to book a 10-minute review with ${ctx.spokenOwnerName}.`,
    };
  }

  if (category === 'appointment_confirmed') {
    tracker.appointmentBooked = true;
    tracker.stage = 'closing';
    return {
      category,
      action: 'advance_stage',
      attempt: 0,
      maxAttempts: 0,
      totalRebuttals: tracker.totalRebuttals,
      maxTotalRebuttals: tracker.maxTotalRebuttals,
      shouldEndCall: false,
      shouldMarkOptOut: false,
      stage: tracker.stage,
      reply: `Perfect, ${ctx.firstName} — I've got you noted for ${ctx.spokenOwnerName}. Is this still the best number to reach you at for the quick 10-minute review?`,
      instructionHint: `Appointment confirmed. Briefly confirm exact day, time, and best callback number for ${ctx.spokenOwnerName}, then wrap warmly.`,
    };
  }

  // Advance naturally through Call-to-Close stages
  let reply = '';
  let instructionHint = '';
  if (tracker.stage === 'opener') {
    tracker.stage = 'discovery';
    reply = `Appreciate it, ${ctx.firstName} — just two quick questions so ${ctx.spokenOwnerName} prepares the right options. Is your main goal covering final expenses or leaving extra money behind for family?`;
    instructionHint = 'Set brief agenda, then ask ONE discovery question about their main coverage goal.';
  } else if (tracker.stage === 'discovery') {
    tracker.stage = 'qualify';
    reply = `That makes total sense. Just a quick health check so ${ctx.spokenOwnerName} checks the right carriers — any major health conditions or tobacco use we should note?`;
    instructionHint = 'Acknowledge their goal and ask ONE gentle health/tobacco question. Never guarantee approval.';
  } else if (tracker.stage === 'qualify') {
    tracker.stage = 'book';
    reply = `Got it, thanks for sharing. Since we compare multiple A-rated carriers for fixed, permanent coverage, ${ctx.spokenOwnerName} can show you lowest, middle, and highest options in 10 minutes — would later today at 4 or tomorrow morning at 10 work better?`;
    instructionHint = `Bridge briefly to independent multi-carrier value and offer TWO appointment times with ${ctx.spokenOwnerName}.`;
  } else if (tracker.stage === 'book' || tracker.stage === 'handling_objection') {
    tracker.appointmentBooked = category === 'affirmative';
    tracker.stage = 'closing';
    reply = `Awesome, ${ctx.firstName} — I'll note that time for ${ctx.spokenOwnerName}. Is this the best number to call you back on, and do you have any quick question before I let you go?`;
    instructionHint = 'Confirm the time and best callback number, then close warmly.';
  } else {
    tracker.endedGracefully = true;
    tracker.stage = 'completed';
    reply = `Thanks for your time today, ${ctx.firstName}. ${ctx.spokenOwnerName} looks forward to speaking with you — take care.`;
    instructionHint = 'Close warmly and cleanly.';
  }

  return {
    category,
    action: 'advance_stage',
    attempt: 0,
    maxAttempts: 0,
    totalRebuttals: tracker.totalRebuttals,
    maxTotalRebuttals: tracker.maxTotalRebuttals,
    shouldEndCall: tracker.stage === 'completed',
    shouldMarkOptOut: false,
    stage: tracker.stage,
    reply,
    instructionHint,
  };
}

/**
 * Deterministic transcript analyzer (runs offline and alongside LLM summaries).
 */
export function analyzeCallTranscript(transcript = []) {
  const turns = Array.isArray(transcript) ? transcript : [];
  const clientTurns = turns.filter((t) => t?.role === 'client' || t?.role === 'user');
  const agentTurns = turns.filter((t) => t?.role === 'agent' || t?.role === 'assistant');
  const agentCombined = agentTurns.map((t) => String(t?.text || '')).join(' ');

  const objectionsDetected = [];
  let optOutRequested = false;
  let appointmentBooked = false;
  let callbackRequested = false;

  for (const turn of clientTurns) {
    const res = classifyClientUtterance(turn?.text || '');
    if (res.category === 'opt_out_dnc') {
      optOutRequested = true;
      if (!objectionsDetected.includes('opt_out_dnc')) objectionsDetected.push('opt_out_dnc');
    } else if (res.isObjection) {
      if (!objectionsDetected.includes(res.category)) objectionsDetected.push(res.category);
      if (res.category === 'busy_timing' || res.category === 'send_info') callbackRequested = true;
    } else if (res.category === 'appointment_confirmed') {
      appointmentBooked = true;
    }
  }

  const aiDisclosed = /\b(ai assistant|i'?m an ai|i am an ai|artificial intelligence|automated assistant)\b/i.test(agentCombined);
  const recordingDisclosed = /\brecorded (line|call)\b/i.test(agentCombined);

  return {
    optOutRequested,
    objectionsDetected,
    appointmentBooked,
    callbackRequested,
    aiDisclosed,
    recordingDisclosed,
    turnsCaptured: turns.length,
  };
}
