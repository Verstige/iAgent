export type PresetCategory =
  | 'sms'
  | 'email'
  | 'call'
  | 'voicemail'
  | 'wait'
  | 'condition'
  | 'task'
  | 'tag'
  | 'appointment';

export type DelayUnit = 'minutes' | 'hours' | 'days';
export type PresetScope = 'builtin' | 'personal' | 'agency';
export type EdgeKind = 'default' | 'yes' | 'no' | 'fallback';

export interface PresetCategoryMeta {
  id: PresetCategory;
  label: string;
  shortLabel: string;
  description: string;
  /** Quiet Apple-standard semantic tone for light mode icons & animated arrows */
  accentLight: string;
  /** Quiet semantic tone for dark mode icons & animated arrows */
  accentDark: string;
  /** Soft translucent fill behind icon badges */
  tintLight: string;
  tintDark: string;
  defaultDelayValue: number;
  defaultDelayUnit: DelayUnit;
}

export interface CampaignPreset {
  id: string;
  name: string;
  description: string;
  category: PresetCategory;
  channel: PresetCategory;
  subject?: string;
  copy: string;
  timingLabel: string;
  delayValue: number;
  delayUnit: DelayUnit;
  scope: PresetScope;
  tags: string[];
  ownerId?: string;
  ownerName?: string;
  agencyName?: string;
  canEdit?: boolean;
  favorite?: boolean;
  useCount?: number;
  config?: {
    conditionField?: string;
    conditionLabel?: string;
    tagAction?: 'add' | 'remove';
    tagName?: string;
    taskPriority?: 'low' | 'normal' | 'high';
    appointmentDurationMin?: number;
    quietHoursSafe?: boolean;
    [key: string]: unknown;
  };
}

export interface BuilderNode {
  id: string;
  presetId?: string;
  category: PresetCategory;
  channel: PresetCategory;
  title: string;
  copy: string;
  subject?: string;
  delayValue: number;
  delayUnit: DelayUnit;
  timingLabel: string;
  x: number;
  y: number;
  config?: CampaignPreset['config'];
}

export interface BuilderEdge {
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
  label?: string;
}

export interface BuilderGraph {
  id?: string;
  campaignName: string;
  triggerStage: string;
  active: boolean;
  nodes: BuilderNode[];
  edges: BuilderEdge[];
  updatedAt: string;
}

export interface WorkflowTemplate {
  id: string;
  name: string;
  description: string;
  triggerStage: string;
  categorySummary: PresetCategory[];
  nodes: BuilderNode[];
  edges: BuilderEdge[];
}

export interface SampleCustomer {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  product: string;
  stageLabel: string;
  carrierName: string;
  quotedAmount: string;
  agentName: string;
  agencyName: string;
  bookingLink: string;
  callbackNumber: string;
}

export const MERGE_TOKENS = [
  '{{first_name}}',
  '{{last_name}}',
  '{{agent_name}}',
  '{{agency_name}}',
  '{{booking_link}}',
  '{{callback_number}}',
  '{{carrier_name}}',
  '{{quoted_amount}}',
] as const;

export const TRIGGER_STAGE_OPTIONS = [
  { value: 'new_lead', label: 'New Lead' },
  { value: 'ai_call_center', label: 'AI Call Center' },
  { value: 'quoted', label: 'Quoted' },
  { value: 'app_submitted', label: 'Application Submitted' },
  { value: 'pending_uw', label: 'Pending Underwriting' },
  { value: 'issued', label: 'Policy Issued' },
  { value: 'follow_up', label: 'Follow-Up' },
] as const;

export const SAMPLE_CUSTOMERS: SampleCustomer[] = [
  {
    id: 'cust_elena',
    firstName: 'Elena',
    lastName: 'Martinez',
    email: 'elena.martinez@example.com',
    phone: '(555) 234-8910',
    product: 'Final Expense',
    stageLabel: 'New Lead',
    carrierName: 'Mutual of Omaha',
    quotedAmount: '$64/mo',
    agentName: 'Jordan Lee',
    agencyName: 'Vithena Financial',
    bookingLink: 'https://iagent.app/book/jordan',
    callbackNumber: '(555) 890-4412',
  },
  {
    id: 'cust_marcus',
    firstName: 'Marcus',
    lastName: 'Reid',
    email: 'marcus.reid@example.com',
    phone: '(555) 481-0239',
    product: 'Mortgage Protection',
    stageLabel: 'AI Call Center',
    carrierName: 'Americo',
    quotedAmount: '$118/mo',
    agentName: 'Jordan Lee',
    agencyName: 'Vithena Financial',
    bookingLink: 'https://iagent.app/book/jordan',
    callbackNumber: '(555) 890-4412',
  },
  {
    id: 'cust_dorothy',
    firstName: 'Dorothy',
    lastName: 'Chen',
    email: 'dorothy.chen@example.com',
    phone: '(555) 602-7745',
    product: 'Level Term Life',
    stageLabel: 'Quoted',
    carrierName: 'Corebridge',
    quotedAmount: '$49/mo',
    agentName: 'Jordan Lee',
    agencyName: 'Vithena Financial',
    bookingLink: 'https://iagent.app/book/jordan',
    callbackNumber: '(555) 890-4412',
  },
];

