import { EMPTY_VETERAN_PROFILE } from './veterans';
import type { VeteranProfile } from '../types';
import type { CarrierId, CoverageGoal } from '../types';

export type ProfileSegment =
  | 'veterans'
  | 'young_adult'
  | '50s_focus'
  | 'final_expense'
  | 'term_mortgage'
  | 'complex_gi';

export interface ClientProfilePreset {
  veteranProfile?: VeteranProfile;
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  segment: ProfileSegment;
  recommendedCarrierId: CarrierId;
  ruleSummary: string;
  age: number;
  gender: 'female' | 'male' | 'other';
  state: string;
  tobacco: 'non_smoker' | 'smoker' | 'recent_quit';
  goal: CoverageGoal;
  coverageAmount: number;
  monthlyBudget: number;
  selectedConditions: string[];
  followUpAnswers?: Record<string, string>;
  selectedMedications?: string[];
  notes?: string;
  isCustom?: boolean;
}

export const PRELOADED_CLIENT_PROFILES: ClientProfilePreset[] = [
  ...([
    { id: 'veteran-transition', title: 'Veteran · Transition to civilian life', subtitle: 'Review existing SGLI/VGLI and family income goals after separation.', goal: 'level_term', age: 35, coverageAmount: 250000, monthlyBudget: 75, serviceStatus: 'transitioning' },
    { id: 'veteran-family', title: 'Veteran · Family & mortgage', subtitle: 'Review dependents, mortgage balance, beneficiaries, and current protection.', goal: 'mortgage_protection', age: 48, coverageAmount: 250000, monthlyBudget: 100, serviceStatus: 'veteran' },
    { id: 'veteran-legacy', title: 'Veteran · Final expense & legacy', subtitle: 'Review current VA/private coverage and any remaining family expenses.', goal: 'final_expense', age: 65, coverageAmount: 15000, monthlyBudget: 75, serviceStatus: 'veteran' },
  ] as const).map(p => ({
    ...p, badge: 'Veteran review', segment: 'veterans' as const,
    recommendedCarrierId: 'mutual_of_omaha' as const,
    ruleSummary: 'Review VA and existing private benefits first. Match private carriers using verified age, health, state, budget, and coverage needs.',
    gender: 'other' as const, state: 'TX', tobacco: 'non_smoker' as const,
    selectedConditions: [], veteranProfile: { ...EMPTY_VETERAN_PROFILE, serviceStatus: p.serviceStatus },
    notes: 'Veteran preset: example age, state, tobacco, coverage, and budget are starting inputs only. Verify every value with the client. No carrier or eligibility is determined by veteran status. Private agency; not affiliated with VA or the military.',
  })),

  {
    id: 'prof-54-fe',
    title: '50s Pre-Retiree · Burial',
    subtitle: 'Healthy mid-50s buyer locking in affordable lifelong coverage.',
    badge: '50s Popular',
    segment: '50s_focus',
    recommendedCarrierId: 'mutual_of_omaha',
    ruleSummary: 'Final expense or seniors → Mutual of Omaha first, Americo Eagle second.',
    age: 54,
    gender: 'female',
    state: 'TX',
    tobacco: 'non_smoker',
    goal: 'final_expense',
    coverageAmount: 15000,
    monthlyBudget: 62,
    selectedConditions: [],
    notes: 'Typical 50s non-smoker baseline — lock in level rate before next age band.',
  },
  {
    id: 'prof-58-heart',
    title: '58 · Managed Heart / BP',
    subtitle: 'Stable past heart event (>2 yrs) needing Day-1 coverage check.',
    badge: '50s Heart',
    segment: '50s_focus',
    recommendedCarrierId: 'americo',
    ruleSummary: 'Heart, lung or diabetes >2 yrs → Americo Eagle Select or MoO Level check.',
    age: 58,
    gender: 'male',
    state: 'FL',
    tobacco: 'non_smoker',
    goal: 'final_expense',
    coverageAmount: 12000,
    monthlyBudget: 74,
    selectedConditions: ['heart_attack'],
    followUpAnswers: { heart_attack: 'over_2yr' },
    notes: 'Verify last hospitalization date and exact stent/bypass medications.',
  },
  {
    id: 'prof-52-mortgage',
    title: '52 · Mortgage Protector',
    subtitle: 'Homeowner protecting remaining equity into retirement.',
    badge: 'Mortgage',
    segment: 'term_mortgage',
    recommendedCarrierId: 'americo',
    ruleSummary: 'Homeowner with a mortgage → Americo HMS / CBO instant decision.',
    age: 52,
    gender: 'male',
    state: 'NC',
    tobacco: 'non_smoker',
    goal: 'mortgage_protection',
    coverageAmount: 275000,
    monthlyBudget: 125,
    selectedConditions: [],
    notes: 'Confirm balance, mortgage term remaining, and any "Yes" instant-app Qs.',
  },
  {
    id: 'prof-56-living',
    title: '56 · Living Benefits Guard',
    subtitle: 'Focused on chronic, critical & terminal illness protection.',
    badge: 'Living Ben.',
    segment: '50s_focus',
    recommendedCarrierId: 'transamerica',
    ruleSummary: 'Wants living benefits → Transamerica riders (chronic, critical, terminal).',
    age: 56,
    gender: 'female',
    state: 'MD',
    tobacco: 'non_smoker',
    goal: 'living_benefits',
    coverageAmount: 100000,
    monthlyBudget: 96,
    selectedConditions: [],
    notes: 'Highlight cash acceleration while living for serious illness bills.',
  },
  {
    id: 'prof-55-smoker',
    title: '55 · Quitting Smoker',
    subtitle: 'Recently quit tobacco — prime for Americo 3-yr perk.',
    badge: '3-Yr Perk',
    segment: '50s_focus',
    recommendedCarrierId: 'americo',
    ruleSummary: 'Eagle Premier gives smokers non-smoker rates for 3 years if they quit.',
    age: 55,
    gender: 'male',
    state: 'OH',
    tobacco: 'recent_quit',
    goal: 'final_expense',
    coverageAmount: 15000,
    monthlyBudget: 86,
    selectedConditions: [],
    notes: 'Position 3-year quit window early to beat standard smoker rates.',
  },
  {
    id: 'prof-59-rop',
    title: '59 · Cash-Back ROP + IUL',
    subtitle: 'Wants premiums returned if they outlive term + cash growth.',
    badge: 'Cash-Back',
    segment: 'term_mortgage',
    recommendedCarrierId: 'americo',
    ruleSummary: 'Wants money back → Americo ROP term + max-funded IUL pairing.',
    age: 59,
    gender: 'female',
    state: 'GA',
    tobacco: 'non_smoker',
    goal: 'rop_term_iul',
    coverageAmount: 150000,
    monthlyBudget: 165,
    selectedConditions: [],
    notes: 'Compare pure term cost vs getting premiums refunded at end of term.',
  },
  {
    id: 'prof-66-senior',
    title: '66 · Classic Senior FE',
    subtitle: 'Retiree on fixed Social Security budget wanting burial peace.',
    badge: 'MoO #1',
    segment: 'final_expense',
    recommendedCarrierId: 'mutual_of_omaha',
    ruleSummary: 'Classic senior final expense → Mutual of Omaha Living Promise Level.',
    age: 66,
    gender: 'female',
    state: 'TX',
    tobacco: 'non_smoker',
    goal: 'final_expense',
    coverageAmount: 15000,
    monthlyBudget: 88,
    selectedConditions: [],
    notes: 'Align draft day with Social Security deposit date (1st, 3rd, or Wed).',
  },
  {
    id: 'prof-71-gi',
    title: '71 · Major Health / GI',
    subtitle: 'Auto-declines standard FE — route straight to Guaranteed Issue.',
    badge: 'GI Only',
    segment: 'complex_gi',
    recommendedCarrierId: 'corebridge',
    ruleSummary: "Can't qualify anywhere → Corebridge GIWL (50–80) or Mutual of Omaha GI.",
    age: 71,
    gender: 'male',
    state: 'PA',
    tobacco: 'non_smoker',
    goal: 'final_expense',
    coverageAmount: 10000,
    monthlyBudget: 112,
    selectedConditions: ['dialysis'],
    notes: 'Skip standard apps — present 2-yr graded GI upfront transparently.',
  },
  {
    id: 'prof-22-iul',
    title: '22 · Early Starter IUL',
    subtitle: 'Gen Z locking in lifetime insurability & tax-advantaged compounding.',
    badge: '18–29 IUL',
    segment: 'young_adult',
    recommendedCarrierId: 'transamerica',
    ruleSummary: 'Start young while healthy — lowest cost of insurance for long-term cash value.',
    age: 22,
    gender: 'female',
    state: 'TX',
    tobacco: 'non_smoker',
    goal: 'iul_cash_value',
    coverageAmount: 250000,
    monthlyBudget: 100,
    selectedConditions: [],
    notes: 'Highlight compound growth over 30–40 years + living benefits.',
  },
  {
    id: 'prof-27-fast-term',
    title: '27 · Healthy Fast Term',
    subtitle: 'Young adult wanting instant no-exam approval on the first call.',
    badge: 'Minutes',
    segment: 'young_adult',
    recommendedCarrierId: 'instabrain',
    ruleSummary: 'Healthy & fast → Instabrain or Corebridge Quick Issue instant decision.',
    age: 27,
    gender: 'male',
    state: 'FL',
    tobacco: 'non_smoker',
    goal: 'fast_no_exam',
    coverageAmount: 500000,
    monthlyBudget: 42,
    selectedConditions: [],
    notes: '100% digital close — protect co-signed loans & future insurability.',
  },
  {
    id: 'prof-32-family',
    title: '32 · Young Family Shield',
    subtitle: 'Parents with young kids protecting income & childcare.',
    badge: '30s Family',
    segment: 'young_adult',
    recommendedCarrierId: 'transamerica',
    ruleSummary: '3 in 4 overestimate term cost — anchor real monthly affordability + living benefits.',
    age: 32,
    gender: 'female',
    state: 'MD',
    tobacco: 'non_smoker',
    goal: 'level_term',
    coverageAmount: 500000,
    monthlyBudget: 54,
    selectedConditions: [],
    notes: 'Cover 10–15× household income + childcare replacement through college.',
  },
  {
    id: 'prof-36-first-home',
    title: '36 · First-Time Homeowner',
    subtitle: 'New mortgage buyer protecting equity & family residence.',
    badge: '30s Home',
    segment: 'term_mortgage',
    recommendedCarrierId: 'americo',
    ruleSummary: 'Homeowner with a mortgage → Americo HMS / CBO instant decision.',
    age: 36,
    gender: 'male',
    state: 'NC',
    tobacco: 'non_smoker',
    goal: 'mortgage_protection',
    coverageAmount: 350000,
    monthlyBudget: 72,
    selectedConditions: [],
    notes: 'Match term length to 30-yr mortgage; check Americo instant-app Qs.',
  },
  {
    id: 'prof-45-income',
    title: '45 · Peak Income Protector',
    subtitle: 'Mid-career earner replacing income & living-benefits cushion.',
    badge: '40s Term',
    segment: 'term_mortgage',
    recommendedCarrierId: 'transamerica',
    ruleSummary: 'Wants living benefits + high face → Transamerica Level Term / riders.',
    age: 45,
    gender: 'male',
    state: 'OH',
    tobacco: 'non_smoker',
    goal: 'living_benefits',
    coverageAmount: 300000,
    monthlyBudget: 95,
    selectedConditions: [],
    notes: 'Address critical/chronic illness protection before peak 50s health shift.',
  },
  {
    id: 'prof-49-diabetes',
    title: '49 · Controlled Diabetes FE',
    subtitle: 'Late-40s buyer on insulin/meds checking best Level/Select tier.',
    badge: 'Diabetes',
    segment: 'complex_gi',
    recommendedCarrierId: 'americo',
    ruleSummary: 'Diabetes history → verify diagnosis age (45+ MoO) & try Americo Eagle Select.',
    age: 49,
    gender: 'female',
    state: 'GA',
    tobacco: 'non_smoker',
    goal: 'final_expense',
    coverageAmount: 15000,
    monthlyBudget: 68,
    selectedConditions: ['diabetes_insulin'],
    followUpAnswers: { diabetes_insulin: 'dx_45_plus' },
    notes: 'Confirm diagnosis age and check neuropathy/retinopathy complications.',
  },
  {
    id: 'prof-62-pre-medicare',
    title: '62 · Pre-Medicare Burial',
    subtitle: 'Retiring soon, locking fixed whole-life rates before 65.',
    badge: '60s FE',
    segment: 'final_expense',
    recommendedCarrierId: 'mutual_of_omaha',
    ruleSummary: 'Pre-Medicare lock-in → Mutual of Omaha Living Promise Level first.',
    age: 62,
    gender: 'male',
    state: 'VA',
    tobacco: 'non_smoker',
    goal: 'final_expense',
    coverageAmount: 20000,
    monthlyBudget: 98,
    selectedConditions: [],
    notes: 'Lock before leaving workplace group coverage behind.',
  },
  {
    id: 'prof-78-senior-gi',
    title: '78 · Senior Guaranteed Issue',
    subtitle: 'Age 75+ needing simple burial safety net with no health Qs.',
    badge: '75+ GI',
    segment: 'complex_gi',
    recommendedCarrierId: 'mutual_of_omaha',
    ruleSummary: 'Near age 80+ GI limits → Corebridge GIWL (up to 80) or Mutual of Omaha GI.',
    age: 78,
    gender: 'female',
    state: 'PA',
    tobacco: 'non_smoker',
    goal: 'final_expense',
    coverageAmount: 10000,
    monthlyBudget: 128,
    selectedConditions: ['oxygen_use'],
    notes: 'Explain 2-yr graded death benefit clearly; align draft with Social Security.',
  },
];

export const PROFILE_SEGMENTS: Array<{ id: 'all' | ProfileSegment; label: string }> = [
  { id: 'all', label: 'All Profiles' },
  { id: 'veterans', label: 'Veterans & Military Families' },
  { id: 'young_adult', label: '18–39 Young Adult' },
  { id: '50s_focus', label: '50s Focus' },
  { id: 'final_expense', label: 'Final Expense' },
  { id: 'term_mortgage', label: 'Mortgage / Term' },
  { id: 'complex_gi', label: 'Complex / GI' },
];

const CUSTOM_PROFILES_KEY = 'iagent_custom_profiles_v1';

export function loadCustomProfiles(): ClientProfilePreset[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomProfiles(profiles: ClientProfilePreset[]): void {
  try {
    window.localStorage.setItem(CUSTOM_PROFILES_KEY, JSON.stringify(profiles));
  } catch {
    // Ignore storage quota errors
  }
}
