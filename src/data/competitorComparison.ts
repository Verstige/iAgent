export type BillingCycle = 'monthly' | 'annual';

export type IAgentTierId = 'starter' | 'growth' | 'pro' | 'agency';

export type CompetitorCategory =
  | 'scheduling'
  | 'crm'
  | 'insurance'
  | 'phone'
  | 'marketing'
  | 'automation';

export type MatrixValue = {
  kind: 'yes' | 'conditional' | 'partial' | 'addon' | 'no';
  label: string;
  detail?: string;
};

export interface IAgentTierSpec {
  id: IAgentTierId;
  name: string;
  priceMonthly: number;
  credits: number;
  estStandardMins: number;
  summary: string;
  highlight?: boolean;
}

export interface CompetitorApp {
  id: string;
  name: string;
  shortName: string;
  logo: string;
  /** Surface styling behind the logo mark so dark/light logos stay crisp in both themes */
  logoSurface: 'white' | 'mailchimp' | 'dark' | 'clear';
  logoFit?: 'contain' | 'cover';
  logoPad?: boolean;
  brandColor: string;
  category: CompetitorCategory;
  categoryLabel: string;
  planCompared: string;
  /** Price per billing unit when paying month-to-month */
  monthlyPrice: number;
  /** Effective monthly price per billing unit when billed annually */
  annualPrice: number;
  /** How the vendor bills as team size grows */
  billingModel: 'per_seat' | 'flat' | 'tiered_flat_7' | 'min_seats' | 'usage';
  /** Minimum billed seats (e.g. Aircall requires 3 licenses) */
  minSeats?: number;
  /** Max users included in flat tier before custom pricing (e.g. AgencyZoom up to 7) */
  flatMaxUsers?: number;
  /** Note displayed under the price & in footnotes */
  priceNote: string;
  /** Included in default comparison tab */
  coreFeatured?: boolean;
  /** Included in default calculator stack (realistic solo/small-agency stack) */
  defaultInStack?: boolean;
  /** Official pricing page URL */
  sourceUrl: string;
  sourceLabel: string;
  verifiedDate: string;
  footnote: string;
}

export interface ComparisonRow {
  id: string;
  category: 'Life Insurance Edge' | 'AI, Voice & Follow-Up' | 'CRM, Calendar & Agency';
  feature: string;
  sublabel?: string;
  iagent: MatrixValue;
  competitors: Record<string, MatrixValue>;
}

export const PRICING_VERIFIED_DATE = 'December 27, 2026';

export const IAGENT_TIERS: IAgentTierSpec[] = [
  {
    id: 'starter',
    name: 'Starter',
    priceMonthly: 49.99,
    credits: 300,
    estStandardMins: 60,
    summary: 'Core CRM, funnels, Rx engine, Gmail + Calendar, Live Coach preview',
  },
  {
    id: 'growth',
    name: 'Growth',
    priceMonthly: 99,
    credits: 900,
    estStandardMins: 180,
    summary: 'Adds full Live Coach (voice + cues), smart messaging & auto-tasks',
    highlight: true,
  },
  {
    id: 'pro',
    name: 'Pro',
    priceMonthly: 179,
    credits: 2000,
    estStandardMins: 400,
    summary: 'Higher 2,000-credit allowance for top solo producers',
  },
  {
    id: 'agency',
    name: 'Agency',
    priceMonthly: 299.99,
    credits: 4500,
    estStandardMins: 900,
    summary: '4,500 credits per account; team portals require leadership permission',
  },
];

