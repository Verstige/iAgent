import type { VeteranProfile } from '../types';
export const EMPTY_VETERAN_PROFILE: VeteranProfile = {
  enabled: true, serviceStatus: 'veteran', branch: '', separationDate: '',
  existingCoverage: 'unknown', existingCoverageAmount: '', monthlyPremium: '',
  serviceConnectedDisability: 'unknown', dependents: '', mortgageBalance: '',
  familyIncomeNeed: '', beneficiaryReviewed: false, benefitsReviewed: false,
  contactPermission: false, nextReviewDate: '',
};
export const VETERAN_RESOURCES = [
  { title: 'VA life insurance options', url: 'https://www.va.gov/life-insurance/options-eligibility/' },
  { title: 'VGLI after separation', url: 'https://www.va.gov/life-insurance/options-eligibility/vgli/' },
  { title: 'VALife eligibility and waiting period', url: 'https://www.va.gov/life-insurance/options-eligibility/valife/' },
  { title: 'SGLI coverage and transition options', url: 'https://www.va.gov/life-insurance/options-eligibility/sgli/' },
];
export function veteranSummary(v: VeteranProfile) {
  return `Veteran coverage review · ${v.serviceStatus} · ${v.branch || 'Branch not recorded'}\nExisting coverage: ${v.existingCoverage}; amount: ${v.existingCoverageAmount || 'not confirmed'}; premium: ${v.monthlyPremium || 'not confirmed'}\nSeparation: ${v.separationDate || 'not confirmed'}\nFamily income need: ${v.familyIncomeNeed || 'not confirmed'}; mortgage: ${v.mortgageBalance || 'not confirmed'}\nBenefits reviewed: ${v.benefitsReviewed ? 'yes' : 'pending'}; beneficiaries reviewed: ${v.beneficiaryReviewed ? 'yes' : 'pending'}\nNext review: ${v.nextReviewDate || 'not scheduled'}`;
}
