export interface CompRankTier {
  level: number; // 80..145 in 5% increments
  title: string;
  track: 'starter' | 'producer_or_builder' | 'builder_only';
  producerIP?: number; // Personal Production Issued Paid (monthly x2 consec months)
  builderIP?: number; // Total Hierarchy Issued Paid (monthly x2 consec months)
  builderLegs?: number; // Required direct/separate legs at $10k IP each
  legMinIP?: number;
}

export interface MonthlyBonusTier {
  volumeIP: number;
  bonus: number;
  note?: string;
}

export const COMPENSATION_GRID: CompRankTier[] = [
  { level: 80, title: 'Starting Contract', track: 'starter' },
  { level: 85, title: 'Producer / Junior Builder', track: 'producer_or_builder', producerIP: 10000, builderIP: 30000 },
  { level: 90, title: 'Senior Producer / Builder', track: 'producer_or_builder', producerIP: 15000, builderIP: 40000 },
  { level: 95, title: 'Team Builder', track: 'producer_or_builder', producerIP: 20000, builderIP: 50000 },
  { level: 100, title: 'Regional Builder', track: 'producer_or_builder', producerIP: 25000, builderIP: 75000 },
  { level: 105, title: 'Executive Builder', track: 'producer_or_builder', producerIP: 30000, builderIP: 100000 },
  { level: 110, title: 'Agency Manager', track: 'producer_or_builder', producerIP: 35000, builderIP: 125000 },
  { level: 115, title: 'Senior Agency Manager', track: 'producer_or_builder', producerIP: 40000, builderIP: 150000 },
  { level: 120, title: 'Agency Director', track: 'producer_or_builder', producerIP: 50000, builderIP: 200000 },
  { level: 125, title: 'Regional Director', track: 'builder_only', builderIP: 250000, builderLegs: 2, legMinIP: 10000 },
  { level: 130, title: 'Executive Director', track: 'builder_only', builderIP: 400000, builderLegs: 4, legMinIP: 10000 },
  { level: 135, title: 'Senior Director', track: 'builder_only', builderIP: 500000, builderLegs: 6, legMinIP: 10000 },
  { level: 140, title: 'Vice President', track: 'builder_only', builderIP: 750000, builderLegs: 8, legMinIP: 10000 },
  { level: 145, title: 'Board Member / Partner', track: 'builder_only', builderIP: 1000000, builderLegs: 10, legMinIP: 10000 },
];

export const MONTHLY_BONUS_TIERS: MonthlyBonusTier[] = [
  { volumeIP: 20000, bonus: 650 },
  { volumeIP: 30000, bonus: 1200 },
  { volumeIP: 40000, bonus: 1600 },
  { volumeIP: 50000, bonus: 2000 },
  { volumeIP: 75000, bonus: 4000 },
  { volumeIP: 100000, bonus: 8000 },
  { volumeIP: 125000, bonus: 10000 },
  { volumeIP: 150000, bonus: 10000, note: 'Verify current promo sheet with agency leadership' },
  { volumeIP: 200000, bonus: 20000 },
];

export const COMP_RULES = [
  {
    title: '2 Consecutive Months to Promote',
    detail: 'To qualify for a new contract level, hit the required production for two consecutive calendar months.',
  },
  {
    title: 'Maintain Every 2 Months',
    detail: 'To hold your current compensation level, achieve the required production minimally once every two months.',
  },
  {
    title: '5% Increments Only',
    detail: 'Contract level promotions move up strictly in 5% steps from the 80% starting contract up to 145%.',
  },
  {
    title: '$25k Personal Cap on Builder Track',
    detail: 'For builder contracts, up to $25,000 of personal production plus your total hierarchy counts toward promotion.',
  },
  {
    title: '50% Max Leg Rule',
    detail: 'If one direct leg accounts for more than 50% of your entire hierarchy’s production, you receive 50% credit for that leg.',
  },
  {
    title: 'Good Standing / Zero Debt',
    detail: 'No compensation increases are approved with any existing lead debt, carrier debt, or rolled balance.',
  },
];