export const COMPETITORS: CompetitorApp[] = [
  {
    id: 'calendly',
    name: 'Calendly',
    shortName: 'Calendly',
    logo: '/logos/calendly.svg',
    logoSurface: 'white',
    logoPad: true,
    brandColor: '#006BFF',
    category: 'scheduling',
    categoryLabel: 'Scheduling',
    planCompared: 'Standard',
    monthlyPrice: 12,
    annualPrice: 10,
    billingModel: 'per_seat',
    priceNote: 'per seat/mo',
    coreFeatured: true,
    defaultInStack: true,
    sourceUrl: 'https://calendly.com/pricing',
    sourceLabel: 'calendly.com/pricing',
    verifiedDate: PRICING_VERIFIED_DATE,
    footnote: 'Standard plan listed at $12/seat/mo billed monthly ($10/seat/mo annual). Teams is $20 monthly ($16 annual). Standard Plus with AI Notetaker is $24 monthly ($18 annual).',
  },
  {
    id: 'pipedrive',
    name: 'Pipedrive',
    shortName: 'Pipedrive',
    logo: '/logos/pipedrive.png',
    logoSurface: 'clear',
    logoFit: 'cover',
    brandColor: '#017737',
    category: 'crm',
    categoryLabel: 'Sales CRM',
    planCompared: 'Growth',
    monthlyPrice: 49,
    annualPrice: 39,
    billingModel: 'per_seat',
    priceNote: 'per seat/mo',
    coreFeatured: true,
    defaultInStack: true,
    sourceUrl: 'https://www.pipedrive.com/en/pricing',
    sourceLabel: 'pipedrive.com/en/pricing',
    verifiedDate: PRICING_VERIFIED_DATE,
    footnote: 'Growth (formerly Advanced) is $49/seat/mo monthly ($39/seat/mo annual) for workflow automation & email sync. Lite is $24/$14; Premium is $79/$59.',
  },
  {
    id: 'gohighlevel',
    name: 'GoHighLevel',
    shortName: 'HighLevel',
    logo: '/logos/gohighlevel.jpg',
    logoSurface: 'clear',
    logoFit: 'cover',
    brandColor: '#2563EB',
    category: 'crm',
    categoryLabel: 'All-in-One CRM',
    planCompared: 'Starter',
    monthlyPrice: 97,
    annualPrice: 81,
    billingModel: 'flat',
    priceNote: 'flat/mo + usage',
    coreFeatured: true,
    defaultInStack: false,
    sourceUrl: 'https://www.gohighlevel.com/pricing',
    sourceLabel: 'gohighlevel.com/pricing',
    verifiedDate: PRICING_VERIFIED_DATE,
    footnote: 'Starter is $97/mo (~$81/mo annual) for up to 3 sub-accounts; Unlimited is $297/mo; Agency Pro/SaaS is $497/mo. SMS, voice & AI usage are billed separately via wallet.',
  },
  {
    id: 'sparklife',
    name: 'Spark Life',
    shortName: 'Spark Life',
    logo: '/logos/sparklife.png',
    logoSurface: 'dark',
    logoFit: 'contain',
    brandColor: '#18181B',
    category: 'insurance',
    categoryLabel: 'Life AI CRM',
    planCompared: 'Basic',
    monthlyPrice: 199,
    annualPrice: 199,
    billingModel: 'per_seat',
    priceNote: 'Basic (Pro $399)',
    coreFeatured: true,
    defaultInStack: false,
    sourceUrl: 'https://www.runspark.ai/spark-life/pricing',
    sourceLabel: 'runspark.ai/spark-life/pricing',
    verifiedDate: PRICING_VERIFIED_DATE,
    footnote: 'Spark Life lists Starter $89/mo (1,000 dial min, 500 SMS), Basic $199/mo (2,000 dial min, 1,500 SMS, 10,000 AI credits), and Pro $399/mo (unlimited dialing + AI Agent). Not feature-equivalent to iAgent tiers.',
  },
  {
    id: 'hubspot',
    name: 'HubSpot Sales',
    shortName: 'HubSpot',
    logo: '/logos/hubspot.svg',
    logoSurface: 'white',
    logoPad: true,
    brandColor: '#FF7A59',
    category: 'crm',
    categoryLabel: 'Enterprise CRM',
    planCompared: 'Professional',
    monthlyPrice: 100,
    annualPrice: 90,
    billingModel: 'per_seat',
    priceNote: 'per seat/mo + $1.5k setup',
    coreFeatured: true,
    defaultInStack: false,
    sourceUrl: 'https://www.hubspot.com/pricing/sales',
    sourceLabel: 'hubspot.com/pricing/sales',
    verifiedDate: PRICING_VERIFIED_DATE,
    footnote: 'Sales Hub Professional is $100/seat/mo paid monthly on an annual commitment ($90/seat/mo billed annually) plus a mandatory $1,500 one-time onboarding fee. Starter starts at $20/seat/mo monthly.',
  },
  {
    id: 'salesforce',
    name: 'Salesforce',
    shortName: 'Salesforce',
    logo: '/logos/salesforce.svg',
    logoSurface: 'white',
    logoPad: true,
    brandColor: '#00A1E0',
    category: 'crm',
    categoryLabel: 'Enterprise CRM',
    planCompared: 'Pro Suite',
    monthlyPrice: 100,
    annualPrice: 100,
    billingModel: 'per_seat',
    priceNote: 'per user/mo (annual)',
    coreFeatured: false,
    defaultInStack: false,
    sourceUrl: 'https://www.salesforce.com/sales/pricing/',
    sourceLabel: 'salesforce.com/sales/pricing',
    verifiedDate: PRICING_VERIFIED_DATE,
    footnote: 'Pro Suite is $100/user/mo billed annually (Starter Suite is $25/user/mo; Core/Enterprise starts around $195/user/mo). Excludes add-ons, Agentforce credits, and implementation.',
  },
  {
    id: 'close',
    name: 'Close',
    shortName: 'Close',
    logo: '/logos/close.png',
    logoSurface: 'white',
    logoPad: true,
    brandColor: '#3B82F6',
    category: 'crm',
    categoryLabel: 'Sales CRM + Dialer',
    planCompared: 'Growth',
    monthlyPrice: 109,
    annualPrice: 99,
    billingModel: 'per_seat',
    priceNote: 'per user/mo + usage',
    coreFeatured: true,
    defaultInStack: false,
    sourceUrl: 'https://www.close.com/pricing',
    sourceLabel: 'close.com/pricing',
    verifiedDate: PRICING_VERIFIED_DATE,
    footnote: 'Growth (Power Dialer + workflows) is $109/user/mo monthly ($99 annual). Essentials is $49/$35; Scale (live coaching + Predictive Dialer) is $149/$139. Telephony & extra AI credits billed separately.',
  },
  {
    id: 'agencyzoom',
    name: 'AgencyZoom',
    shortName: 'AgencyZoom',
    logo: '/logos/agencyzoom.png',
    logoSurface: 'white',
    logoPad: true,
    brandColor: '#F15A24',
    category: 'insurance',
    categoryLabel: 'Insurance CRM',
    planCompared: 'Growth',
    monthlyPrice: 199,
    annualPrice: 159.2,
    billingModel: 'tiered_flat_7',
    flatMaxUsers: 7,
    priceNote: 'flat/mo (up to 7 users)',
    coreFeatured: false,
    defaultInStack: false,
    sourceUrl: 'https://www.agencyzoom.com/pricing',
    sourceLabel: 'agencyzoom.com/pricing',
    verifiedDate: PRICING_VERIFIED_DATE,
    footnote: 'Independent/Farmers Growth plan (2-way texting + renewal automation) is $199/mo ($159.20/mo annual) for up to 7 users. Essential is $149/mo; Pro (click-to-call) is $349/mo.',
  },
  {
    id: 'redtail',
    name: 'Redtail CRM',
    shortName: 'Redtail',
    logo: '/logos/redtail.svg',
    logoSurface: 'white',
    logoPad: true,
    brandColor: '#C00A25',
    category: 'insurance',
    categoryLabel: 'Advisor CRM',
    planCompared: 'Growth',
    monthlyPrice: 65,
    annualPrice: 59,
    billingModel: 'per_seat',
    priceNote: 'per user/mo',
    coreFeatured: false,
    defaultInStack: false,
    sourceUrl: 'https://redtailtechnology.com/pricing',
    sourceLabel: 'redtailtechnology.com/pricing',
    verifiedDate: PRICING_VERIFIED_DATE,
    footnote: 'Growth (workflows, Redtail Speak SMS & Imaging) is $65/user/mo monthly ($59 annual). Launch (max 5 users, no workflows/Speak) is $45 monthly ($39 annual).',
  },
  {
    id: 'ringy',
    name: 'Ringy',
    shortName: 'Ringy',
    logo: '/logos/ringy.png',
    logoSurface: 'white',
    logoPad: true,
    brandColor: '#A855F7',
    category: 'insurance',
    categoryLabel: 'Insurance Dialer',
    planCompared: 'Base CRM',
    monthlyPrice: 119,
    annualPrice: 119,
    billingModel: 'per_seat',
    priceNote: 'base/mo (+$70 dialer)',
    coreFeatured: false,
    defaultInStack: false,
    sourceUrl: 'https://www.ringy.com/pricing',
    sourceLabel: 'ringy.com/pricing',
    verifiedDate: PRICING_VERIFIED_DATE,
    footnote: 'Base CRM is $119/mo (includes 1,000 out min + 1,000 SMS; $0.01/min or SMS overage). Power Dialer add-on is +$70/mo, Call Scripting +$10/mo, AI Tools +$10/mo ($209/mo total).',
  },
  {
    id: 'agencybloc',
    name: 'AgencyBloc',
    shortName: 'AgencyBloc',
    logo: '/logos/agencybloc.png',
    logoSurface: 'white',
    logoPad: true,
    brandColor: '#4D9F3C',
    category: 'insurance',
    categoryLabel: 'Life & Health AMS',
    planCompared: 'Elevate',
    monthlyPrice: 169,
    annualPrice: 169,
    billingModel: 'per_seat',
    priceNote: 'per user/mo',
    coreFeatured: false,
    defaultInStack: false,
    sourceUrl: 'https://www.agencybloc.com/pricing',
    sourceLabel: 'agencybloc.com/pricing',
    verifiedDate: PRICING_VERIFIED_DATE,
    footnote: 'AMS+ Elevate (adds built-in VoIP & call recording) starts at $169/user/mo. Grow starts at $109/user/mo and Accelerate (Rx Collect) at $139/user/mo. Optional modules extra.',
  },
  {
    id: 'mailchimp',
    name: 'Mailchimp',
    shortName: 'Mailchimp',
    logo: '/logos/mailchimp.svg',
    logoSurface: 'mailchimp',
    logoPad: true,
    brandColor: '#B58900',
    category: 'marketing',
    categoryLabel: 'Email Marketing',
    planCompared: 'Standard (2.5k)',
    monthlyPrice: 60,
    annualPrice: 60,
    billingModel: 'flat',
    priceNote: 'flat/mo (2,500 contacts)',
    coreFeatured: false,
    defaultInStack: true,
    sourceUrl: 'https://mailchimp.com/pricing/marketing/',
    sourceLabel: 'mailchimp.com/pricing',
    verifiedDate: PRICING_VERIFIED_DATE,
    footnote: 'Standard for up to 2,500 contacts is $60/mo (Essentials is $45/mo for 2,500; for 500 contacts Standard is $20/mo and Essentials is $13/mo). Total audience contacts including unsubscribed count toward tier.',
  },
  {
    id: 'aircall',
    name: 'Aircall',
    shortName: 'Aircall',
    logo: '/logos/aircall.svg',
    logoSurface: 'white',
    logoPad: true,
    brandColor: '#00B388',
    category: 'phone',
    categoryLabel: 'Cloud Phone',
    planCompared: 'Essentials',
    monthlyPrice: 40,
    annualPrice: 30,
    billingModel: 'min_seats',
    minSeats: 3,
    priceNote: 'per seat/mo (3-seat min)',
    coreFeatured: true,
    defaultInStack: true,
    sourceUrl: 'https://aircall.io/pricing/',
    sourceLabel: 'aircall.io/pricing',
    verifiedDate: PRICING_VERIFIED_DATE,
    footnote: 'Essentials is $40/license/mo monthly ($30 annual) with a 3-license minimum ($120/mo monthly / $90/mo annual minimum). Professional (Power Dialer + summaries) is $70/$50 with 3-license min.',
  },
  {
    id: 'twilio',
    name: 'Twilio',
    shortName: 'Twilio',
    logo: '/logos/twilio.svg',
    logoSurface: 'white',
    logoPad: true,
    brandColor: '#F22F46',
    category: 'phone',
    categoryLabel: 'Voice & SMS API',
    planCompared: 'Pay-as-you-go',
    monthlyPrice: 21,
    annualPrice: 21,
    billingModel: 'usage',
    priceNote: 'est. raw infra/mo',
    coreFeatured: false,
    defaultInStack: false,
    sourceUrl: 'https://www.twilio.com/en-us/voice/pricing/us',
    sourceLabel: 'twilio.com/voice/pricing',
    verifiedDate: PRICING_VERIFIED_DATE,
    footnote: 'Published US rates: $1.15/mo local number, $0.014/min outbound, $0.0085/min inbound, $0.0083/SMS segment. Estimate (~$21/mo per line) assumes 1 number + 500 out min + 500 in min + 1,000 SMS; excludes carrier/A2P fees and any UI/AI software.',
  },
  {
    id: 'zapier',
    name: 'Zapier',
    shortName: 'Zapier',
    logo: '/logos/zapier.svg',
    logoSurface: 'white',
    logoPad: true,
    brandColor: '#FF4F00',
    category: 'automation',
    categoryLabel: 'Automation Glue',
    planCompared: 'Professional',
    monthlyPrice: 29.99,
    annualPrice: 19.99,
    billingModel: 'flat',
    priceNote: 'flat/mo (750 tasks)',
    coreFeatured: false,
    defaultInStack: true,
    sourceUrl: 'https://zapier.com/pricing',
    sourceLabel: 'zapier.com/pricing',
    verifiedDate: PRICING_VERIFIED_DATE,
    footnote: 'Professional (multi-step Zaps, 750 tasks/mo) is $29.99/mo monthly ($19.99 annual). Team (2,000 tasks/mo) is $103.50/mo monthly ($69 annual).',
  },
];

