import type { CarrierId, CarrierProfile, CoverageGoal, PipelineStage } from '../types';

export const CARRIERS: Record<CarrierId, CarrierProfile> = {
  mutual_of_omaha: {
    id: 'mutual_of_omaha',
    name: 'Mutual of Omaha',
    shortName: 'MoO',
    feProduct: 'Living Promise',
    giProduct: 'Guaranteed Advantage (GI)',
    termProduct: 'TLE / IULE',
    founded: '1909 · Omaha, NE',
    amBest: 'A+',
    amBestNote: 'Superior — highest rating in lineup',
    accent: '#0d9488',
    accentSoft: 'rgba(13, 148, 136, 0.14)',
    bestFor: 'Final expense, guaranteed issue, simplified term, IUL',
    why: 'Highest rating in our lineup (A+) and a name clients already trust.',
    pitch: "A household name that's been paying families for over 100 years.",
    drugListNote:
      "Red/yellow from Mutual of Omaha's published drug exclusion lists where listed; otherwise mapped from the condition treated.",
    fitScores: {
      finalExpense: 5,
      mortgageProtection: 3,
      term: 4,
      iulCashValue: 4,
      noExamSpeed: 3,
      livingBenefits: 4,
    },
    termLoaded: true,
  },
  americo: {
    id: 'americo',
    name: 'Americo',
    shortName: 'Americo',
    feProduct: 'Eagle Select',
    giProduct: 'Select 3 (Graded, ages 40–75)',
    termProduct: 'HMS / CBO',
    founded: '1946* · Kansas City, MO',
    amBest: 'A',
    amBestNote: 'Excellent (*Verify founding details on carrier site before presenting)',
    accent: '#ea580c',
    accentSoft: 'rgba(234, 88, 12, 0.14)',
    bestFor: 'Mortgage protection, return-of-premium (cash-back) term, Eagle final expense',
    why: 'ROP term pairs perfectly with a max-funded IUL. Eagle Premier gives smokers non-smoker rates for 3 years if they quit.',
    pitch: 'Protect the house, and get your premiums back if you outlive the term.',
    drugListNote:
      "Americo doesn't publish a drug list. Prescriptions are checked through third-party data, so results follow the condition treated (Eagle Select agent guide knockouts). Select 3 is the graded fallback, ages 40–75.",
    fitScores: {
      finalExpense: 4,
      mortgageProtection: 5,
      term: 4,
      iulCashValue: 3,
      noExamSpeed: 4,
      livingBenefits: 3,
    },
    termLoaded: true,
  },
  transamerica: {
    id: 'transamerica',
    name: 'Transamerica',
    shortName: 'Transamerica',
    feProduct: 'Transamerica FE',
    termProduct: 'Level Term / IUL',
    founded: '1928 (roots 1904) · part of Aegon',
    amBest: 'A',
    amBestNote: 'Excellent',
    accent: '#e11d48',
    accentSoft: 'rgba(225, 29, 72, 0.14)',
    bestFor: 'Level term, IUL, final expense with living benefits',
    why: 'Strong living-benefit riders (chronic, critical, terminal illness) and competitive term pricing.',
    pitch: "Coverage that helps you while you're living, not just after.",
    drugListNote:
      'Based on the condition the drug treats. Yellow usually means Select (immediate coverage) is OK while Premier is not.',
    fitScores: {
      finalExpense: 4,
      mortgageProtection: 3,
      term: 5,
      iulCashValue: 4,
      noExamSpeed: 4,
      livingBenefits: 5,
    },
    termLoaded: false,
  },
  corebridge: {
    id: 'corebridge',
    name: 'Corebridge',
    shortName: 'Corebridge',
    feProduct: 'SimpliNow Legacy',
    giProduct: 'GIWL (Ages 50–80, up to $25k)',
    termProduct: 'Quick Issue Term',
    founded: '2022 rebrand (American General, 1926)',
    amBest: 'A',
    amBestNote: 'Excellent · Formerly AIG Life & Retirement',
    accent: '#2563eb',
    accentSoft: 'rgba(37, 99, 235, 0.14)',
    bestFor: 'No-exam term (Quick Issue), guaranteed issue whole life, IUL',
    why: 'Fast no-exam underwriting. NAIC complaint index 0.53, better than the 1.0 industry average.',
    pitch: 'Big-company backing with a quick, no-exam approval.',
    naicNote: 'NAIC complaint index: 0.53 vs 1.0 industry avg',
    drugListNote:
      "Based on the condition the drug treats (SimpliNow rules). Corebridge's own drug list wasn't readable online; confirm in the agent portal.",
    fitScores: {
      finalExpense: 4,
      mortgageProtection: 3,
      term: 4,
      iulCashValue: 4,
      noExamSpeed: 5,
      livingBenefits: 4,
    },
    termLoaded: false,
  },
  instabrain: {
    id: 'instabrain',
    name: 'Instabrain',
    shortName: 'Instabrain',
    feProduct: 'Term Only (No FE)',
    termProduct: 'Instant-Decision Term',
    founded: 'Insurtech platform*',
    amBest: 'Issuing Carrier',
    amBestNote: 'Rated through its issuing carrier',
    accent: '#7c3aed',
    accentSoft: 'rgba(124, 58, 237, 0.14)',
    bestFor: 'Healthy, younger clients who want instant-decision term',
    why: 'Fully digital, no exam, decision in minutes. Close on the first call.',
    pitch: 'Get approved before we hang up.',
    drugListNote:
      'No published knockout drug list. Real-time underwriting moves declined term applicants to guaranteed issue. For drug-related declines, pivot to final expense carriers.',
    fitScores: {
      finalExpense: 1,
      mortgageProtection: 3,
      term: 4,
      iulCashValue: 1,
      noExamSpeed: 5,
      livingBenefits: 2,
    },
    termLoaded: false,
  },
};