export const PRESET_CATEGORIES: PresetCategoryMeta[] = [
  {
    id: 'sms',
    label: 'SMS / Texting',
    shortLabel: 'SMS',
    description: 'High-reply consumer text messages, reminders, and nudges.',
    accentLight: '#1f6f54',
    accentDark: '#69c9a2',
    tintLight: 'rgba(31, 111, 84, 0.11)',
    tintDark: 'rgba(105, 201, 162, 0.16)',
    defaultDelayValue: 0,
    defaultDelayUnit: 'minutes',
  },
  {
    id: 'email',
    label: 'Email',
    shortLabel: 'Email',
    description: 'Long-form welcome packets, quote summaries, and stories.',
    accentLight: '#2c5b85',
    accentDark: '#8ab4d8',
    tintLight: 'rgba(44, 91, 133, 0.11)',
    tintDark: 'rgba(138, 180, 216, 0.16)',
    defaultDelayValue: 1,
    defaultDelayUnit: 'days',
  },
  {
    id: 'call',
    label: 'Phone Call',
    shortLabel: 'Call',
    description: 'AI outbound calls, warm transfers, and advisor discovery calls.',
    accentLight: '#356352',
    accentDark: '#89c4a8',
    tintLight: 'rgba(53, 99, 82, 0.11)',
    tintDark: 'rgba(137, 196, 168, 0.16)',
    defaultDelayValue: 5,
    defaultDelayUnit: 'minutes',
  },
  {
    id: 'voicemail',
    label: 'Voicemail',
    shortLabel: 'Voicemail',
    description: 'Ringless voicemail drops that sound personal and calm.',
    accentLight: '#6b4968',
    accentDark: '#c49dc0',
    tintLight: 'rgba(107, 73, 104, 0.11)',
    tintDark: 'rgba(196, 157, 192, 0.16)',
    defaultDelayValue: 2,
    defaultDelayUnit: 'hours',
  },
  {
    id: 'wait',
    label: 'Wait / Delay',
    shortLabel: 'Wait',
    description: 'Time buffers and quiet-hours-safe pacing between touches.',
    accentLight: '#6e6e73',
    accentDark: '#aeaeb2',
    tintLight: 'rgba(110, 110, 115, 0.12)',
    tintDark: 'rgba(174, 174, 178, 0.16)',
    defaultDelayValue: 1,
    defaultDelayUnit: 'days',
  },
  {
    id: 'condition',
    label: 'Condition',
    shortLabel: 'Condition',
    description: 'Branch customers based on replies, answers, bookings, or tags.',
    accentLight: '#9a5b13',
    accentDark: '#e5b265',
    tintLight: 'rgba(154, 91, 19, 0.11)',
    tintDark: 'rgba(229, 178, 101, 0.16)',
    defaultDelayValue: 0,
    defaultDelayUnit: 'minutes',
  },
  {
    id: 'task',
    label: 'Task',
    shortLabel: 'Task',
    description: 'Internal advisor to-dos, illustration prep, and UW checks.',
    accentLight: '#484f78',
    accentDark: '#9fa6d4',
    tintLight: 'rgba(72, 79, 120, 0.11)',
    tintDark: 'rgba(159, 166, 212, 0.16)',
    defaultDelayValue: 0,
    defaultDelayUnit: 'minutes',
  },
  {
    id: 'tag',
    label: 'Tag',
    shortLabel: 'Tag',
    description: 'Segment leads by adding or removing pipeline tags.',
    accentLight: '#2a626b',
    accentDark: '#80b6bf',
    tintLight: 'rgba(42, 98, 107, 0.11)',
    tintDark: 'rgba(128, 182, 191, 0.16)',
    defaultDelayValue: 0,
    defaultDelayUnit: 'minutes',
  },
  {
    id: 'appointment',
    label: 'Appointment',
    shortLabel: 'Calendar',
    description: 'Booking links, confirmations, reminders, and reschedules.',
    accentLight: '#854d3b',
    accentDark: '#d49a87',
    tintLight: 'rgba(133, 77, 59, 0.11)',
    tintDark: 'rgba(212, 154, 135, 0.16)',
    defaultDelayValue: 0,
    defaultDelayUnit: 'minutes',
  },
];

export const CATEGORY_MAP: Record<PresetCategory, PresetCategoryMeta> = PRESET_CATEGORIES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<PresetCategory, PresetCategoryMeta>
);

export function formatTiming(delayValue: number, delayUnit: DelayUnit): string {
  const v = Math.max(0, Math.round(delayValue || 0));
  if (v === 0) return 'Immediate';
  const unitLabel = v === 1 ? delayUnit.slice(0, -1) : delayUnit;
  return `Wait ${v} ${unitLabel}`;
}

export function renderCopyWithCustomer(template: string, customer: SampleCustomer): string {
  return String(template || '')
    .replaceAll('{{first_name}}', customer.firstName)
    .replaceAll('{{last_name}}', customer.lastName)
    .replaceAll('{{agent_name}}', customer.agentName)
    .replaceAll('{{agency_name}}', customer.agencyName)
    .replaceAll('{{booking_link}}', customer.bookingLink)
    .replaceAll('{{callback_number}}', customer.callbackNumber)
    .replaceAll('{{carrier_name}}', customer.carrierName)
    .replaceAll('{{quoted_amount}}', customer.quotedAmount);
}

