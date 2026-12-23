import type { CarrierId, CoverageGoal } from '../types';

export interface CarrierPlanLimits {
  minFace: number;
  maxFace: number;
  minMonthlyFloor: number;
  maxMonthlySlider: number;
  minAge: number;
  maxAge: number;
  label: string;
  disclaimer: string;
}

export interface QuoteEstimate {
  monthlyPremium: number;
  annualPremium: number;
  estimatedCoverage: number;
  ratePerThousandMonthly: number;
  minRequiredMonthly: number;
  optimalCoverageTarget: number;
  limits: CarrierPlanLimits;
  fitStatus: 'below_min' | 'meets_min' | 'optimal' | 'above_max';
  fitLabel: string;
  fitDetail: string;
  coverageStepPct: number; // 0..100 across min..max
}

export function isTermProduct(goal: CoverageGoal): boolean {
  return (
    goal === 'mortgage_protection' ||
    goal === 'level_term' ||
    goal === 'rop_term_iul' ||
    goal === 'fast_no_exam' ||
    goal === 'living_benefits'
  );
}

/**
 * Planning-level product minimums/maximums aligned with typical simplified-issue
 * and final expense guidelines (verify exact state/carrier limits in e-app).
 */
export function getPlanLimits(
  carrierId: CarrierId,
  goal: CoverageGoal,
  isGI: boolean
): CarrierPlanLimits {
  if (isGI) {
    const isCorebridge = carrierId === 'corebridge';
    return {
      minFace: 5000,
      maxFace: isCorebridge ? 25000 : 25000,
      minMonthlyFloor: 28,
      maxMonthlySlider: 300,
      minAge: isCorebridge ? 50 : 45,
      maxAge: isCorebridge ? 80 : 85,
      label: isCorebridge ? 'Guaranteed Issue WL (50–80)' : 'Guaranteed Advantage GI',
      disclaimer:
        'Illustrative planning estimate — confirm exact rate and graded rules in the carrier e-app.',
    };
  }

  if (isTermProduct(goal)) {
    const isRop = goal === 'rop_term_iul';
    return {
      minFace: 50000,
      maxFace: 1000000,
      minMonthlyFloor: isRop ? 45 : 30,
      maxMonthlySlider: 600,
      minAge: 18,
      maxAge: isRop ? 65 : 70,
      label: isRop ? 'ROP Term + IUL Planning Range' : 'Simplified Term Planning Range',
      disclaimer:
        'Illustrative planning estimate — actual term premium depends on exact DOB, term length, and build.',
    };
  }

  if (goal === 'iul_cash_value') {
    return {
      minFace: 50000,
      maxFace: 500000,
      minMonthlyFloor: 75,
      maxMonthlySlider: 750,
      minAge: 18,
      maxAge: 70,
      label: 'IUL / Cash Value Range',
      disclaimer:
        'Illustrative planning estimate — run an official carrier illustration for exact cash-value projections.',
    };
  }

  // Final Expense / Whole Life
  return {
    minFace: 5000,
    maxFace: carrierId === 'americo' ? 35000 : 40000,
    minMonthlyFloor: 25,
    maxMonthlySlider: 350,
    minAge: 40,
    maxAge: 85,
    label: 'Final Expense Whole Life',
    disclaimer:
      'Illustrative planning estimate (not a carrier rate sheet) — verify exact quote in e-app.',
  };
}

/**
 * Estimates illustrative monthly cost per $1,000 of face amount so agents can
 * adjust monthly premium in real time and immediately see coverage vs minimums.
 */
export function estimateMonthlyRatePer1k({
  age,
  gender,
  tobacco,
  goal,
  pivotStep,
  isGI,
}: {
  age: number;
  gender: 'female' | 'male' | 'other';
  tobacco: 'non_smoker' | 'smoker' | 'recent_quit';
  goal: CoverageGoal;
  pivotStep: 1 | 2 | 3 | 4 | 5;
  isGI: boolean;
}): number {
  const clampedAge = Math.max(18, Math.min(85, age || 55));

  if (isTermProduct(goal)) {
    // Base 20-yr simplified term planning factor per $1k/month
    let rate = 0.19 * Math.pow(1.068, Math.max(0, clampedAge - 30));
    if (goal === 'rop_term_iul') rate *= 1.85;
    if (goal === 'living_benefits') rate *= 1.18;
    if (gender === 'male') rate *= 1.14;
    if (tobacco === 'smoker') rate *= 1.9;
    else if (tobacco === 'recent_quit') rate *= 1.25;
    if (pivotStep === 2) rate *= 1.25;
    else if (pivotStep >= 3) rate *= 1.55;
    return Math.max(0.14, rate);
  }

  if (goal === 'iul_cash_value') {
    let rate = 0.68 * Math.pow(1.045, Math.max(0, clampedAge - 30));
    if (gender === 'male') rate *= 1.09;
    if (tobacco === 'smoker') rate *= 1.38;
    return Math.max(0.55, rate);
  }

  // Final Expense / Whole Life / GI
  let rate = 2.65 * Math.pow(1.052, Math.max(0, clampedAge - 45));
  if (gender === 'male') rate *= 1.17;
  if (tobacco === 'smoker') rate *= 1.36;
  else if (tobacco === 'recent_quit') rate *= 1.08;

  if (isGI || pivotStep === 5) rate *= 1.38;
  else if (pivotStep === 4) rate *= 1.28;
  else if (pivotStep === 3) rate *= 1.16;
  else if (pivotStep === 2) rate *= 1.09;

  return Math.max(2.1, rate);
}

