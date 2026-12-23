export interface KnowledgeEntry {
  id: string;
  category:
    | 'Objections'
    | 'Underwriting'
    | 'Products'
    | 'Commissions & Chargebacks'
    | 'Scripts & Closing'
    | 'Compliance & Basics';
  title: string;
  keywords: string[];
  answer: string;
  bullets?: string[];
  script?: string;
  followUps?: string[];
}

export const INSURANCE_KNOWLEDGE: KnowledgeEntry[] = [
  // === OBJECTIONS ===
  {
    id: 'obj-think-about-it',
    category: 'Objections',
    title: 'Handling "I need to think about it"',
    keywords: ['think about it', 'call me back', 'sleep on it', 'hesitate', 'later', 'objection', 'stall'],
    answer:
      'Use the **A.C.E. method** (Acknowledge → Clarify → Transition). "I need to think about it" almost always masks either a budget concern or unclear value/urgency.',
    bullets: [
      'Never argue or speed up your voice—slow down and stay calm.',
      'Isolate whether it is **coverage clarity** or **monthly budget**.',
      'Move straight to verifying basic health eligibility while they think.',
    ],
    script:
      "I completely understand, [Name]. When folks tell me they need to think about it, it's usually one of two things: either the monthly payment doesn't feel comfortable yet, or you're not 100% sure how this protects your family. Which one is it for you? ... Let's double-check what you even qualify for first—do you take any daily prescription medications?",
    followUps: ['Too expensive objection', 'Talk to my spouse objection', 'Closing checklist'],
  },
  {
    id: 'obj-too-expensive',
    category: 'Objections',
    title: 'Handling "It’s too expensive / I can’t afford it"',
    keywords: ['too expensive', 'cost', 'price', 'afford', 'budget', 'tight on money', 'cheaper', 'high premium'],
    answer:
      'Validate their budget immediately, then lower the **coverage amount** to hit a comfortable monthly payment rather than losing the family’s protection altogether. Any coverage locked in beats zero coverage.',
    bullets: [
      'Present 3 tiers (Gold / Silver / Bronze) so they choose their own comfort level.',
      'For Final Expense, even $5k–$10k lifts the immediate funeral burden.',
      'For Mortgage Protection, anchor against the monthly mortgage payment vs. protecting the house.',
    ],
    script:
      "I hear you completely—household budgets are tight right now. We never want a policy that strains your monthly bills. If we trimmed this down to a comfortable [lower $ amount] per month so your family still has protection locked in, would that fit much better?",
    followUps: ['Handling I need to think about it', 'What is AP?', 'Explain draft dates'],
  },
  {
    id: 'obj-spouse',
    category: 'Objections',
    title: 'Handling "I need to talk to my spouse"',
    keywords: ['spouse', 'wife', 'husband', 'partner', 'daughter', 'son', 'talk to family', 'ask my'],
    answer:
      'Agree that big family decisions should involve the spouse—then offer to put the quote together **or** invite them on a 5-minute 3-way call right now while facts are fresh.',
    bullets: [
      'Confirm they actually like the plan before setting the callback.',
      'Always lock an exact day and time on the calendar with both people.',
    ],
    script:
      "That makes total sense—you should both feel great about this. If it were just up to you, would this be the right fit? ... Awesome. To save you from having to repeat all the medical underwriting details, what's a good time tomorrow—morning or afternoon—when the three of us can hop on for 5 minutes?",
    followUps: ['Follow-up text template', 'Handling I need to think about it'],
  },
  {
    id: 'obj-work-insurance',
    category: 'Objections',
    title: 'Handling "I already have life insurance through work"',
    keywords: ['through work', 'job', 'employer', 'group coverage', 'group life', 'work policy'],
    answer:
      'Work group life is a nice bonus, **not** portable permanent protection. If a client changes jobs, gets laid off, retires, or becomes disabled, work coverage usually disappears.',
    bullets: [
      'Group plans rarely cover full mortgage balances or final expenses after retirement.',
      'Rates often jump sharply when you try to convert group policies later.',
    ],
    script:
      "I'm glad you have group coverage—that's a great perk. Quick question: if you ever changed jobs, got laid off, or retired, does that policy follow you or stay with the company? ... Exactly. Private coverage belongs to **you**, not your employer, so your family is protected no matter what.",
    followUps: ['Already have AARP / burial policy', 'Mortgage protection pitch'],
  },
  {
    id: 'obj-already-have-fe',
    category: 'Objections',
    title: 'Handling "I already have burial insurance / AARP"',
    keywords: ['already have', 'aarp', 'colonial penn', '9.95', 'burial policy', 'covered', 'existing policy'],
    answer:
      'Compliment them for being proactive, then ask **two calm diagnostic questions**: Is the rate locked forever? Does the coverage expire at age 80 or carry a 2-year waiting period?',
    bullets: [
      'Many mail-in term plans (like age-banded policies) increase every 5 years and expire around age 80.',
      'Always respect **replacement regulations**—never cancel an existing policy before the new one is issued and delivered.',
    ],
    script:
      "That's fantastic that you're already proactive—I'm not here to talk you out of something good. Out of curiosity, do you know if that rate is locked in for life and covers you past age 80, or is it a plan that goes up as you get older? Let's compare side-by-side just to make sure you're protected properly.",
    followUps: ['Replacement rules / 1035', 'Mutual of Omaha pitch'],
  },
  {
    id: 'obj-invest-diff',
    category: 'Objections',
    title: 'Handling "Buy term and invest the difference"',
    keywords: ['buy term', 'invest the difference', 'stock market', '401k', 'dave ramsey', 'market returns'],
    answer:
      'Agree with investing! Then point out **instant estate creation** (term creates $500k on day 1 while savings take decades) and **0% floor protection** (for IUL buyers).',
    script:
      "I love that you're investing. If you put $100/month in the market today, how many years would it take to build a $500,000 safety net for your family? ... Term creates that estate on day one for pennies on the dollar while your investments grow. And if you want tax-advantaged upside with a 0% floor against crashes, pairing term with a properly funded IUL gives you both worlds.",
    followUps: ['What is an IUL?', 'IUL fees objection'],
  },
  {
    id: 'obj-young-healthy',
    category: 'Objections',
    title: 'Handling "I’m young and healthy, I don’t need it yet"',
    keywords: ['young', 'healthy', 'dont need it', "don't need it", 'wait', 'later in life'],
    answer:
      'Youth and health are their biggest **financial advantage**. Life insurance is bought with health—money only pays for it. Waiting risks rate jumps or uninsurability.',
    script:
      "Being young and healthy is actually the best time—it means you lock in the absolute lowest rates a carrier offers, similar to locking in a low interest rate on a house. If health changes later, the cost multiplies. Let's check your baseline rate in 2 minutes with Instabrain or Corebridge Quick Issue.",
    followUps: ['Instabrain pitch', 'Corebridge pitch'],
  },
  {
    id: 'obj-iul-scam',
    category: 'Objections',
    title: 'Handling "IULs are expensive / have high fees"',
    keywords: ['iul scam', 'iul fees', 'universal life expensive', 'cash value scam', '0% floor'],
    answer:
      'Acknowledge that **poorly designed** IULs fail—usually when underfunded or sold as a short-term savings account. A **max-funded IUL** minimizes cost of insurance relative to cash value growth and offers a 0% floor.',
    bullets: [
      'Highlight that market drops do not erase principal/credited gains (0% floor, subject to policy charges).',
      'Remind clients an IUL is a **long-term** financial tool, not a 2-year emergency fund.',
    ],
    script:
      "I'm glad you asked because there's a lot of noise online. An IUL only disappoints when it's underfunded or treated like a short-term savings account. Structured properly for long-term tax-advantaged growth with a 0% floor, it complements a 401(k) while adding living benefits. Let's look at the actual illustration numbers together.",
    followUps: ['What is an IUL?', 'Americo ROP + IUL pairing'],
  },
  {
    id: 'obj-mail-info',
    category: 'Objections',
    title: 'Handling "Just mail/email me some information"',
    keywords: ['mail me', 'send me info', 'email me', 'brochure', 'pamphlet', 'send a quote'],
    answer:
      'Sending a generic brochure usually stalls because **exact pricing depends on health & medications**. Ask 2 quick qualifying questions so what you send actually reflects what they can get.',
    script:
      "I'd be happy to send you clear numbers instead of a generic brochure. So I don't send you a rate you can't actually qualify for, are you currently taking any heart, lung, or insulin medications, and do you use tobacco?",
    followUps: ['Follow-up text template', 'Pivot Ladder'],
  },

  // === UNDERWRITING ===
  {
    id: 'uw-types',
    category: 'Underwriting',
    title: 'Simplified Issue vs. Guaranteed Issue vs. Fully Underwritten',
    keywords: ['simplified issue', 'guaranteed issue', 'fully underwritten', 'gi', 'si', 'medical exam', 'no exam'],
    answer:
      'Life insurance underwriting falls into three main tiers—matching the right tier saves you declined apps and wasted calls:',
    bullets: [
      '**Fully Underwritten**: Lowest cost & highest face amounts, may require paramed exam, labs, and APS medical records.',
      '**Simplified Issue (SI)**: No medical exam! Answers health questions + instant Rx/MIB check (e.g., Living Promise, Eagle Select, SimpliNow, Transamerica FE).',
      '**Guaranteed Issue (GI)**: Zero health questions, zero exam, **2-year graded/modified death benefit** (return of premiums + interest if natural death in yrs 1–2; accidental usually full). Example: Corebridge GIWL (50–80, up to $25k), MoO GI.',
    ],
    followUps: ['GI-everywhere triggers', 'What is a graded benefit?', 'Pivot Ladder'],
  },
  {
    id: 'uw-rx-mib',
    category: 'Underwriting',
    title: 'How Rx Check, MIB, and Build Charts Work',
    keywords: ['rx check', 'prescription check', 'mib', 'medical information bureau', 'build chart', 'height weight', 'bmi'],
    answer:
      'Even with "no exam," carriers electronically pull **prescription history (Rx check)**, **MIB (previous insurance applications/impairments)**, and **MVR (driving record)** in seconds.',
    bullets: [
      'Always ask the client about medications and fill dates *before* picking a carrier—surprises trigger instant declines or rate bumps.',
      'Build charts cap maximum height/weight per carrier (Mutual of Omaha TLE/IULE declines if over the build chart).',
      'Be honest on every health question—withholding conditions creates contestability risk.',
    ],
    followUps: ['Check Eliquis', 'What is contestability?', 'Search knockout medications'],
  },
  {
    id: 'uw-table-rating',
    category: 'Underwriting',
    title: 'Table Ratings & Rate Classes Explained',
    keywords: ['table rating', 'table 4', 'substandard', 'rate class', 'preferred', 'standard'],
    answer:
      'Carriers price risk using classes like Preferred Plus, Preferred, Standard, and **Table Ratings (Table 1–8+ / A–H)** for extra medical risk. Each table generally adds ~25% to base standard mortality cost.',
    bullets: [
      'In this training guide, **Mutual of Omaha TLE/IULE** declines ratings above **Table 4**.',
      'If a client gets heavily table-rated on term, consider pivoting to simplified Final Expense for partial coverage.',
    ],
    followUps: ['Mortgage protection knockouts', 'Term pivot rule'],
  },
  {
    id: 'uw-graded-benefit',
    category: 'Underwriting',
    title: 'What Is a Graded vs. Level vs. Modified Benefit?',
    keywords: ['graded benefit', 'level benefit', 'modified', 'waiting period', 'two year wait', '2 year waiting'],
    answer:
      'Understanding payout timing protects both the client and your persistency:',
    bullets: [
      '**Level Benefit**: **100% immediate day-one coverage** for natural and accidental death.',
      '**Graded / Modified Benefit**: Partial payout or return-of-premium + interest during **Years 1–2** for natural death (typically 100% for accidental death), then full payout after Year 2.',
      'Always explain a 2-year waiting period **clearly** before submitting so the family is never blindsided.',
    ],
    followUps: ['GI-everywhere triggers', 'Pivot Ladder'],
  },
  {
    id: 'uw-contestability',
    category: 'Underwriting',
    title: 'Contestability Period & Free-Look Period',
    keywords: ['contestability', 'free look', 'free-look', '2 year contestability', 'cancel policy', 'refund'],
    answer:
      'Two key consumer-protection windows every new agent must know:',
    bullets: [
      '**Free-Look Period (typically 10–30 days depending on state)**: Policy owner can review and cancel for a **full refund** of premiums paid.',
      '**Contestability Period (first 2 years)**: Carrier may investigate the application for **material misrepresentation** if death occurs within 2 years. Never omit conditions or meds!',
    ],
    followUps: ['Replacement rules / 1035', 'Chargebacks explained'],
  },
  {
    id: 'uw-lookback',
    category: 'Underwriting',
    title: 'How Lookback Windows Work',
    keywords: ['lookback', 'look-back', 'within 2 years', 'last 2 yrs', 'last 4 yrs', 'last 5 yrs', 'recency'],
    answer:
      'A **lookback window** asks whether a diagnosis, hospitalization, surgery, or medication occurred within the past X months/years (commonly 6 mo, 12 mo, 2 yrs, 4 yrs, 5 yrs, or 10 yrs).',
    bullets: [
      'Example: Heart attack over **2 yrs** ago clears Mutual of Omaha Living Promise, whereas under 2 yrs pivots to Americo or Transamerica Select.',
      'Even a **refill** of a restricted med inside the window can count as "treated." Verify exact dates!',
    ],
    followUps: ['Heart attack rules', 'Stroke rules', 'Open Walkthrough'],
  },

  // === PRODUCTS ===
  {
    id: 'prod-fe',
    category: 'Products',
    title: 'What Is Final Expense (Burial Insurance)?',
    keywords: ['final expense', 'burial', 'funeral', 'whole life', 'living promise', 'eagle select', 'simplinow'],
    answer:
      'Simplified-issue permanent **whole life insurance** typically from $5,000–$50,000 designed to cover funeral costs, final medical bills, and small debts.',
    bullets: [
      'Rates **never increase** and coverage **never expires** as long as premiums are paid.',
      'Carrier order in our guide: **Mutual of Omaha Living Promise** first → **Americo Eagle Select** second → **Transamerica Select** for tougher health → **Graded** → **Guaranteed Issue**.',
    ],
    followUps: ['Pivot Ladder', 'Mutual of Omaha pitch', 'Americo pitch'],
  },
  {
    id: 'prod-mp',
    category: 'Products',
    title: 'What Is Mortgage Protection Insurance?',
    keywords: ['mortgage protection', 'mp', 'homeowner', 'house payoff', 'hms', 'cbo'],
    answer:
      'Typically a **simplified-issue level term or ROP (cash-back) term** sized to cover a homeowner’s mortgage balance or years of payments if death (or illness, with living benefits) hits.',
    bullets: [
      'Our guide’s #1 Mortgage Protection carrier is **Americo (HMS / CBO)** — 100% instant decision (accept or reject).',
      'Any "Yes" health answer on Americo HMS/CBO declines with no graded fallback—pivot to **Americo Eagle Select → Transamerica Select** for partial mortgage protection.',
    ],
    followUps: ['Mortgage protection knockouts', 'Americo pitch', 'ROP Term + IUL pairing'],
  },
  {
    id: 'prod-rop-iul',
    category: 'Products',
    title: 'Return of Premium (ROP) Term + IUL Pairing',
    keywords: ['rop', 'return of premium', 'cash back term', 'cash-back', 'money back'],
    answer:
      'An **ROP term** refunds 100% of eligible base premiums if the client outlives the term. Pairing it with a **max-funded IUL** lets homeowners protect the house now while building long-term tax-advantaged cash value.',
    script:
      '"Protect the house, and get your premiums back if you outlive the term."',
    followUps: ['What is an IUL?', 'Americo pitch'],
  },
  {
    id: 'prod-iul',
    category: 'Products',
    title: 'What Is Indexed Universal Life (IUL)?',
    keywords: ['iul', 'indexed universal life', 'cash value', 'tax free', 'retirement supplement'],
    answer:
      'Permanent cash-value life insurance whose interest crediting tracks an index (e.g., S&P 500) with a **0% floor** (no negative index losses) and a **cap or participation rate**.',
    bullets: [
      'Best carriers in our lineup: **Mutual of Omaha**, **Transamerica**, or **Corebridge**.',
      'Not direct stock market investing—designed for lifelong protection, living benefits, and long-term tax-advantaged policy loans.',
      'Remember to emphasize long-term commitment and proper funding.',
    ],
    followUps: ['IUL fees objection', 'Living benefits explained'],
  },
  {
    id: 'prod-living-benefits',
    category: 'Products',
    title: 'Living Benefits (Accelerated Death Benefit Riders)',
    keywords: ['living benefits', 'chronic illness', 'critical illness', 'terminal illness', 'rider', 'abr'],
    answer:
      'Riders that let a policy owner **accelerate part of their own death benefit while still living** if diagnosed with a qualifying chronic, critical, or terminal illness.',
    bullets: [
      'In our lineup, **Transamerica** leads on Living Benefits (score 5/5).',
      'Great pitch: *"Coverage that helps you while you\'re living, not just after."*',
    ],
    followUps: ['Transamerica pitch', 'Agency fit scores'],
  },
  {
    id: 'prod-term-vs-whole',
    category: 'Products',
    title: 'Term Life vs. Whole Life — Simple Comparison',
    keywords: ['term vs whole', 'difference between term and whole', 'permanent vs term', 'term or whole'],
    answer:
      'Explain it to clients like **renting vs. owning a home**:',
    bullets: [
      '**Term Life** (10, 20, 30 yrs): Much larger coverage for less money during peak debt/family years. Ends when term expires (unless renewed/converted).',
      '**Whole Life** (e.g., Final Expense): Permanent lifelong coverage, locked premium, builds modest cash value, never expires.',
    ],
    followUps: ['What is an IUL?', 'What is Final Expense?'],
  },

  // === COMMISSIONS & CHARGEBACKS ===
  {
    id: 'comm-ap',
    category: 'Commissions & Chargebacks',
    title: 'What Is AP (Annualized Premium) & How Commissions Work',
    keywords: ['ap', 'annualized premium', 'annual premium', 'commission', 'comp level', 'how do i get paid', 'override', 'advance'],
    answer:
      '**AP (Annualized Premium)** is simply `Monthly Premium × 12`. Your gross commission is based on **AP × your Contract Level %** (often paid as an **advance**, e.g., 75%–9 months upfront, with the remainder earned in months 10–12).',
    bullets: [
      'Example: $100/mo policy = **$1,200 AP**. At a 90% comp level, gross annual commission = **$1,080**.',
      '**Overrides**: Agency builders earn the *spread* between their comp level and a downline agent’s comp level (e.g., 110% − 90% = 20% override on team AP).',
      '**As-Earned vs. Advance**: As-earned pays month-by-month as premiums clear; advances pay upfront (faster cash flow, but carry chargeback risk if the policy lapses early).',
    ],
    followUps: ['Chargebacks explained', 'What is my total AP?', 'Persistency tips'],
  },
  {
    id: 'comm-chargebacks',
    category: 'Commissions & Chargebacks',
    title: 'Chargebacks: What They Are & How to Avoid Them',
    keywords: ['chargeback', 'clawback', 'lapse', 'cancel', 'negative balance', 'nsf', 'bounced draft'],
    answer:
      'A **chargeback** happens when you received an **advanced commission** upfront, and the client cancels or misses payments before the advance is fully earned (usually within months 1–9). The carrier claws back the unearned portion.',
    bullets: [
      '**Best Prevention #1**: Set the ACH draft date **1–3 days AFTER** the client’s Social Security check or paycheck clears!',
      '**Best Prevention #2**: Never oversell budget—a smaller affordable policy beats a lapsed big one.',
      '**Best Prevention #3**: Send a welcome card/text and do a **first-draft confirmation call** + 30-day check-in.',
      'Natural death after policy issue typically does **not** trigger a standard chargeback (check each carrier’s contract for exact rules).',
    ],
    followUps: ['What is good persistency?', 'Show my tasks', 'Draft date tips'],
  },
  {
    id: 'comm-persistency',
    category: 'Commissions & Chargebacks',
    title: 'Persistency & 13-Month Target',
    keywords: ['persistency', '13 month', 'retention', 'keep policies', 'draft date', 'ach', 'social security'],
    answer:
      '**Persistency** measures the % of your policies that stay active (commonly tracked at 13 months). Strong agencies target **80%–85%+** persistency—it protects your income, unlocks bonuses, and prevents carrier restrictions.',
    bullets: [
      'Align drafts with Social Security rules (1st, 3rd, or 2nd/3rd/4th Wednesday of the month!).',
      'Always collect a backup phone number or beneficiary contact during the e-app.',
      'Check pending/first-draft tasks in your **Tasks** tab every week.',
    ],
    followUps: ['Chargebacks explained', 'Show my tasks'],
  },

  // === SCRIPTS & CLOSING ===
  {
    id: 'script-opening',
    category: 'Scripts & Closing',
    title: 'Simple First-Call Opening Script',
    keywords: ['opening script', 'intro script', 'first call', 'how to start call', 'phone script'],
    answer:
      'Keep your opening calm, direct, and low-pressure—sound like a helpful advisor, not a telemarketer:',
    script:
      "Hi [Name], this is [Agent] calling back about the life insurance / mortgage protection request you filled out for your family in [State]. My job is simple—I compare the top A-rated carriers to see what you actually qualify for and fits your budget. Do you have 5 quick minutes with a pen handy?",
    followUps: ['Closing checklist', 'Follow-up text template', 'Start Walkthrough'],
  },
  {
    id: 'script-closing',
    category: 'Scripts & Closing',
    title: 'Smooth Assumptive Closing Checklist',
    keywords: ['close', 'closing', 'ask for sale', 'close on first call', 'e-app', 'transition to app'],
    answer:
      'Once the client picks their comfort option (Gold / Silver / Bronze), transition naturally into the application:',
    bullets: [
      '1. Ask: *"Which of those three options fits your monthly budget most comfortably?"*',
      '2. Verify who they want as **Primary & Contingent Beneficiary**.',
      '3. Confirm spelling of legal name, address, DOB, and driver’s license/SSN inside the carrier e-app.',
      '4. Align **draft date** 1–3 days after payday or Social Security.',
      '5. Set a **30-day check-in** reminder in iAgent Tasks to build referrals and protect persistency!',
    ],
    followUps: ['Follow-up text template', 'Contract Copy Sheet tip'],
  },
  {
    id: 'script-sms',
    category: 'Scripts & Closing',
    title: 'Follow-Up Text Message Templates',
    keywords: ['follow up text', 'sms template', 'text script', 'no answer text', 'missed call'],
    answer:
      'Short, friendly, human texts get far higher replies than long sales paragraphs:',
    script:
      "Hi [Name], it's [Agent]—just tried giving you a quick ring about the coverage quote we put together. No rush! Would 2:00 PM or 4:30 PM work better for a 5-min call?",
    bullets: [
      '**Post-Application Welcome**: *"Congrats [Name]! Your [Carrier] application is submitted. I’ll keep an eye on approval and check in once the policy is issued. Save my number—I’m your agent for life!"*',
    ],
    followUps: ['Handling I need to think about it', 'Draft a text for a client'],
  },

  // === COMPLIANCE & BASICS ===
  {
    id: 'comp-replacement',
    category: 'Compliance & Basics',
    title: 'Replacement Rules & 1035 Exchanges',
    keywords: ['replacement', '1035', '1035 exchange', 'switch policy', 'cancel old policy', 'twist'],
    answer:
      '**Rule #1: Never tell a client to cancel an existing policy until the new one is officially approved, issued, and delivered in force.**',
    bullets: [
      'Complete required state **Replacement Notices** honestly whenever replacing an existing policy.',
      '**Twisting / Churning** (replacing solely for new commissions without clear client benefit) is illegal and loses licenses.',
      'A **1035 Exchange** lets permanent life/annuity cash value transfer tax-free to a new policy under IRS rules (consult carrier suitability desk).',
    ],
    followUps: ['E&O insurance', 'HIPAA / privacy'],
  },
  {
    id: 'comp-eo-hipaa',
    category: 'Compliance & Basics',
    title: 'E&O Insurance, Privacy & TCPA / DNC Basics',
    keywords: ['e&o', 'errors and omissions', 'hipaa', 'tcpa', 'dnc', 'do not call', 'compliance', 'ssn', 'pii'],
    answer:
      'Protect your license and your clients from day one:',
    bullets: [
      '**E&O (Errors & Omissions)**: Mandatory malpractice-style liability coverage for licensed agents before submitting apps.',
      '**PII / Data Security**: Never store full SSNs, full bank account numbers, or raw medical PDFs inside browser storage or unsecured notes—keep those strictly inside the carrier’s encrypted e-app.',
      '**TCPA & DNC**: Respect Do-Not-Call registries, express written consent for automated calls/texts, and standard permissible calling hours (8 AM–9 PM local client time).',
    ],
    followUps: ['Replacement rules / 1035', 'Licensing & appointments'],
  },
  {
    id: 'comp-licensing',
    category: 'Compliance & Basics',
    title: 'State Licensing & Carrier Appointments',
    keywords: ['license', 'non-resident', 'appointment', 'appointed', 'npn', 'contracting', 'state license'],
    answer:
      'You must hold an active **life insurance license** in the client’s resident state (plus the state where the app is signed) **and** be **appointed/contracted** with the carrier before taking an application.',
    bullets: [
      'Your **NPN (National Producer Number)** uniquely identifies you across all state NIPR records and carrier portals.',
      'Adding **non-resident licenses** lets you write phone/Zoom business across multiple states.',
    ],
    followUps: ['What is AP?', 'E&O insurance'],
  },
];

export const ASSISTANT_QUICK_PROMPTS: Array<{
  group: string;
  prompts: string[];
}> = [
  {
    group: 'My Business & Clients',
    prompts: [
      'Summarize my business & AP',
      'Who is pending underwriting?',
      'What are my overdue tasks?',
      'Who is my top producer?',
    ],
  },
  {
    group: 'Underwriting & Rx',
    prompts: [
      'Client has CHF & A-fib',
      'What if a client takes Eliquis?',
      'Explain the Pivot Ladder',
      'GI-everywhere triggers',
    ],
  },
  {
    group: 'Scripts & Objections',
    prompts: [
      'Client says I need to think about it',
      'Too expensive objection',
      'Follow-up text template',
      'Explain chargebacks',
    ],
  },
];