export const BUILTIN_CAMPAIGN_PRESETS: CampaignPreset[] = [
  // SMS / Texting (6)
  {
    id: 'builtin_sms_speed',
    name: 'Speed-to-Lead Intro SMS',
    description: 'Friendly first text sent seconds after a new inquiry arrives.',
    category: 'sms',
    channel: 'sms',
    copy: 'Hi {{first_name}}, this is {{agent_name}} with {{agency_name}}. I just saw your coverage request and have a quick 2-minute option summary ready. Is now a good time to text?',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['speed-to-lead', 'intro'],
    config: { quietHoursSafe: true },
  },
  {
    id: 'builtin_sms_missed_call',
    name: 'Missed-Call Text-Back',
    description: 'Recovers unanswered outbound or inbound calls automatically.',
    category: 'sms',
    channel: 'sms',
    copy: 'Hey {{first_name}}, just tried giving you a quick ring from {{callback_number}} regarding your request. Reply here if texting is easier, or grab a time: {{booking_link}}',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['recovery', 'missed-call'],
    config: { quietHoursSafe: true },
  },
  {
    id: 'builtin_sms_reply_nudge',
    name: 'Two-Way Reply Nudge',
    description: 'Short low-friction question designed to spark a reply.',
    category: 'sms',
    channel: 'sms',
    copy: '{{first_name}}, quick question so I send the right numbers — are you mainly looking to cover final expenses or lock in income protection for family?',
    timingLabel: 'Wait 1 day',
    delayValue: 1,
    delayUnit: 'days',
    scope: 'builtin',
    tags: ['nurture', 'qualification'],
  },
  {
    id: 'builtin_sms_quote_checkin',
    name: 'Post-Quote Check-In',
    description: 'Follows up gently after sharing estimated monthly rates.',
    category: 'sms',
    channel: 'sms',
    copy: 'Hi {{first_name}}, wanted to check if you had a chance to look over the {{carrier_name}} option around {{quoted_amount}}. Happy to adjust coverage up or down anytime.',
    timingLabel: 'Wait 2 days',
    delayValue: 2,
    delayUnit: 'days',
    scope: 'builtin',
    tags: ['quote', 'follow-up'],
  },
  {
    id: 'builtin_sms_appt_reminder',
    name: 'Appointment Reminder SMS',
    description: 'Reduces no-shows with a calm same-day confirmation text.',
    category: 'sms',
    channel: 'sms',
    copy: 'Reminder for {{first_name}}: we are set for your coverage review with {{agent_name}}. Reply YES to confirm or use {{booking_link}} if you need to shift times.',
    timingLabel: 'Wait 1 hour',
    delayValue: 1,
    delayUnit: 'hours',
    scope: 'builtin',
    tags: ['reminder', 'appointment'],
  },
  {
    id: 'builtin_sms_breakup',
    name: 'Friendly Breakup Text',
    description: 'Respectful closing text that often pulls back silent prospects.',
    category: 'sms',
    channel: 'sms',
    copy: 'Hi {{first_name}}, I do not want to crowd your phone. Should I keep your {{agency_name}} quote file open for later, or close it out for now?',
    timingLabel: 'Wait 5 days',
    delayValue: 5,
    delayUnit: 'days',
    scope: 'builtin',
    tags: ['breakup', 're-engage'],
  },

  // Email (5)
  {
    id: 'builtin_email_welcome',
    name: 'Welcome & Coverage Guide',
    description: 'Sets expectations and builds credibility immediately.',
    category: 'email',
    channel: 'email',
    subject: 'Your personalized options from {{agency_name}}',
    copy: 'Hi {{first_name}},\n\nThanks for reaching out. My goal is to keep this simple: compare top-rated carriers side by side with no pressure and zero medical guesswork.\n\nYou can pick a quick 10-minute slot here: {{booking_link}}\n\nBest,\n{{agent_name}} · {{agency_name}}',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['welcome', 'trust'],
  },
  {
    id: 'builtin_email_quote',
    name: 'Personalized Quote Summary',
    description: 'Clean recap of monthly premium, carrier, and next steps.',
    category: 'email',
    channel: 'email',
    subject: 'Quick recap: {{carrier_name}} option at {{quoted_amount}}',
    copy: 'Hi {{first_name}},\n\nHere is the snapshot we discussed:\n• Carrier: {{carrier_name}}\n• Estimated monthly rate: {{quoted_amount}}\n• Next step: quick 5-minute eligibility confirmation\n\nReply directly to this email or call {{callback_number}} whenever you are ready.',
    timingLabel: 'Wait 1 day',
    delayValue: 1,
    delayUnit: 'days',
    scope: 'builtin',
    tags: ['quote', 'summary'],
  },
  {
    id: 'builtin_email_story',
    name: 'Family Protection Story',
    description: 'Warm social-proof email highlighting fast claim peace of mind.',
    category: 'email',
    channel: 'email',
    subject: 'Why families lock this in early',
    copy: 'Hi {{first_name}},\n\nMost families we help say the hardest part was just starting a 10-minute conversation. Once a plan is in place, rates stay locked and beneficiaries are protected from day one.\n\nWhenever you want a clear comparison, reply here or book: {{booking_link}}.',
    timingLabel: 'Wait 3 days',
    delayValue: 3,
    delayUnit: 'days',
    scope: 'builtin',
    tags: ['story', 'nurture'],
  },
  {
    id: 'builtin_email_reengage',
    name: 'Re-Engagement Value Check',
    description: 'Brings quiet prospects back without sounding pushy.',
    category: 'email',
    channel: 'email',
    subject: 'Still exploring coverage, {{first_name}}?',
    copy: 'Hi {{first_name}},\n\nCarriers updated several simplified-issue programs this quarter, which can sometimes lower monthly pricing depending on age and goals.\n\nWant me to run an updated quote? Just reply "UPDATE" and I will send it over.',
    timingLabel: 'Wait 7 days',
    delayValue: 7,
    delayUnit: 'days',
    scope: 'builtin',
    tags: ['re-engage', 'value'],
  },
  {
    id: 'builtin_email_policy_welcome',
    name: 'Policy Issued Welcome Packet',
    description: 'Celebratory post-issue email with support contact info.',
    category: 'email',
    channel: 'email',
    subject: 'Welcome aboard — your {{carrier_name}} policy is active',
    copy: 'Congratulations {{first_name}}!\n\nYour coverage with {{carrier_name}} is officially issued. Save my direct line ({{callback_number}}) for beneficiary updates, annual reviews, or any family questions.\n\nWarmly,\n{{agent_name}}',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['retention', 'onboarding'],
  },

  // Phone Call (4)
  {
    id: 'builtin_call_ai_speed',
    name: 'AI Speed-to-Lead Call',
    description: 'Automated warm intro call to confirm interest and book a slot.',
    category: 'call',
    channel: 'call',
    copy: 'AI outbound call introducing {{agent_name}} at {{agency_name}}, verifying state and coverage goal, and offering to book a live review slot.',
    timingLabel: 'Wait 5 minutes',
    delayValue: 5,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['ai-voice', 'speed-to-lead'],
  },
  {
    id: 'builtin_call_live_transfer',
    name: 'Live Advisor Transfer',
    description: 'Bridges an interested prospect directly to a licensed agent.',
    category: 'call',
    channel: 'call',
    copy: 'Attempt warm live transfer to {{agent_name}} when customer asks for pricing or eligibility right away.',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['transfer', 'high-intent'],
  },
  {
    id: 'builtin_call_followup',
    name: 'Discovery Follow-Up Call',
    description: 'Second polite dial focusing on unanswered questions.',
    category: 'call',
    channel: 'call',
    copy: 'Follow-up call to walk through {{carrier_name}} vs. alternative options and answer health underwriting questions.',
    timingLabel: 'Wait 2 days',
    delayValue: 2,
    delayUnit: 'days',
    scope: 'builtin',
    tags: ['follow-up', 'discovery'],
  },
  {
    id: 'builtin_call_annual',
    name: 'Annual Policy Review Call',
    description: 'Retention touchpoint to verify beneficiaries and spot gaps.',
    category: 'call',
    channel: 'call',
    copy: 'Friendly check-in call with {{first_name}} to confirm beneficiary details, banking info, and any new family milestones.',
    timingLabel: 'Wait 30 days',
    delayValue: 30,
    delayUnit: 'days',
    scope: 'builtin',
    tags: ['retention', 'review'],
  },

  // Voicemail (3)
  {
    id: 'builtin_vm_intro',
    name: 'Warm Intro Voicemail',
    description: 'Concise 20-second ringless drop with zero sales pressure.',
    category: 'voicemail',
    channel: 'voicemail',
    copy: 'Hi {{first_name}}, this is {{agent_name}} with {{agency_name}}. I saw your coverage inquiry and put together a couple of simple options. Call or text me back at {{callback_number}} when it is convenient.',
    timingLabel: 'Wait 2 hours',
    delayValue: 2,
    delayUnit: 'hours',
    scope: 'builtin',
    tags: ['intro', 'voicemail'],
  },
  {
    id: 'builtin_vm_quote',
    name: 'Quote Ready Voicemail',
    description: 'Highlights estimated savings and invites a quick callback.',
    category: 'voicemail',
    channel: 'voicemail',
    copy: 'Hey {{first_name}}, quick update — your {{carrier_name}} quote came back right around {{quoted_amount}}. Reach me at {{callback_number}} and I can walk you through it in two minutes.',
    timingLabel: 'Wait 1 day',
    delayValue: 1,
    delayUnit: 'days',
    scope: 'builtin',
    tags: ['quote', 'voicemail'],
  },
  {
    id: 'builtin_vm_missed_appt',
    name: 'Missed Appointment VM',
    description: 'Empathetic reschedule voicemail after a no-show.',
    category: 'voicemail',
    channel: 'voicemail',
    copy: 'Hi {{first_name}}, no worries that we missed each other today — schedules get hectic! I texted my booking link so you can grab another time whenever works best.',
    timingLabel: 'Wait 15 minutes',
    delayValue: 15,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['no-show', 'reschedule'],
  },

  // Wait / Delay (4)
  {
    id: 'builtin_wait_5m',
    name: 'Wait 5 Minutes',
    description: 'Natural breathing room after lead capture before calling.',
    category: 'wait',
    channel: 'wait',
    copy: 'Pause 5 minutes so the initial SMS feels conversational before placing an outbound call.',
    timingLabel: 'Wait 5 minutes',
    delayValue: 5,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['timing', 'short'],
  },
  {
    id: 'builtin_wait_2h',
    name: 'Wait 2 Hours',
    description: 'Same-day follow-up buffer between channels.',
    category: 'wait',
    channel: 'wait',
    copy: 'Wait 2 hours inside local calling window before attempting the next touchpoint.',
    timingLabel: 'Wait 2 hours',
    delayValue: 2,
    delayUnit: 'hours',
    scope: 'builtin',
    tags: ['timing', 'same-day'],
    config: { quietHoursSafe: true },
  },
  {
    id: 'builtin_wait_1d',
    name: 'Wait 1 Business Day',
    description: 'Respectful next-day gap between outreach touches.',
    category: 'wait',
    channel: 'wait',
    copy: 'Pause 1 day and resume at the next permitted local contact window.',
    timingLabel: 'Wait 1 day',
    delayValue: 1,
    delayUnit: 'days',
    scope: 'builtin',
    tags: ['timing', 'daily'],
    config: { quietHoursSafe: true },
  },
  {
    id: 'builtin_wait_3d',
    name: 'Wait 3 Days (Quiet Safe)',
    description: 'Extended nurture pause to prevent message fatigue.',
    category: 'wait',
    channel: 'wait',
    copy: 'Wait 3 days during quiet-hours-safe daytime windows before re-engaging.',
    timingLabel: 'Wait 3 days',
    delayValue: 3,
    delayUnit: 'days',
    scope: 'builtin',
    tags: ['timing', 'nurture'],
    config: { quietHoursSafe: true },
  },

  // Condition (4)
  {
    id: 'builtin_cond_replied',
    name: 'Customer Replied SMS?',
    description: 'Splits engaged texters into a fast advisor follow-up path.',
    category: 'condition',
    channel: 'condition',
    copy: 'Check whether {{first_name}} replied to any SMS message in the current workflow.',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['branch', 'sms'],
    config: { conditionField: 'sms_replied', conditionLabel: 'SMS replied' },
  },
  {
    id: 'builtin_cond_answered',
    name: 'Call Answered?',
    description: 'Routes live pickups to booking and misses to voicemail/text.',
    category: 'condition',
    channel: 'condition',
    copy: 'Evaluate whether the outbound call connected with a live conversation (>20s).',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['branch', 'call'],
    config: { conditionField: 'call_answered', conditionLabel: 'Call answered' },
  },
  {
    id: 'builtin_cond_booked',
    name: 'Appointment Booked?',
    description: 'Exits chase sequence once a calendar slot is confirmed.',
    category: 'condition',
    channel: 'condition',
    copy: 'Check if {{first_name}} has an upcoming confirmed booking on the calendar.',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['branch', 'calendar'],
    config: { conditionField: 'appointment_booked', conditionLabel: 'Booking confirmed' },
  },
  {
    id: 'builtin_cond_tag',
    name: 'Has VIP / Warm Tag?',
    description: 'Routes tagged prospects onto a priority advisor sequence.',
    category: 'condition',
    channel: 'condition',
    copy: 'Verify whether contact carries tag "warm-lead" or "quote-requested".',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['branch', 'segment'],
    config: { conditionField: 'has_tag', conditionLabel: 'Tag matches' },
  },

  // Task (4)
  {
    id: 'builtin_task_callback',
    name: 'Advisor Callback Task',
    description: 'Adds a high-priority call reminder to the agent task queue.',
    category: 'task',
    channel: 'task',
    copy: 'Call {{first_name}} personally to answer questions and finalize preferred carrier.',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['internal', 'callback'],
    config: { taskPriority: 'high' },
  },
  {
    id: 'builtin_task_illustration',
    name: 'Prep Carrier Illustrations',
    description: 'Compare 2–3 carrier options before the scheduled review.',
    category: 'task',
    channel: 'task',
    copy: 'Run side-by-side quote sheet for {{first_name}} featuring {{carrier_name}} plus one backup option.',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['internal', 'quote'],
    config: { taskPriority: 'normal' },
  },
  {
    id: 'builtin_task_uw',
    name: 'Underwriting Pre-Screen',
    description: 'Double-check medications and eligibility rules ahead of e-app.',
    category: 'task',
    channel: 'task',
    copy: 'Review health profile and medication notes in CRM before submitting application.',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['internal', 'underwriting'],
    config: { taskPriority: 'high' },
  },
  {
    id: 'builtin_task_paperwork',
    name: 'Follow Up on Paperwork',
    description: 'Ensure e-sign link or banking verification is completed.',
    category: 'task',
    channel: 'task',
    copy: 'Confirm {{first_name}} received and signed all carrier delivery documents.',
    timingLabel: 'Wait 2 days',
    delayValue: 2,
    delayUnit: 'days',
    scope: 'builtin',
    tags: ['internal', 'pending'],
    config: { taskPriority: 'normal' },
  },

  // Tag (4)
  {
    id: 'builtin_tag_engaged',
    name: 'Add Tag: Engaged Lead',
    description: 'Marks prospects who answered or texted back.',
    category: 'tag',
    channel: 'tag',
    copy: 'Add tag "engaged-lead" for priority reporting and audience filtering.',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['segment', 'add'],
    config: { tagAction: 'add', tagName: 'engaged-lead' },
  },
  {
    id: 'builtin_tag_quote_sent',
    name: 'Add Tag: Quote Sent',
    description: 'Tracks everyone who has received monthly rate numbers.',
    category: 'tag',
    channel: 'tag',
    copy: 'Add tag "quote-sent" so follow-up campaigns skip duplicate intros.',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['segment', 'quote'],
    config: { tagAction: 'add', tagName: 'quote-sent' },
  },
  {
    id: 'builtin_tag_warm',
    name: 'Add Tag: Warm Nurture',
    description: 'Moves long-horizon shoppers into seasonal education drips.',
    category: 'tag',
    channel: 'tag',
    copy: 'Add tag "warm-nurture" for low-frequency monthly value emails.',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['segment', 'nurture'],
    config: { tagAction: 'add', tagName: 'warm-nurture' },
  },
  {
    id: 'builtin_tag_remove_needs',
    name: 'Remove Tag: Needs Contact',
    description: 'Clears initial intake tag once a conversation starts.',
    category: 'tag',
    channel: 'tag',
    copy: 'Remove tag "needs-contact" after live pickup, SMS reply, or booking.',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['segment', 'remove'],
    config: { tagAction: 'remove', tagName: 'needs-contact' },
  },

  // Appointment (4)
  {
    id: 'builtin_appt_invite',
    name: 'Send Booking Link Invite',
    description: 'Shares self-serve calendar link for effortless scheduling.',
    category: 'appointment',
    channel: 'appointment',
    copy: 'Share {{booking_link}} so {{first_name}} can choose a 10-minute review slot with {{agent_name}}.',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['calendar', 'invite'],
    config: { appointmentDurationMin: 15 },
  },
  {
    id: 'builtin_appt_confirm',
    name: 'Confirm Calendar Slot',
    description: 'Locks in date, time, and phone number right after booking.',
    category: 'appointment',
    channel: 'appointment',
    copy: 'Confirmed! We will call {{first_name}} from {{callback_number}} at your selected time.',
    timingLabel: 'Immediate',
    delayValue: 0,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['calendar', 'confirm'],
    config: { appointmentDurationMin: 20 },
  },
  {
    id: 'builtin_appt_reminder',
    name: '1-Hour Before Reminder',
    description: 'Final nudge keeping show rates high and respectful.',
    category: 'appointment',
    channel: 'appointment',
    copy: 'Quick heads-up — your coverage chat starts in about an hour. Reschedule anytime: {{booking_link}}',
    timingLabel: 'Wait 1 hour',
    delayValue: 1,
    delayUnit: 'hours',
    scope: 'builtin',
    tags: ['calendar', 'reminder'],
    config: { appointmentDurationMin: 15 },
  },
  {
    id: 'builtin_appt_reschedule',
    name: 'No-Show Reschedule Offer',
    description: 'Opens an easy one-tap window to rebook missed calls.',
    category: 'appointment',
    channel: 'appointment',
    copy: 'Sorry we missed connecting! Pick a fresh time that fits your week here: {{booking_link}}',
    timingLabel: 'Wait 30 minutes',
    delayValue: 30,
    delayUnit: 'minutes',
    scope: 'builtin',
    tags: ['calendar', 'recovery'],
    config: { appointmentDurationMin: 15 },
  },
];