export interface StackPreset {
  id: string;
  label: string;
  description: string;
  seats: number;
  tierId: IAgentTierId;
  appIds: string[];
}

export const STACK_PRESETS: StackPreset[] = [
  {
    id: 'solo-stitch',
    label: 'Typical agent stack',
    description: 'Calendly + Pipedrive + Mailchimp + Aircall + Zapier',
    seats: 1,
    tierId: 'growth',
    appIds: ['calendly', 'pipedrive', 'mailchimp', 'aircall', 'zapier'],
  },
  {
    id: 'agency-3',
    label: '3-agent agency stack',
    description: 'Calendly + Pipedrive + Mailchimp + Aircall + Zapier (3 seats)',
    seats: 3,
    tierId: 'growth',
    appIds: ['calendly', 'pipedrive', 'mailchimp', 'aircall', 'zapier'],
  },
  {
    id: 'ghl-mail-zap',
    label: 'GoHighLevel + Booking',
    description: 'GoHighLevel Starter + Calendly + Mailchimp + Zapier',
    seats: 1,
    tierId: 'starter',
    appIds: ['gohighlevel', 'calendly', 'mailchimp', 'zapier'],
  },
  {
    id: 'spark-compare',
    label: 'vs. Spark Life Basic',
    description: 'Head-to-head monthly cost vs. Spark Life Basic ($199/mo)',
    seats: 1,
    tierId: 'growth',
    appIds: ['sparklife'],
  },
  {
    id: 'enterprise',
    label: 'Enterprise sales stack',
    description: 'Salesforce Pro + Aircall + Mailchimp + Calendly + Zapier',
    seats: 3,
    tierId: 'pro',
    appIds: ['salesforce', 'aircall', 'mailchimp', 'calendly', 'zapier'],
  },
];