export const CARRIER_ORDER: CarrierId[] = [
  'mutual_of_omaha',
  'americo',
  'transamerica',
  'corebridge',
  'instabrain',
];

export const GOAL_OPTIONS: Array<{
  id: CoverageGoal;
  label: string;
  shortLabel: string;
  description: string;
  clientDescription: string;
  defaultCoverage: number;
  icon: string;
  recommendedSummary: string;
}> = [
  {
    id: 'final_expense',
    label: 'Final Expense / Burial',
    shortLabel: 'Final Expense',
    description: 'Whole life burial & final bills (Mutual of Omaha first, Americo Eagle second)',
    clientDescription: 'Cover funeral expenses, medical bills, and leave peace of mind for loved ones.',
    defaultCoverage: 15000,
    icon: 'shield',
    recommendedSummary: 'Mutual of Omaha Living Promise, Americo Eagle Select backup',
  },
  {
    id: 'mortgage_protection',
    label: 'Mortgage Protection',
    shortLabel: 'Mortgage',
    description: 'Homeowner mortgage payoff protection (Americo HMS / CBO lead)',
    clientDescription: 'Help your family keep the house if something unexpected happens.',
    defaultCoverage: 250000,
    icon: 'home',
    recommendedSummary: 'Americo HMS / CBO instant decision term',
  },
  {
    id: 'rop_term_iul',
    label: 'Return of Premium + IUL',
    shortLabel: 'Cash-Back Term',
    description: 'Cash-back term paired with max-funded IUL (Americo lead)',
    clientDescription: 'Protect your family now and get your premiums back if you outlive the term.',
    defaultCoverage: 250000,
    icon: 'repeat',
    recommendedSummary: 'Americo ROP Term + IUL pairing',
  },
  {
    id: 'living_benefits',
    label: 'Living Benefits',
    shortLabel: 'Living Benefits',
    description: 'Chronic, critical, and terminal illness riders (Transamerica lead)',
    clientDescription: 'Access benefits while you are living if a serious illness strikes.',
    defaultCoverage: 100000,
    icon: 'heart-pulse',
    recommendedSummary: 'Transamerica living-benefit riders',
  },
  {
    id: 'level_term',
    label: 'Level Term Life',
    shortLabel: 'Term',
    description: 'Pure income replacement & competitive pricing (Transamerica / Corebridge)',
    clientDescription: 'Maximum affordable coverage for a set number of years.',
    defaultCoverage: 500000,
    icon: 'trending-up',
    recommendedSummary: 'Transamerica competitive level term',
  },
  {
    id: 'fast_no_exam',
    label: 'Fast No-Exam Term',
    shortLabel: 'No-Exam Fast',
    description: 'Close on the first call in minutes (Instabrain or Corebridge Quick Issue)',
    clientDescription: 'Simple digital application with no medical exam needed.',
    defaultCoverage: 250000,
    icon: 'zap',
    recommendedSummary: 'Instabrain or Corebridge Quick Issue',
  },
  {
    id: 'iul_cash_value',
    label: 'IUL / Cash Value',
    shortLabel: 'IUL / Cash Value',
    description: 'Tax-advantaged growth & lifelong protection (MoO, Transamerica, Corebridge)',
    clientDescription: 'Build flexible long-term cash value alongside permanent life insurance.',
    defaultCoverage: 150000,
    icon: 'landmark',
    recommendedSummary: 'Mutual of Omaha, Transamerica, or Corebridge IUL',
  },
];