export const PRESET_WORKFLOW_TEMPLATES: WorkflowTemplate[] = [
  {
    id: 'wf_speed_to_lead',
    name: 'Speed-to-Lead (Branching)',
    description: 'SMS + AI Call + live branching to Booking or Voicemail + Email recovery.',
    triggerStage: 'new_lead',
    categorySummary: ['sms', 'wait', 'call', 'condition', 'appointment', 'voicemail', 'email'],
    nodes: [
      {
        id: 'n_sms_1',
        presetId: 'builtin_sms_speed',
        category: 'sms',
        channel: 'sms',
        title: 'Speed-to-Lead Intro SMS',
        copy: 'Hi {{first_name}}, this is {{agent_name}} with {{agency_name}}. I saw your coverage request and have a quick summary ready. Is texting easiest?',
        delayValue: 0,
        delayUnit: 'minutes',
        timingLabel: 'Immediate',
        x: 60,
        y: 170,
      },
      {
        id: 'n_wait_1',
        presetId: 'builtin_wait_5m',
        category: 'wait',
        channel: 'wait',
        title: 'Wait 5 Minutes',
        copy: 'Give {{first_name}} a natural 5-minute window before dialing.',
        delayValue: 5,
        delayUnit: 'minutes',
        timingLabel: 'Wait 5 minutes',
        x: 340,
        y: 170,
      },
      {
        id: 'n_call_1',
        presetId: 'builtin_call_ai_speed',
        category: 'call',
        channel: 'call',
        title: 'AI Speed-to-Lead Call',
        copy: 'Automated friendly call introducing {{agent_name}} and offering a 10-minute quote comparison.',
        delayValue: 0,
        delayUnit: 'minutes',
        timingLabel: 'Immediate',
        x: 620,
        y: 170,
      },
      {
        id: 'n_cond_1',
        presetId: 'builtin_cond_answered',
        category: 'condition',
        channel: 'condition',
        title: 'Call Answered?',
        copy: 'Route connected calls to booking and unanswered calls to voicemail + email recovery.',
        delayValue: 0,
        delayUnit: 'minutes',
        timingLabel: 'Immediate',
        x: 900,
        y: 170,
        config: { conditionField: 'call_answered', conditionLabel: 'Call answered' },
      },
      {
        id: 'n_appt_1',
        presetId: 'builtin_appt_invite',
        category: 'appointment',
        channel: 'appointment',
        title: 'Send Booking Link Invite',
        copy: 'Great chatting {{first_name}}! Grab your review slot here: {{booking_link}}',
        delayValue: 0,
        delayUnit: 'minutes',
        timingLabel: 'Immediate',
        x: 1180,
        y: 60,
      },
      {
        id: 'n_tag_1',
        presetId: 'builtin_tag_engaged',
        category: 'tag',
        channel: 'tag',
        title: 'Add Tag: Engaged Lead',
        copy: 'Add tag "engaged-lead" for priority advisor follow-up.',
        delayValue: 0,
        delayUnit: 'minutes',
        timingLabel: 'Immediate',
        x: 1460,
        y: 60,
        config: { tagAction: 'add', tagName: 'engaged-lead' },
      },
      {
        id: 'n_vm_1',
        presetId: 'builtin_vm_intro',
        category: 'voicemail',
        channel: 'voicemail',
        title: 'Warm Intro Voicemail',
        copy: 'Hi {{first_name}}, this is {{agent_name}} with {{agency_name}}. Call or text {{callback_number}} whenever it is convenient.',
        delayValue: 15,
        delayUnit: 'minutes',
        timingLabel: 'Wait 15 minutes',
        x: 1180,
        y: 280,
      },
      {
        id: 'n_email_1',
        presetId: 'builtin_email_welcome',
        category: 'email',
        channel: 'email',
        title: 'Welcome & Coverage Guide',
        subject: 'Your personalized options from {{agency_name}}',
        copy: 'Hi {{first_name}}, I put together a clean carrier comparison with zero pressure. Book anytime: {{booking_link}}',
        delayValue: 1,
        delayUnit: 'days',
        timingLabel: 'Wait 1 day',
        x: 1460,
        y: 280,
      },
    ],
    edges: [
      { id: 'e_1', from: 'n_sms_1', to: 'n_wait_1', kind: 'default' },
      { id: 'e_2', from: 'n_wait_1', to: 'n_call_1', kind: 'default' },
      { id: 'e_3', from: 'n_call_1', to: 'n_cond_1', kind: 'default' },
      { id: 'e_4', from: 'n_cond_1', to: 'n_appt_1', kind: 'yes', label: 'Yes' },
      { id: 'e_5', from: 'n_appt_1', to: 'n_tag_1', kind: 'default' },
      { id: 'e_6', from: 'n_cond_1', to: 'n_vm_1', kind: 'no', label: 'No' },
      { id: 'e_7', from: 'n_vm_1', to: 'n_email_1', kind: 'default' },
    ],
  },
  {
    id: 'wf_missed_call',
    name: 'Missed-Call Recovery',
    description: 'Immediate text-back, ringless voicemail, and smart reply branching.',
    triggerStage: 'ai_call_center',
    categorySummary: ['sms', 'wait', 'voicemail', 'condition', 'task', 'email'],
    nodes: [
      {
        id: 'm_sms',
        presetId: 'builtin_sms_missed_call',
        category: 'sms',
        channel: 'sms',
        title: 'Missed-Call Text-Back',
        copy: 'Hey {{first_name}}, just tried calling from {{callback_number}}. Text me back here or book: {{booking_link}}',
        delayValue: 0,
        delayUnit: 'minutes',
        timingLabel: 'Immediate',
        x: 60,
        y: 170,
      },
      {
        id: 'm_wait',
        presetId: 'builtin_wait_2h',
        category: 'wait',
        channel: 'wait',
        title: 'Wait 2 Hours',
        copy: 'Wait 2 hours inside daytime quiet-hours window.',
        delayValue: 2,
        delayUnit: 'hours',
        timingLabel: 'Wait 2 hours',
        x: 340,
        y: 170,
      },
      {
        id: 'm_vm',
        presetId: 'builtin_vm_intro',
        category: 'voicemail',
        channel: 'voicemail',
        title: 'Warm Intro Voicemail',
        copy: 'Leaving a quick note for {{first_name}} from {{agency_name}} — reach out at {{callback_number}} anytime.',
        delayValue: 0,
        delayUnit: 'minutes',
        timingLabel: 'Immediate',
        x: 620,
        y: 170,
      },
      {
        id: 'm_cond',
        presetId: 'builtin_cond_replied',
        category: 'condition',
        channel: 'condition',
        title: 'Customer Replied SMS?',
        copy: 'Check whether {{first_name}} replied to the missed-call text.',
        delayValue: 0,
        delayUnit: 'minutes',
        timingLabel: 'Immediate',
        x: 900,
        y: 170,
      },
      {
        id: 'm_task',
        presetId: 'builtin_task_callback',
        category: 'task',
        channel: 'task',
        title: 'Advisor Callback Task',
        copy: 'Follow up live with {{first_name}} while the reply is fresh.',
        delayValue: 0,
        delayUnit: 'minutes',
        timingLabel: 'Immediate',
        x: 1180,
        y: 65,
      },
      {
        id: 'm_email',
        presetId: 'builtin_email_story',
        category: 'email',
        channel: 'email',
        title: 'Family Protection Story',
        subject: 'Quick info from {{agency_name}}',
        copy: 'Hi {{first_name}}, sharing a quick guide whenever the timing feels right for you: {{booking_link}}',
        delayValue: 1,
        delayUnit: 'days',
        timingLabel: 'Wait 1 day',
        x: 1180,
        y: 280,
      },
    ],
    edges: [
      { id: 'me_1', from: 'm_sms', to: 'm_wait', kind: 'default' },
      { id: 'me_2', from: 'm_wait', to: 'm_vm', kind: 'default' },
      { id: 'me_3', from: 'm_vm', to: 'm_cond', kind: 'default' },
      { id: 'me_4', from: 'm_cond', to: 'm_task', kind: 'yes', label: 'Yes' },
      { id: 'me_5', from: 'm_cond', to: 'm_email', kind: 'no', label: 'No' },
    ],
  },
  {
    id: 'wf_quote_close',
    name: 'Quote-to-Close Nurture',
    description: 'Recap email, check-in text, booking condition, and breakup close.',
    triggerStage: 'quoted',
    categorySummary: ['email', 'tag', 'wait', 'sms', 'condition', 'appointment'],
    nodes: [
      {
        id: 'q_email',
        presetId: 'builtin_email_quote',
        category: 'email',
        channel: 'email',
        title: 'Personalized Quote Summary',
        subject: 'Recap: {{carrier_name}} at {{quoted_amount}}',
        copy: 'Hi {{first_name}}, here is your {{carrier_name}} quote recap at {{quoted_amount}}. Reply anytime with questions.',
        delayValue: 0,
        delayUnit: 'minutes',
        timingLabel: 'Immediate',
        x: 60,
        y: 170,
      },
      {
        id: 'q_tag',
        presetId: 'builtin_tag_quote_sent',
        category: 'tag',
        channel: 'tag',
        title: 'Add Tag: Quote Sent',
        copy: 'Tag contact as "quote-sent".',
        delayValue: 0,
        delayUnit: 'minutes',
        timingLabel: 'Immediate',
        x: 340,
        y: 170,
      },
      {
        id: 'q_sms',
        presetId: 'builtin_sms_quote_checkin',
        category: 'sms',
        channel: 'sms',
        title: 'Post-Quote Check-In',
        copy: 'Hi {{first_name}}, did the {{quoted_amount}} option look comfortable, or would you like to compare a lower tier?',
        delayValue: 2,
        delayUnit: 'days',
        timingLabel: 'Wait 2 days',
        x: 620,
        y: 170,
      },
      {
        id: 'q_cond',
        presetId: 'builtin_cond_booked',
        category: 'condition',
        channel: 'condition',
        title: 'Appointment Booked?',
        copy: 'Check if {{first_name}} confirmed a follow-up review.',
        delayValue: 0,
        delayUnit: 'minutes',
        timingLabel: 'Immediate',
        x: 900,
        y: 170,
      },
      {
        id: 'q_appt',
        presetId: 'builtin_appt_reminder',
        category: 'appointment',
        channel: 'appointment',
        title: '1-Hour Before Reminder',
        copy: 'Looking forward to speaking soon! Reschedule if needed: {{booking_link}}',
        delayValue: 1,
        delayUnit: 'hours',
        timingLabel: 'Wait 1 hour',
        x: 1180,
        y: 65,
      },
      {
        id: 'q_break',
        presetId: 'builtin_sms_breakup',
        category: 'sms',
        channel: 'sms',
        title: 'Friendly Breakup Text',
        copy: 'Hi {{first_name}}, should I keep your {{carrier_name}} quote open or close the file for now?',
        delayValue: 5,
        delayUnit: 'days',
        timingLabel: 'Wait 5 days',
        x: 1180,
        y: 280,
      },
    ],
    edges: [
      { id: 'qe_1', from: 'q_email', to: 'q_tag', kind: 'default' },
      { id: 'qe_2', from: 'q_tag', to: 'q_sms', kind: 'default' },
      { id: 'qe_3', from: 'q_sms', to: 'q_cond', kind: 'default' },
      { id: 'qe_4', from: 'q_cond', to: 'q_appt', kind: 'yes', label: 'Yes' },
      { id: 'qe_5', from: 'q_cond', to: 'q_break', kind: 'no', label: 'No' },
    ],
  },
  {
    id: 'wf_policy_issued',
    name: 'Policy Issued Welcome',
    description: 'Delight new policyholders with welcome packet, tag cleanup, and review.',
    triggerStage: 'issued',
    categorySummary: ['email', 'tag', 'wait', 'sms', 'task'],
    nodes: [
      {
        id: 'p_email',
        presetId: 'builtin_email_policy_welcome',
        category: 'email',
        channel: 'email',
        title: 'Policy Issued Welcome Packet',
        subject: 'Welcome aboard — {{carrier_name}} policy active',
        copy: 'Congratulations {{first_name}}! Your {{carrier_name}} coverage is active. Save my direct line: {{callback_number}}.',
        delayValue: 0,
        delayUnit: 'minutes',
        timingLabel: 'Immediate',
        x: 60,
        y: 160,
      },
      {
        id: 'p_tag',
        presetId: 'builtin_tag_remove_needs',
        category: 'tag',
        channel: 'tag',
        title: 'Remove Tag: Needs Contact',
        copy: 'Clean up intake tag so prospect stops receiving chase texts.',
        delayValue: 0,
        delayUnit: 'minutes',
        timingLabel: 'Immediate',
        x: 340,
        y: 160,
      },
      {
        id: 'p_wait',
        presetId: 'builtin_wait_3d',
        category: 'wait',
        channel: 'wait',
        title: 'Wait 7 Days',
        copy: 'Allow carrier welcome packet to land in inbox/mailbox.',
        delayValue: 7,
        delayUnit: 'days',
        timingLabel: 'Wait 7 days',
        x: 620,
        y: 160,
      },
      {
        id: 'p_sms',
        category: 'sms',
        channel: 'sms',
        title: 'First-Week Check-In SMS',
        copy: 'Hi {{first_name}}, checking that your {{carrier_name}} welcome packet arrived safely. Reply anytime if anything needs updating!',
        delayValue: 0,
        delayUnit: 'minutes',
        timingLabel: 'Immediate',
        x: 900,
        y: 160,
      },
      {
        id: 'p_task',
        presetId: 'builtin_call_annual',
        category: 'task',
        channel: 'task',
        title: 'Schedule 30-Day Review',
        copy: 'Confirm first draft cleared and ask if any family members need a quote.',
        delayValue: 30,
        delayUnit: 'days',
        timingLabel: 'Wait 30 days',
        x: 1180,
        y: 160,
      },
    ],
    edges: [
      { id: 'pe_1', from: 'p_email', to: 'p_tag', kind: 'default' },
      { id: 'pe_2', from: 'p_tag', to: 'p_wait', kind: 'default' },
      { id: 'pe_3', from: 'p_wait', to: 'p_sms', kind: 'default' },
      { id: 'pe_4', from: 'p_sms', to: 'p_task', kind: 'default' },
    ],
  },
];