export function computeCompetitorCost(
  app: CompetitorApp,
  seats: number,
  billing: BillingCycle
): number {
  const unit = billing === 'annual' ? app.annualPrice : app.monthlyPrice;
  const safeSeats = Math.max(1, Math.round(seats));
  switch (app.billingModel) {
    case 'flat':
      return unit;
    case 'tiered_flat_7':
      // AgencyZoom flat plans cover up to 7 users; above 7, note custom pricing & scale linearly conservatively by 7-seat blocks
      return unit * Math.ceil(safeSeats / (app.flatMaxUsers || 7));
    case 'min_seats':
      return unit * Math.max(safeSeats, app.minSeats || 1);
    case 'usage':
    case 'per_seat':
    default:
      return unit * safeSeats;
  }
}

export function computeStackComparison({
  appIds,
  seats,
  billing,
  tierId,
}: {
  appIds: string[];
  seats: number;
  billing: BillingCycle;
  tierId: IAgentTierId;
}) {
  const safeSeats = Math.max(1, Math.round(seats));
  const tier = IAGENT_TIERS.find((t) => t.id === tierId) || IAGENT_TIERS[1];
  const selectedApps = COMPETITORS.filter((c) => appIds.includes(c.id));
  const items = selectedApps.map((app) => ({
    app,
    cost: roundCents(computeCompetitorCost(app, safeSeats, billing)),
  }));
  const stackMonthly = roundCents(items.reduce((sum, item) => sum + item.cost, 0));
  // Honest apple-to-apples: iAgent tiers are per account (no bundled multi-seat pool)
  const iagentMonthly = roundCents(tier.priceMonthly * safeSeats);
  const monthlySavings = roundCents(stackMonthly - iagentMonthly);
  const annualSavings = roundCents(monthlySavings * 12);
  const percentSaved = stackMonthly > 0 ? Math.round((monthlySavings / stackMonthly) * 100) : 0;

  return {
    tier,
    seats: safeSeats,
    billing,
    items: items.sort((a, b) => b.cost - a.cost),
    stackMonthly,
    iagentMonthly,
    monthlySavings,
    annualSavings,
    percentSaved,
  };
}