function roundCoverage(val: number, isTermOrIul: boolean): number {
  const step = isTermOrIul ? 5000 : 1000;
  return Math.max(0, Math.round(val / step) * step);
}

export function computeLiveQuote({
  carrierId,
  age,
  gender,
  tobacco,
  goal,
  pivotStep,
  isGI,
  monthlyPremium,
}: {
  carrierId: CarrierId;
  age: number;
  gender: 'female' | 'male' | 'other';
  tobacco: 'non_smoker' | 'smoker' | 'recent_quit';
  goal: CoverageGoal;
  pivotStep: 1 | 2 | 3 | 4 | 5;
  isGI: boolean;
  monthlyPremium: number;
}): QuoteEstimate {
  const limits = getPlanLimits(carrierId, goal, isGI);
  const termLike = isTermProduct(goal) || goal === 'iul_cash_value';
  const ratePerThousandMonthly = estimateMonthlyRatePer1k({
    age,
    gender,
    tobacco,
    goal,
    pivotStep,
    isGI,
  });

  const minFaceMonthly = Math.ceil((limits.minFace / 1000) * ratePerThousandMonthly);
  const minRequiredMonthly = Math.max(limits.minMonthlyFloor, minFaceMonthly);

  const safeMonthly = Math.max(10, Math.round(monthlyPremium));
  const annualPremium = safeMonthly * 12;
  const rawCoverage = (safeMonthly / ratePerThousandMonthly) * 1000;
  const estimatedCoverage = roundCoverage(rawCoverage, termLike);

  const optimalCoverageTarget = isGI
    ? 12000
    : termLike
    ? goal === 'iul_cash_value'
      ? 150000
      : 250000
    : 15000;

  let fitStatus: QuoteEstimate['fitStatus'] = 'meets_min';
  let fitLabel = 'Meets Minimum';
  let fitDetail = `Above ${limits.label} minimum ($${minRequiredMonthly}/mo).`;

  if (safeMonthly < minRequiredMonthly) {
    fitStatus = 'below_min';
    fitLabel = 'Below Minimum';
    fitDetail = `Raise to at least $${minRequiredMonthly}/mo to meet the ${formatFaceShort(limits.minFace)} minimum.`;
  } else if (estimatedCoverage > limits.maxFace) {
    fitStatus = 'above_max';
    fitLabel = 'Over Max Cap';
    fitDetail = `Capped at ${formatFaceShort(limits.maxFace)} face max on this product (excess needs stacking/pivot).`;
  } else if (estimatedCoverage >= optimalCoverageTarget * 0.85) {
    fitStatus = 'optimal';
    fitLabel = 'Optimal Fit';
    fitDetail = `Strong balance of protection (${formatFaceShort(estimatedCoverage)}) and affordable monthly draft.`;
  } else {
    fitStatus = 'meets_min';
    fitLabel = 'Meets Minimum';
    fitDetail = `Qualifies above the ${formatFaceShort(limits.minFace)} minimum — bump budget for extra cushion.`;
  }

  const coverageStepPct = Math.max(
    0,
    Math.min(100, ((estimatedCoverage - limits.minFace) / Math.max(1, limits.maxFace - limits.minFace)) * 100)
  );

  return {
    monthlyPremium: safeMonthly,
    annualPremium,
    estimatedCoverage: Math.min(limits.maxFace, estimatedCoverage),
    ratePerThousandMonthly,
    minRequiredMonthly,
    optimalCoverageTarget,
    limits,
    fitStatus,
    fitLabel,
    fitDetail,
    coverageStepPct,
  };
}

export function suggestMonthlyForCoverage({
  carrierId,
  age,
  gender,
  tobacco,
  goal,
  pivotStep,
  isGI,
  coverageAmount,
}: {
  carrierId: CarrierId;
  age: number;
  gender: 'female' | 'male' | 'other';
  tobacco: 'non_smoker' | 'smoker' | 'recent_quit';
  goal: CoverageGoal;
  pivotStep: 1 | 2 | 3 | 4 | 5;
  isGI: boolean;
  coverageAmount: number;
}): number {
  const limits = getPlanLimits(carrierId, goal, isGI);
  const rate = estimateMonthlyRatePer1k({ age, gender, tobacco, goal, pivotStep, isGI });
  const targetFace = Math.max(limits.minFace, Math.min(limits.maxFace, coverageAmount));
  return Math.max(limits.minMonthlyFloor, Math.round((targetFace / 1000) * rate));
}

function formatFaceShort(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1000) return `$${Math.round(n / 1000)}k`;
  return `$${n}`;
}
