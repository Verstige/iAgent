import type { CarrierId, CoverageGoal } from '../types';

export interface AgeBandAnalytics {
  id: '18_29' | '30_39' | '40_49' | '50_54' | '55_59' | '60_64' | '65_74' | '75_plus';
  label: string;
  generation: string;
  midpointAge: number;
  ownershipPct: number; // LIMRA-aligned illustrative cohort ownership %
  needGapPct: number; // % reporting need for new/more coverage
  avgDebt: number; // Fed SCF aligned
  avgMortgage: number;
  hypertensionPct: number; // CDC surveillance aligned
  diabetesPct: number;
  heartDiseasePct: number;
  avgMonthlyBudget: number;
  avgFaceAmount: number;
  typicalGoal: CoverageGoal;
  leadCarrierId: CarrierId;
  backupCarrierId: CarrierId;
  priceBenchmark10k: string;
  priceBenchmark15k: string;
  keyInsight: string;
  discoveryOpener: string;
  topObjection: string;
  rebuttal: string;
}

export const RESEARCH_HEADLINES = [
  {
    id: 'need-gap',
    label: 'U.S. Need-Gap Adults',
    value: '102M',
    numeric: 102,
    suffix: 'M',
    sub: '40–42% need coverage or more',
    source: 'LIMRA Barometer',
    color: '#0a84ff',
  },
  {
    id: 'ownership',
    label: 'Adult Life Ownership',
    value: '51%',
    numeric: 51,
    suffix: '%',
    sub: 'Individual or workplace policy',
    source: 'LIMRA 2024–25',
    color: '#10b981',
  },
  {
    id: 'genx-gap',
    label: 'Avg Gen X Coverage Gap',
    value: '$225k',
    numeric: 225,
    suffix: 'k',
    sub: 'Peak ages 44–59 obligations',
    source: 'LIMRA Study',
    color: '#8b5cf6',
  },
  {
    id: 'burial',
    label: 'Median Burial w/ Vault',
    value: '$9,995',
    numeric: 9995,
    suffix: '',
    sub: '$12.5k–$19.5k+ all-in w/ plot',
    source: 'NFDA Study',
    color: '#f59e0b',
  },
];

export const FUNERAL_COST_TIERS = [
  {
    id: 'direct-cremation',
    label: 'Direct Cremation (No Service)',
    cost: 2250,
    range: '$1,000 – $3,500',
    note: 'Basic cremation only; excludes urn vault, niche, or memorial service.',
    color: '#38bdf8',
  },
  {
    id: 'cremation-viewing',
    label: 'Cremation w/ Viewing & Service',
    cost: 6280,
    range: 'NFDA Median',
    note: 'Includes ceremony, preparation, container & urn; excludes cemetery niche.',
    color: '#0a84ff',
  },
  {
    id: 'burial-no-vault',
    label: 'Traditional Burial (No Vault)',
    cost: 8300,
    range: 'NFDA Median',
    note: 'Services, viewing, embalming, hearse & metal casket.',
    color: '#818cf8',
  },
  {
    id: 'burial-vault',
    label: 'Traditional Burial w/ Vault',
    cost: 9995,
    range: 'NFDA Median',
    note: 'Most cemeteries require an outer burial vault — drives the $10k baseline.',
    color: '#f59e0b',
  },
  {
    id: 'all-in',
    label: 'All-In Burial + Plot & Headstone',
    cost: 16000,
    range: '$12,500 – $19,500+',
    note: 'Adds plot, opening/closing fee, marker, flowers & death certificates.',
    color: '#10b981',
  },
];