// Local storage fallback key for custom/agency presets when offline
const LOCAL_PRESETS_KEY = 'iagent_custom_campaign_presets_v1';

function readLocalPresets(): CampaignPreset[] {
  try {
    const raw = localStorage.getItem(LOCAL_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalPresets(presets: CampaignPreset[]): void {
  try {
    localStorage.setItem(LOCAL_PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchCampaignPresets(isCloud: boolean): Promise<CampaignPreset[]> {
  if (!isCloud) {
    return [...readLocalPresets(), ...BUILTIN_CAMPAIGN_PRESETS];
  }
  try {
    const res = await fetch('/api/campaigns/presets', { credentials: 'include' });
    if (!res.ok) throw new Error('Preset fetch failed');
    const json = (await res.json()) as { presets?: CampaignPreset[] };
    const remote = Array.isArray(json.presets) ? json.presets : [];
    return [...remote, ...BUILTIN_CAMPAIGN_PRESETS];
  } catch {
    return [...readLocalPresets(), ...BUILTIN_CAMPAIGN_PRESETS];
  }
}

export async function saveCampaignPreset(
  draft: Omit<CampaignPreset, 'id'> & { id?: string },
  isCloud: boolean
): Promise<CampaignPreset> {
  const isEditingExistingRemote = Boolean(
    draft.id && !draft.id.startsWith('builtin_') && !draft.id.startsWith('local_')
  );

  if (isCloud) {
    try {
      const url = isEditingExistingRemote
        ? `/api/campaigns/presets/${encodeURIComponent(draft.id!)}`
        : '/api/campaigns/presets';
      const method = isEditingExistingRemote ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      if (res.ok) {
        const json = (await res.json()) as { preset: CampaignPreset };
        return json.preset;
      }
    } catch {
      // Fall through to local fallback
    }
  }

  const locals = readLocalPresets();
  const saved: CampaignPreset = {
    ...draft,
    id: draft.id && draft.id.startsWith('local_') ? draft.id : `local_${Date.now().toString(36)}`,
    scope: draft.scope === 'agency' ? 'agency' : 'personal',
    canEdit: true,
    timingLabel: draft.timingLabel || formatTiming(draft.delayValue, draft.delayUnit),
    tags: Array.isArray(draft.tags) ? draft.tags : [],
  };
  const next = locals.filter((p) => p.id !== saved.id);
  next.unshift(saved);
  writeLocalPresets(next);
  return saved;
}

export async function deleteCampaignPreset(id: string, isCloud: boolean): Promise<boolean> {
  if (id.startsWith('builtin_')) return false;
  if (isCloud && !id.startsWith('local_')) {
    try {
      const res = await fetch(`/api/campaigns/presets/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) return true;
    } catch {
      return false;
    }
  }
  const locals = readLocalPresets();
  writeLocalPresets(locals.filter((p) => p.id !== id));
  return true;
}

export async function duplicateCampaignPreset(
  preset: CampaignPreset,
  isCloud: boolean
): Promise<CampaignPreset> {
  if (isCloud && !preset.id.startsWith('builtin_') && !preset.id.startsWith('local_')) {
    try {
      const res = await fetch(`/api/campaigns/presets/${encodeURIComponent(preset.id)}/duplicate`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `${preset.name} (Copy)` }),
      });
      if (res.ok) {
        const json = (await res.json()) as { preset: CampaignPreset };
        return json.preset;
      }
    } catch {
      // Fallback below
    }
  }
  return saveCampaignPreset(
    {
      ...preset,
      id: undefined,
      name: `${preset.name} (Copy)`,
      scope: 'personal',
      canEdit: true,
    },
    isCloud
  );
}

export function trackPresetUse(id: string, isCloud: boolean): void {
  if (!isCloud || id.startsWith('builtin_') || id.startsWith('local_')) return;
  void fetch(`/api/campaigns/presets/${encodeURIComponent(id)}/use`, {
    method: 'POST',
    credentials: 'include',
  }).catch(() => {});
}