export const CLIENT_ARCHETYPES: Array<{
  title: string;
  lead: string;
  goal: CoverageGoal;
  presetAge: number;
  presetCoverage: number;
  presetConditions: string[];
  badge: string;
}> = [
  {
    title: 'Senior, burial costs',
    lead: 'Mutual of Omaha (backup: Americo Eagle)',
    goal: 'final_expense',
    presetAge: 68,
    presetCoverage: 15000,
    presetConditions: [],
    badge: 'MoO #1',
  },
  {
    title: 'New homeowner',
    lead: 'Americo mortgage protection',
    goal: 'mortgage_protection',
    presetAge: 36,
    presetCoverage: 350000,
    presetConditions: [],
    badge: 'Americo',
  },
  {
    title: 'Wants premiums back',
    lead: 'Americo ROP term + IUL',
    goal: 'rop_term_iul',
    presetAge: 39,
    presetCoverage: 250000,
    presetConditions: [],
    badge: 'Cash-Back',
  },
  {
    title: 'Worried about illness',
    lead: 'Transamerica living benefits',
    goal: 'living_benefits',
    presetAge: 47,
    presetCoverage: 150000,
    presetConditions: [],
    badge: 'Living Ben.',
  },
  {
    title: 'Healthy, wants it fast',
    lead: 'Instabrain or Corebridge Quick Issue',
    goal: 'fast_no_exam',
    presetAge: 31,
    presetCoverage: 500000,
    presetConditions: [],
    badge: 'Minutes',
  },
  {
    title: 'Major health issues',
    lead: 'Guaranteed issue: Mutual of Omaha or Corebridge',
    goal: 'final_expense',
    presetAge: 71,
    presetCoverage: 10000,
    presetConditions: ['dialysis'],
    badge: 'GI Only',
  },
  {
    title: 'Building cash value',
    lead: 'IUL: Mutual of Omaha, Transamerica or Corebridge',
    goal: 'iul_cash_value',
    presetAge: 42,
    presetCoverage: 200000,
    presetConditions: [],
    badge: 'IUL',
  },
];

export const PIVOT_LADDER = [
  {
    step: 1 as const,
    title: 'Healthy',
    detail: 'Mutual of Omaha Living Promise Level or Corebridge SimpliNow Level. Best price.',
    carriers: 'MoO · Corebridge',
    color: '#059669',
  },
  {
    step: 2 as const,
    title: 'Heart, lung or diabetes history',
    detail: 'Americo Eagle Select 1 or 2 (Select 2 at best for smokers).',
    carriers: 'Americo Eagle',
    color: '#d97706',
  },
  {
    step: 3 as const,
    title: 'Recent or multiple conditions',
    detail: "Transamerica Select. Allows CHF, COPD, insulin diabetes with complications, Parkinson's, MS, Hep C, bipolar.",
    carriers: 'Transamerica Select',
    color: '#e11d48',
  },
  {
    step: 4 as const,
    title: 'Still declined',
    detail: 'Graded products (Living Promise Graded, Corebridge SimpliNow graded).',
    carriers: 'Graded Tier',
    color: '#7c3aed',
  },
  {
    step: 5 as const,
    title: 'Everything says no',
    detail: 'Guaranteed issue (Corebridge GIWL, Mutual of Omaha GI). 2-year graded benefit.',
    carriers: 'GI Whole Life',
    color: '#475569',
  },
];

export const QUICK_RULES = [
  { label: 'Final expense or seniors', answer: 'Mutual of Omaha first, Americo Eagle second.' },
  { label: 'Homeowner with a mortgage', answer: 'Americo.' },
  { label: 'Wants money back', answer: 'Americo ROP term + IUL.' },
  { label: 'Wants living benefits', answer: 'Transamerica.' },
  { label: 'No exam, fast', answer: 'Instabrain or Corebridge Quick Issue.' },
  { label: "Can't qualify anywhere", answer: 'Guaranteed issue at Mutual of Omaha or Corebridge.' },
];

export const GI_EVERYWHERE_LIST = [
  "Alzheimer's / dementia",
  'HIV / AIDS',
  'Organ or bone-marrow transplant',
  'Nursing home (currently)',
  'Dialysis / end-stage renal disease',
  'Cirrhosis / liver failure',
  'Pulmonary fibrosis',
  'Mental incapacity',
  'Oxygen in the last 12 months',
  'Wheelchair / scooter (current or last 12 mo)',
];

export const PIPELINE_STAGES: Array<{
  id: PipelineStage;
  label: string;
  color: string;
  bg: string;
}> = [
  { id: 'new_lead', label: 'New Lead', color: '#2563eb', bg: 'rgba(37,99,235,0.12)' },
  { id: 'ai_call_center', label: 'AI Call Center', color: '#8b5cf6', bg: 'rgba(139,92,246,0.14)' },
  { id: 'follow_up', label: 'Follow-Up', color: '#d97706', bg: 'rgba(217,119,6,0.12)' },
  { id: 'quoted', label: 'Quoted', color: '#7c3aed', bg: 'rgba(124,58,237,0.12)' },
  { id: 'app_submitted', label: 'App Submitted', color: '#0d9488', bg: 'rgba(13,148,136,0.12)' },
  { id: 'pending_uw', label: 'Pending UW', color: '#ea580c', bg: 'rgba(234,88,12,0.12)' },
  { id: 'issued', label: 'Issued / In Force', color: '#059669', bg: 'rgba(5,150,105,0.12)' },
];

export const US_STATES = [
  'AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME',
  'MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI',
  'SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY',
];