export const AGE_BAND_ANALYTICS: AgeBandAnalytics[] = [
  {
    id: '18_29',
    label: '18–29',
    generation: 'Gen Z / Young Adults',
    midpointAge: 24,
    ownershipPct: 40,
    needGapPct: 50,
    avgDebt: 38000,
    avgMortgage: 0,
    hypertensionPct: 11,
    diabetesPct: 2.5,
    heartDiseasePct: 0.8,
    avgMonthlyBudget: 55,
    avgFaceAmount: 250000,
    typicalGoal: 'fast_no_exam',
    leadCarrierId: 'instabrain',
    backupCarrierId: 'transamerica',
    priceBenchmark10k: '$10–$16/mo',
    priceBenchmark15k: '$14–$22/mo',
    keyInsight: 'Lowest lifetime rates & peak insurability. Ideal for instant-decision term (minutes) or starting an early tax-advantaged IUL for long-term compounding.',
    discoveryOpener: 'You’re at the youngest, healthiest age you’ll ever be — locking in protection or starting an IUL now costs pennies compared to waiting until 40.',
    topObjection: '“I’m young and single, I don’t need life insurance yet.”',
    rebuttal: 'Life insurance isn’t bought with money—it’s bought with health. Locking in your insurability now shields future family, co-signed loans, and retirement cash flow.',
  },
  {
    id: '30_39',
    label: '30–39',
    generation: 'Millennial / Young Family',
    midpointAge: 34,
    ownershipPct: 50,
    needGapPct: 52,
    avgDebt: 142000,
    avgMortgage: 278000,
    hypertensionPct: 19,
    diabetesPct: 5,
    heartDiseasePct: 1.5,
    avgMonthlyBudget: 78,
    avgFaceAmount: 400000,
    typicalGoal: 'mortgage_protection',
    leadCarrierId: 'americo',
    backupCarrierId: 'instabrain',
    priceBenchmark10k: '$14–$21/mo',
    priceBenchmark15k: '$19–$29/mo',
    keyInsight: 'Peak first-home buying, new kids & childcare obligation decade. High need-gap — 3 in 4 overestimate term cost by 3–5×.',
    discoveryOpener: 'Between your mortgage, career, and growing family, what happens to your household income if you’re no longer there to bring it home?',
    topObjection: '“I think it’s going to be way too expensive on our budget.”',
    rebuttal: 'Most families in their 30s guess 3–5× higher than actual rates. Let’s check an instant no-exam option built right inside your monthly comfort zone.',
  },
  {
    id: '40_49',
    label: '40–49',
    generation: 'Older Millennial / Gen X',
    midpointAge: 45,
    ownershipPct: 56,
    needGapPct: 48,
    avgDebt: 164000,
    avgMortgage: 245000,
    hypertensionPct: 48,
    diabetesPct: 11,
    heartDiseasePct: 3,
    avgMonthlyBudget: 95,
    avgFaceAmount: 300000,
    typicalGoal: 'mortgage_protection',
    leadCarrierId: 'americo',
    backupCarrierId: 'transamerica',
    priceBenchmark10k: '$20–$30/mo',
    priceBenchmark15k: '$28–$40/mo',
    keyInsight: 'Highest mortgage obligation years. Buyers underestimate term affordability — 3 in 4 overestimate cost.',
    discoveryOpener: 'If something happened tomorrow, would your family be able to stay in the house without cutting retirement savings?',
    topObjection: '“I already have life insurance through my job.”',
    rebuttal: 'Work policies usually end the day you change jobs and cover only 1–2× salary. Let’s build a portable layer you own.',
  },
  {
    id: '50_54',
    label: '50–54',
    generation: 'Gen X Core',
    midpointAge: 52,
    ownershipPct: 62,
    needGapPct: 45,
    avgDebt: 198000,
    avgMortgage: 220000,
    hypertensionPct: 54.5,
    diabetesPct: 15,
    heartDiseasePct: 5.5,
    avgMonthlyBudget: 110,
    avgFaceAmount: 200000,
    typicalGoal: 'mortgage_protection',
    leadCarrierId: 'americo',
    backupCarrierId: 'transamerica',
    priceBenchmark10k: '$24–$38/mo',
    priceBenchmark15k: '$35–$44/mo',
    keyInsight: 'Prime pivot window: mortgages are still active, yet age-locked Final Expense / Living Benefits rates are lowest before 55.',
    discoveryOpener: 'You’re in the sweet spot to lock in permanent rates in your early 50s while protecting the last stretch of your mortgage.',
    topObjection: '“I’ll wait until I’m closer to 60.”',
    rebuttal: 'Every year you wait permanently raises your age-locked rate by ~5–7%. Locking in now saves thousands over retirement.',
  },
  {
    id: '55_59',
    label: '55–59',
    generation: 'Late Gen X / Young Boomer',
    midpointAge: 57,
    ownershipPct: 65,
    needGapPct: 41,
    avgDebt: 198000,
    avgMortgage: 208600,
    hypertensionPct: 59,
    diabetesPct: 18,
    heartDiseasePct: 7.5,
    avgMonthlyBudget: 96,
    avgFaceAmount: 100000,
    typicalGoal: 'living_benefits',
    leadCarrierId: 'transamerica',
    backupCarrierId: 'mutual_of_omaha',
    priceBenchmark10k: '$29–$46/mo',
    priceBenchmark15k: '$42–$56/mo',
    keyInsight: '81.4% of ages 55–64 still carry debt ($208.6k avg mortgage among holders). Living Benefits & ROP + IUL shine here.',
    discoveryOpener: 'At 55+, a serious illness is statistically more common than passing early — let’s make sure your policy pays you while you’re living too.',
    topObjection: '“I’m focused on retirement savings right now.”',
    rebuttal: 'A single health event can drain a 401(k). Living benefits and cash-value policies protect your retirement nest egg.',
  },
  {
    id: '60_64',
    label: '60–64',
    generation: 'Baby Boomer',
    midpointAge: 62,
    ownershipPct: 68,
    needGapPct: 35,
    avgDebt: 132000,
    avgMortgage: 172000,
    hypertensionPct: 64,
    diabetesPct: 21,
    heartDiseasePct: 10.5,
    avgMonthlyBudget: 84,
    avgFaceAmount: 20000,
    typicalGoal: 'final_expense',
    leadCarrierId: 'mutual_of_omaha',
    backupCarrierId: 'americo',
    priceBenchmark10k: '$33–$53/mo',
    priceBenchmark15k: '$47–$63/mo',
    keyInsight: 'Pre-Medicare transition window. Focus shifts rapidly from income replacement to locked-in final expenses & debt payoff.',
    discoveryOpener: 'Before stepping into retirement income, let’s take final expenses completely off your family’s plate with a fixed rate that never climbs.',
    topObjection: '“I might get turned down because of blood pressure/meds.”',
    rebuttal: 'Controlled BP and common meds rarely block Day-1 coverage. We match your exact meds across 5 carriers right on this call.',
  },
  {
    id: '65_74',
    label: '65–74',
    generation: 'Retiree Boomer',
    midpointAge: 69,
    ownershipPct: 68,
    needGapPct: 31,
    avgDebt: 68000,
    avgMortgage: 125000,
    hypertensionPct: 71,
    diabetesPct: 24,
    heartDiseasePct: 16,
    avgMonthlyBudget: 88,
    avgFaceAmount: 15000,
    typicalGoal: 'final_expense',
    leadCarrierId: 'mutual_of_omaha',
    backupCarrierId: 'corebridge',
    priceBenchmark10k: '$53–$85/mo',
    priceBenchmark15k: '$78–$103/mo',
    keyInsight: 'Avg 2026 Social Security check is ~$2,071–$2,092/mo. Aligning draft dates to their exact deposit day drastically cuts NSF lapses.',
    discoveryOpener: 'With a traditional burial + plot running $12.5k–$19.5k, let’s fit a small monthly piece right after your Social Security deposit.',
    topObjection: '“My kids will just handle it.”',
    rebuttal: 'Funeral homes require payment within days, long before probate. A $10k–$15k benefit gives your kids cash immediately with zero GoFundMe stress.',
  },
  {
    id: '75_plus',
    label: '75+',
    generation: 'Senior / Legacy',
    midpointAge: 78,
    ownershipPct: 62,
    needGapPct: 28,
    avgDebt: 34000,
    avgMortgage: 75000,
    hypertensionPct: 74.5,
    diabetesPct: 25,
    heartDiseasePct: 22,
    avgMonthlyBudget: 108,
    avgFaceAmount: 10000,
    typicalGoal: 'final_expense',
    leadCarrierId: 'corebridge',
    backupCarrierId: 'mutual_of_omaha',
    priceBenchmark10k: '$88–$145+/mo',
    priceBenchmark15k: '$130–$210+/mo',
    keyInsight: 'High health complexity makes fast triage critical — check GI-everywhere triggers early. Corebridge GIWL caps at age 80 ($25k max).',
    discoveryOpener: 'Let’s check whether you qualify for Day-1 coverage first, and if not, lock in Guaranteed Acceptance so nothing is left unpaid.',
    topObjection: '“Is it too late at my age?”',
    rebuttal: 'Never too late — Guaranteed Issue options accept ages up to 80–85 with no medical exam and no health questions.',
  },
];