export const FIVE_PILLARS = [
  {
    num: 1,
    title: 'Advances (75% · 9 Months)',
    summary: 'Receive a 75% (9-month) advance of your commission rate once the client pays their first premium.',
    example: '$100/mo × 12 = $1,200 AP → × 0.75 = $900 advance (at 100% comp level).',
    color: '#0a84ff',
  },
  {
    num: 2,
    title: 'Backends (25% · Months 10–12)',
    summary: 'The remaining 25% is paid out evenly during months 10, 11, and 12 as the policy stays active.',
    example: 'On $1,200 AP: $300 backend → $100 in month 10, $100 in month 11, $100 in month 12.',
    color: '#38bdf8',
  },
  {
    num: 3,
    title: 'Residuals (Month 13+)',
    summary: 'Ongoing monthly commission for permanent policies in force starting month 13 (typically 3%–8% of monthly premium).',
    example: 'Term policies usually do not pay residual income; permanent life builds compounding renewals.',
    color: '#10b981',
  },
  {
    num: 4,
    title: 'Monthly Producer Bonuses',
    summary: 'Calendar-month Issued Paid bonuses from $650 (at $20k IP) up to $20,000 (at $200k IP) on bonusable carriers.',
    example: 'Good standing required; agency may garnish lead/carrier debt or licensing balances from bonus payouts.',
    color: '#f59e0b',
  },
  {
    num: 5,
    title: 'Team Overrides (Spread)',
    summary: 'Managerial commission earned on the spread between your comp level and each downline agent’s comp level.',
    example: 'Paid as advances (75%), backends (25%), and renewals (e.g., 105% − 80% = 25% spread on that leg’s IP).',
    color: '#a855f7',
  },
];

export const OVERRIDE_BLUEPRINT_EXAMPLES = [
  {
    label: '2 Agents · $15k IP Each',
    youLevel: 90,
    teamCount: 2,
    totalIP: 30000,
    avgSpreadLabel: '5% each (2 legs at 85%)',
    estCommission: 1500,
    advance: 1125,
    backend: 375,
    note: 'Note: Illustrates spread math (90% − 85% = 5% override × $30k = $1,500; Blueprint slide lists $3,000 total example).',
  },
  {
    label: '8 Agents · $15k IP Each',
    youLevel: 105,
    teamCount: 8,
    totalIP: 120000,
    avgSpreadLabel: '22.5% avg spread (six 80%, two 90%)',
    estCommission: 27000,
    advance: 20250,
    backend: 6750,
    note: 'Building 2nd-level depth scales override income rapidly while maintaining 50% max leg balance.',
  },
];

export function getCurrentRank(compLevel: number): CompRankTier {
  const sorted = [...COMPENSATION_GRID].sort((a, b) => a.level - b.level);
  let matched = sorted[0];
  for (const tier of sorted) {
    if (compLevel >= tier.level) matched = tier;
  }
  return matched;
}

export function getNextRank(compLevel: number): CompRankTier | null {
  const next = COMPENSATION_GRID.find((tier) => tier.level > compLevel);
  return next || null;
}

export function getBonusProgress(monthlyIP: number): {
  unlocked: MonthlyBonusTier | null;
  next: MonthlyBonusTier | null;
  remainingToNext: number;
  progressPct: number;
} {
  let unlocked: MonthlyBonusTier | null = null;
  let next: MonthlyBonusTier | null = null;

  for (const tier of MONTHLY_BONUS_TIERS) {
    if (monthlyIP >= tier.volumeIP) {
      unlocked = tier;
    } else if (!next) {
      next = tier;
    }
  }

  const floor = unlocked ? unlocked.volumeIP : 0;
  const ceiling = next ? next.volumeIP : MONTHLY_BONUS_TIERS[MONTHLY_BONUS_TIERS.length - 1].volumeIP;
  const remainingToNext = next ? Math.max(0, next.volumeIP - monthlyIP) : 0;
  const progressPct = next
    ? Math.max(0, Math.min(100, ((monthlyIP - floor) / Math.max(1, ceiling - floor)) * 100))
    : 100;

  return { unlocked, next, remainingToNext, progressPct };
}

/**
 * Applies the Builder Track rules from the Compensation Grid slide:
 * - Up to $25,000 personal IP counts toward Builder promotion
 * - 50% Max Leg Rule: if any direct leg > 50% of total hierarchy IP, it receives 50% credit
 */
export function evaluateBuilderRule({
  personalIP,
  directLegIPs,
}: {
  personalIP: number;
  directLegIPs: Array<{ name: string; ip: number }>;
}) {
  const cappedPersonal = Math.min(25000, Math.max(0, personalIP));
  const rawLegsTotal = directLegIPs.reduce((s, l) => s + Math.max(0, l.ip), 0);
  const rawHierarchyTotal = rawLegsTotal + Math.max(0, personalIP);

  const legBreakdown = directLegIPs.map((leg) => {
    const sharePct = rawHierarchyTotal > 0 ? (leg.ip / rawHierarchyTotal) * 100 : 0;
    const exceeds50 = sharePct > 50 && rawHierarchyTotal > 0;
    const creditedIP = exceeds50 ? Math.round(leg.ip * 0.5) : leg.ip;
    return {
      ...leg,
      sharePct,
      exceeds50,
      creditedIP,
      qualifies10kLeg: leg.ip >= 10000,
    };
  });

  const qualifyingTotal = cappedPersonal + legBreakdown.reduce((s, l) => s + l.creditedIP, 0);
  const legsAt10k = legBreakdown.filter((l) => l.qualifies10kLeg).length;

  return {
    cappedPersonal,
    rawHierarchyTotal,
    qualifyingTotal,
    legsAt10k,
    legBreakdown,
  };
}