function roundCents(n: number): number {
  return Math.round(n * 100) / 100;
}

export function formatMoney(amount: number, showDecimals = false): string {
  const abs = Math.abs(amount);
  const hasCents = showDecimals || Math.abs(abs - Math.round(abs)) > 0.001;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  }).format(amount);
}

const YES = (label = 'Built-in', detail?: string): MatrixValue => ({ kind: 'yes', label, detail });
const COND = (label: string, detail?: string): MatrixValue => ({ kind: 'conditional', label, detail });
const PART = (label: string, detail?: string): MatrixValue => ({ kind: 'partial', label, detail });
const ADD = (label: string, detail?: string): MatrixValue => ({ kind: 'addon', label, detail });
const NO = (label = 'No', detail?: string): MatrixValue => ({ kind: 'no', label, detail });

export const COMPARISON_ROWS: ComparisonRow[] = [
  {
    id: 'rx-engine',
    category: 'Life Insurance Edge',
    feature: '5-carrier health & 226 Rx screening',
    sublabel: 'Mutual of Omaha, Americo, Corebridge, Transamerica & Instabrain',
    iagent: YES('Built-in', 'Confirm eligibility in carrier guides'),
    competitors: {
      calendly: NO('None'),
      pipedrive: NO('None'),
      gohighlevel: NO('None'),
      sparklife: PART('Underwriting AI', 'Pro tier'),
      hubspot: NO('None'),
      salesforce: NO('None'),
      close: NO('None'),
      agencyzoom: NO('None'),
      redtail: NO('None'),
      ringy: NO('None'),
      agencybloc: PART('Rx Collect', 'Medicare focus, $139+'),
      mailchimp: NO('None'),
      aircall: NO('None'),
      twilio: NO('Build it'),
      zapier: NO('None'),
    },
  },
  {
    id: 'call-script',
    category: 'Life Insurance Edge',
    feature: '10-step split-screen call script',
    sublabel: 'Agent copilot + client view + live pivot ladder',
    iagent: YES('Included', 'All plans'),
    competitors: {
      calendly: NO('None'),
      pipedrive: NO('None'),
      gohighlevel: NO('Custom only'),
      sparklife: PART('Built-in'),
      hubspot: PART('Playbooks', 'Pro+ tier'),
      salesforce: PART('Sales Cadence', 'Add-on'),
      close: PART('AI Playbooks', 'Growth+'),
      agencyzoom: NO('None'),
      redtail: NO('None'),
      ringy: ADD('+$10/mo', 'Add-on'),
      agencybloc: NO('None'),
      mailchimp: NO('None'),
      aircall: NO('None'),
      twilio: NO('None'),
      zapier: NO('None'),
    },
  },
  {
    id: 'eapp-copy',
    category: 'Life Insurance Edge',
    feature: 'Policy AP tracking & e-app copy sheets',
    sublabel: 'One-click carrier submission sheet fields',
    iagent: YES('Built-in', 'All plans'),
    competitors: {
      calendly: NO('None'),
      pipedrive: PART('Deals only'),
      gohighlevel: PART('Custom fields'),
      sparklife: YES('Sales Log'),
      hubspot: PART('Deals only'),
      salesforce: PART('Custom objects'),
      close: PART('Deals only'),
      agencyzoom: PART('Policy track'),
      redtail: PART('Advisor accounts'),
      ringy: PART('Basic notes'),
      agencybloc: YES('AMS policies'),
      mailchimp: NO('None'),
      aircall: NO('None'),
      twilio: NO('None'),
      zapier: NO('None'),
    },
  },
  {
    id: 'leaderboard-discord',
    category: 'Life Insurance Edge',
    feature: 'Issued AP leaderboard & Discord win cards',
    sublabel: 'Non-PII totals & webhook celebrations',
    iagent: YES('Built-in', 'All plans'),
    competitors: {
      calendly: NO('None'),
      pipedrive: PART('Reports only'),
      gohighlevel: ADD('Zapier / custom'),
      sparklife: PART('The Arena', 'No Discord card'),
      hubspot: PART('Reports only'),
      salesforce: PART('Dashboards'),
      close: PART('Reports only'),
      agencyzoom: PART('Goals only'),
      redtail: NO('None'),
      ringy: NO('None'),
      agencybloc: PART('Reports only'),
      mailchimp: NO('None'),
      aircall: NO('None'),
      twilio: NO('None'),
      zapier: ADD('Glue only'),
    },
  },
  {
    id: 'exam-prep',
    category: 'Life Insurance Edge',
    feature: 'Exam prep, carrier portals & demographics',
    sublabel: 'Study module, quick carrier links & territory view',
    iagent: YES('Built-in', 'All plans'),
    competitors: {
      calendly: NO('None'),
      pipedrive: NO('None'),
      gohighlevel: NO('None'),
      sparklife: NO('None'),
      hubspot: NO('None'),
      salesforce: NO('None'),
      close: NO('None'),
      agencyzoom: NO('None'),
      redtail: NO('None'),
      ringy: NO('None'),
      agencybloc: NO('None'),
      mailchimp: NO('None'),
      aircall: NO('None'),
      twilio: NO('None'),
      zapier: NO('None'),
    },
  },
  {
    id: 'ai-voice',
    category: 'AI, Voice & Follow-Up',
    feature: 'AI voice calling & dedicated line',
    sublabel: 'Standard/HD voice, recordings & transcripts (metered)',
    iagent: COND('Growth+ ($99)', '900–4,500 credits/mo'),
    competitors: {
      calendly: NO('None'),
      pipedrive: NO('3rd-party'),
      gohighlevel: ADD('Usage wallet', 'LC Phone extra'),
      sparklife: PART('Pro AI Agent', '$399/mo'),
      hubspot: ADD('3rd-party'),
      salesforce: ADD('Add-on'),
      close: PART('Dialer + usage', 'Extra AI credits'),
      agencyzoom: PART('Click-to-call', 'Pro $349/mo'),
      redtail: NO('3rd-party'),
      ringy: PART('VoIP dialer', '+$70/mo dialer'),
      agencybloc: PART('VoIP only', 'Elevate $169/mo'),
      mailchimp: NO('None'),
      aircall: PART('50 AI min', '3-seat min'),
      twilio: PART('API only', 'Build UI + AI'),
      zapier: NO('None'),
    },
  },
  {
    id: 'live-coach',
    category: 'AI, Voice & Follow-Up',
    feature: 'Real-time Live Coach (voice + cues)',
    sublabel: 'Objection & call coaching inside workspace',
    iagent: COND('Growth+ ($99)', 'Preview on Starter'),
    competitors: {
      calendly: NO('None'),
      pipedrive: NO('None'),
      gohighlevel: NO('None'),
      sparklife: PART('Pro tier', '$399/mo'),
      hubspot: ADD('Conv. Intel', 'Pro+'),
      salesforce: ADD('Add-on'),
      close: PART('Scale tier', '$149/user/mo'),
      agencyzoom: NO('None'),
      redtail: NO('None'),
      ringy: ADD('+$10 AI Tools'),
      agencybloc: NO('None'),
      mailchimp: NO('None'),
      aircall: PART('Pro tier', '3-seat min'),
      twilio: NO('Build it'),
      zapier: NO('None'),
    },
  },
  {
    id: 'sms-drip',
    category: 'AI, Voice & Follow-Up',
    feature: 'Visual SMS & email drip campaigns',
    sublabel: 'Drag builder & insurance presets',
    iagent: COND('Growth+ edit', 'Included Growth+'),
    competitors: {
      calendly: PART('Reminders only'),
      pipedrive: PART('Email only', 'No native SMS'),
      gohighlevel: YES('Workflows', 'SMS usage extra'),
      sparklife: PART('2–∞ SMS drips', 'By tier'),
      hubspot: PART('Email seq.', 'SMS via add-on'),
      salesforce: ADD('Marketing Cloud'),
      close: PART('Workflows', 'Growth+ + usage'),
      agencyzoom: PART('2-way SMS', 'Growth $199+'),
      redtail: PART('Speak SMS', 'Growth $65+'),
      ringy: YES('SMS + email', 'Usage overage'),
      agencybloc: PART('Email + add-on'),
      mailchimp: PART('Email focus', 'SMS add-on'),
      aircall: PART('SMS inbox', 'No drips'),
      twilio: PART('API only'),
      zapier: PART('Connects apps'),
    },
  },
  {
    id: 'transcripts',
    category: 'AI, Voice & Follow-Up',
    feature: 'Call recording & transcript sync to CRM',
    sublabel: 'Owner-scoped HD playback & notes',
    iagent: COND('Growth+ ($99)', 'Owner-scoped playback'),
    competitors: {
      calendly: ADD('AI Notetaker', 'Plus $24/seat'),
      pipedrive: ADD('3rd-party'),
      gohighlevel: ADD('Usage billed'),
      sparklife: PART('Pro tier'),
      hubspot: PART('Pro+ tier'),
      salesforce: ADD('Add-on'),
      close: PART('Retention caps', 'Unlimited on Scale'),
      agencyzoom: NO('3rd-party'),
      redtail: NO('3rd-party'),
      ringy: PART('Unlimited w/ +$70'),
      agencybloc: PART('Elevate $169+'),
      mailchimp: NO('None'),
      aircall: YES('Included', '3-seat min'),
      twilio: ADD('Per-min fee'),
      zapier: NO('None'),
    },
  },
  {
    id: 'booking-funnels',
    category: 'CRM, Calendar & Agency',
    feature: 'Public booking & quote funnels (custom slug)',
    sublabel: 'Shareable quote + calendar booking pages',
    iagent: YES('Built-in', 'All plans'),
    competitors: {
      calendly: PART('Booking only', 'No quote funnel'),
      pipedrive: PART('Scheduler only'),
      gohighlevel: YES('Unlimited'),
      sparklife: PART('Booking link'),
      hubspot: PART('Meeting link', 'Forms on Pro+'),
      salesforce: ADD('AppExchange'),
      close: NO('Calendly integ.'),
      agencyzoom: PART('Lead forms'),
      redtail: NO('None'),
      ringy: PART('Landing page'),
      agencybloc: PART('Intake forms'),
      mailchimp: PART('Landing pages'),
      aircall: NO('None'),
      twilio: NO('Build it'),
      zapier: NO('None'),
    },
  },
  {
    id: 'gmail-cal',
    category: 'CRM, Calendar & Agency',
    feature: 'Gmail & Google Calendar sync',
    sublabel: 'Per-user OAuth connection from Starter',
    iagent: YES('From $49.99', 'Starter & up'),
    competitors: {
      calendly: PART('Calendar only'),
      pipedrive: PART('Growth $49+', '2-way email'),
      gohighlevel: YES('Included'),
      sparklife: PART('Calendar'),
      hubspot: YES('Included'),
      salesforce: YES('Included'),
      close: YES('Included'),
      agencyzoom: PART('2-way email'),
      redtail: PART('Add-on sync'),
      ringy: PART('Email sync'),
      agencybloc: PART('Included'),
      mailchimp: NO('Campaigns only'),
      aircall: NO('3rd-party'),
      twilio: NO('None'),
      zapier: PART('Triggers only'),
    },
  },
  {
    id: 'hierarchy',
    category: 'CRM, Calendar & Agency',
    feature: 'Team hierarchy & downline snapshots',
    sublabel: 'Role-scoped roll-up analytics (leadership permission)',
    iagent: COND('Role-gated', 'Leadership permission'),
    competitors: {
      calendly: NO('None'),
      pipedrive: PART('Team reports'),
      gohighlevel: PART('Sub-accounts', '$297+ unlimited'),
      sparklife: PART('Arena teams'),
      hubspot: PART('Teams Pro+'),
      salesforce: YES('Role hierarchy'),
      close: PART('Team perms'),
      agencyzoom: PART('Agency roles'),
      redtail: PART('Permissions'),
      ringy: PART('Lead dist.'),
      agencybloc: YES('IMO/FMO built'),
      mailchimp: NO('None'),
      aircall: PART('Call teams'),
      twilio: NO('None'),
      zapier: NO('None'),
    },
  },
  {
    id: 'pricing-transparency',
    category: 'CRM, Calendar & Agency',
    feature: 'Entry price without annual lock-in',
    sublabel: 'Monthly billing, cancel anytime',
    iagent: YES('$49.99/mo', 'No setup fee'),
    competitors: {
      calendly: YES('$12/seat'),
      pipedrive: PART('$49/seat', 'Growth monthly'),
      gohighlevel: PART('$97/mo', '+ usage wallet'),
      sparklife: PART('$89–$399/mo', 'AI on Pro'),
      hubspot: ADD('$100/seat', '+ $1,500 setup'),
      salesforce: ADD('$100/user', 'Annual contract'),
      close: PART('$109/user', 'Growth + usage'),
      agencyzoom: PART('$199/mo', 'Up to 7 users'),
      redtail: PART('$65/user', 'Growth monthly'),
      ringy: PART('$119/mo', '+$70 dialer'),
      agencybloc: PART('$169/user', 'Elevate monthly'),
      mailchimp: PART('$60/mo', '2.5k Standard'),
      aircall: ADD('$120/mo min', '3-seat minimum'),
      twilio: YES('~$21/mo raw', 'No app/UI'),
      zapier: YES('$29.99/mo', '750 tasks'),
    },
  },
];

export const HONEST_TRADE_OFFS = [
  {
    vendor: 'Spark Life Pro ($399/mo)',
    note: 'Includes unlimited dialing minutes and a live multi-product carrier quoting engine. iAgent tiers meter voice/AI credits and screen 5 core carrier Rx guides.',
  },
  {
    vendor: 'Salesforce & HubSpot',
    note: 'Deeper enterprise ecosystems, custom objects, and huge app marketplaces. Better for large multi-department enterprises with dedicated CRM admins.',
  },
  {
    vendor: 'Mailchimp',
    note: 'Specialized high-volume email newsletters, A/B testing, and template design for large subscriber lists. iAgent focuses on client lifecycle SMS/email drips.',
  },
  {
    vendor: 'Twilio',
    note: 'Lower raw wholesale telecom costs per minute/SMS, but you must build, host, secure, and maintain your own CRM, dialer UI, AI, and A2P compliance.',
  },
];