export const MARKET_SEGMENTS = [
  {
    title: 'Middle Market ($50k–$149k)',
    metric: '50M',
    sub: 'underinsured adults',
    detail: 'Largest single pool of life insurance need-gap buyers — most suffer from analysis paralysis & price myths.',
    color: '#0a84ff',
  },
  {
    title: 'Gender Ownership Gap',
    metric: '46–48%',
    sub: 'women vs 54–57% men',
    detail: 'Women report higher perceived need for protection yet lower individual policy ownership than men.',
    color: '#ec4899',
  },
  {
    title: 'Multicultural Need-Gap',
    metric: '50%+',
    sub: 'Black & Hispanic households',
    detail: 'Over half acknowledge needing more coverage — driven by lack of tailored outreach and affordability myths.',
    color: '#10b981',
  },
  {
    title: 'Price Perception Myth',
    metric: '75%',
    sub: 'overestimate term cost',
    detail: '3 in 4 Americans guess term life costs 3–5× higher than actual carrier rates. Always anchor real monthly quotes.',
    color: '#f59e0b',
  },
];

export const SSA_DRAFT_SCHEDULE = [
  {
    group: 'Pre-May 1997 / Concurrent SSI',
    date: '3rd of the Month',
    tip: 'Best draft date: 3rd (or next business day if weekend/holiday).',
  },
  {
    group: 'DOB Day 1st – 10th',
    date: '2nd Wednesday',
    tip: 'Set carrier Social Security billing option or draft on 2nd Wed.',
  },
  {
    group: 'DOB Day 11th – 20th',
    date: '3rd Wednesday',
    tip: 'Avoid 1st-of-month drafts — causes preventable NSF chargebacks.',
  },
  {
    group: 'DOB Day 21st – 31st',
    date: '4th Wednesday',
    tip: 'Never guess the day — verify exact bank deposit date on the call.',
  },
];

export function getSuggestedDraftDate(birthDay: number, isLegacySsi: boolean): string {
  if (isLegacySsi) return '3rd of each month';
  if (birthDay <= 10) return '2nd Wednesday of each month';
  if (birthDay <= 20) return '3rd Wednesday of each month';
  return '4th Wednesday of each month';
}
