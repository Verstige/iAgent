import { CARRIERS, CARRIER_ORDER, PIVOT_LADDER } from '../data/carriers';
import { CONDITION_MAP } from '../data/conditions';
import { MEDICATION_MAP } from '../data/medications';
import type {
  CarrierEvaluation,
  CarrierId,
  DecisionStatus,
  UnderwritingResult,
  WalkthroughState,
} from '../types';

function mergeStatus(a: DecisionStatus, b: DecisionStatus): DecisionStatus {
  if (a === 'decline' || b === 'decline') return 'decline';
  if (a === 'depends' || b === 'depends') return 'depends';
  return 'ok';
}

function goalScoreForCarrier(carrierId: CarrierId, goal: WalkthroughState['goal']): number {
  const fit = CARRIERS[carrierId].fitScores;
  switch (goal) {
    case 'final_expense':
      return fit.finalExpense * 14 + (carrierId === 'mutual_of_omaha' ? 12 : carrierId === 'americo' ? 7 : 0);
    case 'mortgage_protection':
      return (
        fit.mortgageProtection * 15 +
        (carrierId === 'americo' ? 16 : carrierId === 'corebridge' ? 6 : carrierId === 'instabrain' ? 4 : 0)
      );
    case 'rop_term_iul':
      return fit.mortgageProtection * 12 + fit.iulCashValue * 5 + (carrierId === 'americo' ? 18 : 0);
    case 'living_benefits':
      return fit.livingBenefits * 16 + (carrierId === 'transamerica' ? 15 : 0);
    case 'level_term':
      return fit.term * 16 + (carrierId === 'transamerica' ? 10 : carrierId === 'corebridge' ? 6 : 0);
    case 'fast_no_exam':
      return (
        fit.noExamSpeed * 16 +
        (carrierId === 'instabrain' ? 12 : carrierId === 'corebridge' ? 11 : 0)
      );
    case 'iul_cash_value':
      return fit.iulCashValue * 17 + (carrierId === 'mutual_of_omaha' ? 5 : carrierId === 'transamerica' ? 5 : carrierId === 'corebridge' ? 5 : 0);
  }
}

export function evaluateWalkthrough(state: WalkthroughState): UnderwritingResult {
  const isTermGoal =
    state.goal === 'mortgage_protection' ||
    state.goal === 'level_term' ||
    state.goal === 'rop_term_iul' ||
    state.goal === 'fast_no_exam';

  const giTriggers: string[] = [];

  if (state.extraGIEverywhere.pulmonaryFibrosis) giTriggers.push('Pulmonary fibrosis');
  if (state.extraGIEverywhere.mentalIncapacity) giTriggers.push('Mental incapacity');
  if (state.extraGIEverywhere.boneMarrowTransplant) giTriggers.push('Bone-marrow transplant');

  // Check selected conditions for GI-everywhere triggers (respecting smart follow-ups)
  for (const condId of state.selectedConditions) {
    const cond = CONDITION_MAP.get(condId);
    if (!cond) continue;
    const ans = state.followUpAnswers[condId];
    if (condId === 'oxygen_use' && ans === 'sleep_apnea_only') continue;
    if (condId === 'wheelchair' && ans === 'post_surgery_only') continue;
    if (cond.alwaysGI) giTriggers.push(cond.name);
  }

  // Check medications that map to GI-everywhere conditions
  const giMedTriggerNames: string[] = [];
  for (const medName of state.selectedMedications) {
    const med = MEDICATION_MAP.get(medName.toLowerCase());
    if (!med) continue;
    if (
      med.conditionId &&
      ['hiv_aids', 'alzheimers', 'dialysis', 'cirrhosis', 'organ_transplant'].includes(med.conditionId)
    ) {
      giMedTriggerNames.push(`${med.name} (${med.category})`);
    }
  }
  if (giMedTriggerNames.length > 0) {
    giTriggers.push(...giMedTriggerNames.slice(0, 3));
  }

  // Also check current_or_metastatic cancer follow-up note
  const activeMetastaticCancer =
    state.selectedConditions.includes('cancer') &&
    state.followUpAnswers['cancer'] === 'current_or_metastatic';

  const hasEliminatingMeds =
    state.selectedMedications.some((m) => m.toLowerCase() === 'eliquis' || m.toLowerCase() === 'xarelto');

  const evaluations: CarrierEvaluation[] = CARRIER_ORDER.map((carrierId) => {
    const carrier = CARRIERS[carrierId];
    let status: DecisionStatus = 'ok';
    const reasons: string[] = [];
    const warnings: string[] = [];
    const conditionHits: CarrierEvaluation['conditionHits'] = [];
    const medicationHits: CarrierEvaluation['medicationHits'] = [];
    const termWarnings: string[] = [];
    let isGI = false;
    let productTier = isTermGoal ? carrier.termProduct || carrier.feProduct : carrier.feProduct;
    let score = goalScoreForCarrier(carrierId, state.goal);

    // Goal-specific compatibility notes
    if (carrierId === 'instabrain') {
      if (state.goal === 'final_expense') {
        status = 'decline';
        score -= 80;
        warnings.push('Instabrain is instant-decision term only — not a final expense product.');
      } else if (state.goal === 'iul_cash_value') {
        status = 'decline';
        score -= 70;
        warnings.push('Instabrain does not offer IUL / cash value.');
      } else if (state.age > 65) {
        status = 'depends';
        score -= 22;
        warnings.push('Best suited for healthy, younger clients seeking instant-decision term.');
      }
      if (!isTermGoal && state.selectedConditions.length > 0) {
        warnings.push('No published knockout drug list; term declines pivot to final expense or GI.');
      }
    }

    // Evaluate condition rules for the 4 FE carriers (and feed context for Instabrain)
    if (carrierId !== 'instabrain') {
      const feKey = carrierId as 'americo' | 'mutual_of_omaha' | 'corebridge' | 'transamerica';

      for (const condId of state.selectedConditions) {
        const cond = CONDITION_MAP.get(condId);
        if (!cond) continue;
        let ruleStatus = cond.rules[feKey].status;
        let detail = cond.rules[feKey].detail;
        const ans = state.followUpAnswers[condId];

        // Refine status using smart follow-up answers from PDF rules
        if (condId === 'heart_attack') {
          if (ans === 'over_2yr') {
            if (feKey === 'mutual_of_omaha') {
              ruleStatus = 'ok';
              detail = 'Over 2 yrs ago — clears Mutual of Omaha 2-yr lookback.';
            } else if (feKey === 'corebridge') {
              ruleStatus = 'ok';
              detail = 'Over 2 yrs ago — clears Corebridge 6 mo / 24 mo lookback.';
            } else if (feKey === 'transamerica') {
              ruleStatus = 'ok';
              detail = 'Single event >12 mo — OK for Select / check Premier.';
            }
          } else if (ans === '12_to_24mo' && feKey === 'corebridge' && state.tobacco === 'non_smoker') {
            ruleStatus = 'ok';
            detail = 'Non-tobacco & >6 mo — verify in SimpliNow guide.';
          } else if (ans === 'multiple' && feKey === 'transamerica') {
            ruleStatus = 'depends';
            detail = 'Select: OK · Premier: declined (multiple heart attacks).';
          }
        }

        if (condId === 'stents_bypass') {
          if (ans === 'over_2yr') {
            if (feKey === 'mutual_of_omaha' || feKey === 'corebridge' || feKey === 'transamerica') {
              ruleStatus = 'ok';
              detail = 'Over 2 yrs ago — clears lookback window.';
            }
          } else if (ans === '12_to_24mo' && feKey === 'corebridge' && state.tobacco === 'non_smoker') {
            ruleStatus = 'ok';
            detail = 'Non-tobacco & >6 mo — confirm in guide.';
          }
        }

        if (condId === 'afib') {
          if (ans === 'acute_thinner' && feKey === 'corebridge') {
            ruleStatus = 'depends';
            detail = 'Acute on daily blood thinner: OK — confirm in guide.';
          } else if (ans === 'chronic' && feKey === 'corebridge') {
            ruleStatus = 'decline';
            detail = 'Chronic A-fib: Decline.';
          } else if (ans === 'over_2yr_no_meds' && feKey === 'mutual_of_omaha') {
            ruleStatus = 'ok';
            detail = 'No dx, treatment, or meds in last 2 yrs.';
          }
        }

        if (condId === 'cardiomyopathy' && ans === 'over_2yr' && feKey === 'mutual_of_omaha') {
          ruleStatus = 'ok';
          detail = 'Over 2 yrs ago — clears 2-yr lookback.';
        }

        if (condId === 'pacemaker' && ans === 'over_12mo' && feKey === 'transamerica') {
          ruleStatus = 'ok';
          detail = 'Over 12 mo — clears Premier/Select wait window.';
        }

        if (condId === 'stroke') {
          if (ans === 'over_5yr' && (feKey === 'mutual_of_omaha' || feKey === 'corebridge' || feKey === 'transamerica')) {
            ruleStatus = 'ok';
            detail = 'Over 5 yrs ago — clears lookback.';
          } else if (ans === '2_to_5yr' && (feKey === 'mutual_of_omaha' || feKey === 'corebridge')) {
            ruleStatus = 'ok';
            detail = 'Over 2 yrs ago — clears 2-yr lookback.';
          }
        }

        if (condId === 'tia') {
          if (ans === 'over_5yr' && (feKey === 'mutual_of_omaha' || feKey === 'corebridge' || feKey === 'transamerica')) {
            ruleStatus = 'ok';
            detail = 'Over 5 yrs ago — clears lookback.';
          } else if (ans === '2_to_5yr' && feKey === 'mutual_of_omaha') {
            ruleStatus = 'ok';
            detail = 'Over 2 yrs ago — clears 2-yr lookback.';
          } else if (ans === 'under_6mo_or_rec' && feKey === 'corebridge') {
            ruleStatus = 'decline';
            detail = 'Decline if last 6 mo or recurrent.';
          }
        }

        if (condId === 'angina_cad' && ans === 'over_2yr') {
          if (feKey === 'mutual_of_omaha' || feKey === 'corebridge') {
            ruleStatus = 'ok';
            detail = 'Over 2 yrs ago & no meds — verify diabetic status for Corebridge.';
          }
        }

        if (condId === 'cancer') {
          if (ans === 'basal_squamous' && feKey === 'transamerica') {
            ruleStatus = 'ok';
            detail = 'Basal/squamous skin cancer exempt.';
          } else if (ans === 'stage_0_1_recent' && feKey === 'corebridge') {
            ruleStatus = 'depends';
            detail = 'Level OK for stage 0/1 of breast, prostate, colorectal, thyroid & others.';
          } else if (ans === 'clear_2_to_4yr' && feKey === 'transamerica') {
            ruleStatus = 'depends';
            detail = 'Select OK (>2 yrs clear) · Premier requires 5 yrs.';
          } else if (ans === 'clear_over_4yr') {
            if (feKey === 'mutual_of_omaha') {
              ruleStatus = 'ok';
              detail = 'Clear 4+ yrs (single, non-metastatic).';
            } else if (feKey === 'transamerica') {
              ruleStatus = 'depends';
              detail = 'Select OK · Premier needs 5 yrs clear.';
            }
          } else if (ans === 'current_or_metastatic') {
            ruleStatus = 'decline';
            detail = 'Current / metastatic / recurrent / excluded cancer — declines standard FE.';
          }
        }

        if (condId === 'leukemia_lymphoma') {
          if (ans === 'lymphoma_remission' && feKey === 'americo') {
            ruleStatus = 'depends';
            detail = 'Lymphoma in remission: eligible to try Eagle Select.';
          } else if (ans === 'clear_over_4yr' && feKey === 'transamerica') {
            ruleStatus = 'depends';
            detail = 'Select OK (>4 yrs clear) · Premier declines.';
          } else if (ans === 'active_or_leukemia') {
            ruleStatus = 'decline';
            detail = 'Active leukemia/lymphoma declines.';
          }
        }

        if (condId === 'oxygen_use' && ans === 'sleep_apnea_only') {
          if (feKey === 'mutual_of_omaha' || feKey === 'corebridge') {
            ruleStatus = 'ok';
            detail = 'Sleep apnea excepted.';
          }
        }

        if (condId === 'wheelchair' && ans === 'post_surgery_only') {
          if (feKey === 'transamerica') {
            ruleStatus = 'ok';
            detail = 'Short post-surgery use excepted.';
          }
        }

        if (condId === 'asthma' && ans === 'mild_no_hosp' && feKey === 'mutual_of_omaha') {
          ruleStatus = 'ok';
          detail = 'No hospitalization or oxygen.';
        } else if (condId === 'asthma' && ans === 'hosp_or_o2' && feKey === 'mutual_of_omaha') {
          ruleStatus = 'decline';
          detail = 'Decline if ever hospitalized for asthma or on oxygen.';
        }

        if (condId === 'diabetes_insulin') {
          if (ans === 'dx_45_plus' && feKey === 'mutual_of_omaha') {
            ruleStatus = 'depends';
            detail = 'Possible if no complications (dx at 45+).';
          } else if (ans === 'dx_under_45' && feKey === 'mutual_of_omaha') {
            ruleStatus = 'decline';
            detail = 'Decline if diagnosed before age 45.';
          }
        }

        if (condId === 'bipolar_schizophrenia' && ans === 'schizophrenia' && feKey === 'americo') {
          ruleStatus = 'decline';
          detail = 'Schizophrenia: Decline (only Bipolar is Select 1/2).';
        }

        if (condId === 'depression_anxiety') {
          if (ans === 'none') {
            if (feKey === 'mutual_of_omaha' || feKey === 'corebridge') {
              ruleStatus = 'ok';
              detail = 'No psychiatric hospitalization.';
            }
          } else if (ans === 'hosp_24_36mo') {
            if (feKey === 'mutual_of_omaha') ruleStatus = 'ok';
            if (feKey === 'corebridge') ruleStatus = 'decline';
          } else if (ans === 'hosp_under_2yr') {
            if (feKey === 'mutual_of_omaha' || feKey === 'corebridge') ruleStatus = 'decline';
          }
        }

        if (condId === 'alcohol_drug') {
          if (ans === '2_to_5yr' || ans === '5_to_10yr' || ans === 'over_10yr') {
            if (feKey === 'mutual_of_omaha' || feKey === 'corebridge') {
              ruleStatus = 'ok';
              detail = 'Over 2 yrs ago — clears 2-yr FE lookback.';
            } else if (feKey === 'transamerica' && (ans === '5_to_10yr' || ans === 'over_10yr')) {
              ruleStatus = 'ok';
              detail = 'Over 5 yrs ago — clears Select & Premier.';
            }
          } else if (ans === 'under_2yr' && feKey === 'transamerica') {
            ruleStatus = 'decline';
            detail = 'Select declines last 2 yrs; Premier declines last 5 yrs.';
          }
        }

        if (condId === 'dui' && (ans === '2_to_5yr' || ans === 'over_5yr')) {
          if (feKey === 'mutual_of_omaha' || feKey === 'corebridge' || feKey === 'transamerica') {
            ruleStatus = 'ok';
            detail = 'Over 2 yrs ago — clears 2-yr FE lookback.';
          }
        }

        status = mergeStatus(status, ruleStatus);
        conditionHits.push({ conditionName: cond.name, status: ruleStatus, detail });
      }

      // Evaluate medications
      for (const medName of state.selectedMedications) {
        const med = MEDICATION_MAP.get(medName.toLowerCase());
        if (!med) continue;
        const medStatus =
          feKey === 'mutual_of_omaha'
            ? med.moo
            : feKey === 'americo'
            ? med.americo
            : feKey === 'corebridge'
            ? med.corebridge
            : med.transamerica;

        if (medStatus !== 'unlisted') {
          status = mergeStatus(status, medStatus);
          medicationHits.push({
            medicationName: med.name,
            status: medStatus,
            note: med.note || `Mapped to ${med.category}`,
          });
        }
      }
    } else {
      // Instabrain notes when conditions/meds are selected
      if (state.selectedConditions.length > 0 || state.selectedMedications.length > 0) {
        status = 'depends';
        score -= 18 * Math.min(3, state.selectedConditions.length + state.selectedMedications.length);
        warnings.push(
          'Instabrain has no published knockout list; real-time underwriting moves declined term applicants to GI.'
        );
      }
    }

    // Apply Mortgage Protection / Term-specific knockouts (p28)
    if (isTermGoal) {
      if (carrierId === 'americo') {
        if (state.termFlags.americoAnyYes || state.selectedConditions.length > 0) {
          termWarnings.push(
            'Americo HMS / CBO is 100% instant decision (accept or reject). Any "Yes" health answer = reject with no graded fallback inside term.'
          );
          if (state.termFlags.americoAnyYes) {
            status = 'decline';
            score -= 45;
          } else {
            score -= 14;
          }
        }
      }
      if (carrierId === 'mutual_of_omaha') {
        if (state.termFlags.duiReckless5Yr || (state.selectedConditions.includes('dui') && state.followUpAnswers['dui'] !== 'over_5yr')) {
          termWarnings.push('TLE/IULE Decline: DUI/DWI or reckless driving in last 5 yrs.');
          status = 'decline';
        }
        if (state.termFlags.alcoholDrug10Yr || (state.selectedConditions.includes('alcohol_drug') && state.followUpAnswers['alcohol_drug'] !== 'over_10yr')) {
          termWarnings.push('TLE/IULE Decline: Alcohol/drug use or treatment in last 10 yrs.');
          status = 'decline';
        }
        if (state.termFlags.felony10Yr) {
          termWarnings.push('TLE/IULE Decline: Felony in last 10 yrs.');
          status = 'decline';
        }
        if (state.termFlags.highBpHospital5Yr) {
          termWarnings.push('TLE/IULE Decline: Hospitalized for high blood pressure in last 5 yrs.');
          status = 'decline';
        }
        if (state.selectedConditions.includes('diabetes_complications')) {
          termWarnings.push('TLE/IULE Decline: Diabetes with any complication.');
          status = 'decline';
        }
        if (state.termFlags.tableRatingAbove4) {
          termWarnings.push('TLE/IULE Decline: Rating above Table 4.');
          status = 'decline';
        }
        if (state.termFlags.overBuildChart) {
          termWarnings.push('TLE/IULE Decline: Over the build chart.');
          status = 'decline';
        }
        if (hasEliminatingMeds) {
          termWarnings.push('TLE/IULE Decline: On Eliquis or Xarelto.');
          status = 'decline';
        }
      }
      if (carrierId === 'corebridge' || carrierId === 'transamerica' || carrierId === 'instabrain') {
        warnings.push('Term knockout list not loaded in training guide yet — confirm in agent guide.');
      }
    }

    // Tobacco / smoker nuance (p4, p12-15, p29)
    if (carrierId === 'americo' && state.tobacco === 'recent_quit') {
      reasons.push('Eagle Premier gives smokers non-smoker rates for 3 years if they quit.');
      score += 8;
    }
    if (carrierId === 'americo' && state.tobacco === 'smoker' && status !== 'decline') {
      warnings.push('Smoker caps Eagle Select at Select 2 at best on heart/lung/history hits.');
    }

    // Assign exact Product Tier & headline
    const hasConditionOrMed = conditionHits.length > 0 || medicationHits.length > 0;

    if (carrierId === 'mutual_of_omaha') {
      if (giTriggers.length > 0 || status === 'decline') {
        if (!isTermGoal) {
          productTier = 'Guaranteed Advantage (GI)';
          isGI = true;
        } else {
          productTier = 'TLE / IULE (Declined → Pivot FE/GI)';
        }
      } else if (status === 'depends') {
        productTier = isTermGoal ? 'TLE / IULE (Check UW)' : 'Living Promise Level / Graded';
      } else {
        productTier = isTermGoal ? 'TLE / IULE' : 'Living Promise Level';
      }
    } else if (carrierId === 'corebridge') {
      if (giTriggers.length > 0 || status === 'decline') {
        if (!isTermGoal) {
          productTier = 'GIWL (Ages 50–80, up to $25k)';
          isGI = true;
          if (state.age < 50 || state.age > 80) {
            warnings.push('Corebridge GIWL is ages 50–80 — consider Mutual of Omaha GI for older ages.');
            score -= 10;
          }
        } else {
          productTier = 'Quick Issue (Check / Pivot GI)';
        }
      } else if (status === 'depends') {
        productTier = isTermGoal ? 'Quick Issue (Verify Guide)' : 'SimpliNow Level / Graded';
      } else {
        productTier = isTermGoal ? 'Quick Issue Term' : 'SimpliNow Level';
      }
    } else if (carrierId === 'americo') {
      if (status === 'decline') {
        productTier = isTermGoal
          ? 'HMS / CBO (Rejected → Eagle Select)'
          : state.age >= 40 && state.age <= 75
          ? 'Eagle Select 3 (Graded Fallback, 40–75)'
          : 'Declined (Pivot GI)';
        if (!isTermGoal && state.age >= 40 && state.age <= 75) {
          warnings.push('Eagle Select 3 is the graded fallback (ages 40–75).');
        }
      } else if (status === 'depends') {
        if (isTermGoal) {
          productTier = 'HMS / CBO (Check Instant Qs)';
        } else if (
          state.selectedConditions.includes('diabetes_complications') ||
          state.tobacco === 'smoker'
        ) {
          productTier = 'Eagle Select 2';
        } else {
          productTier = 'Eagle Select 1 or 2';
        }
      } else {
        productTier = isTermGoal
          ? state.goal === 'rop_term_iul'
            ? 'ROP Cash-Back Term + IUL'
            : 'HMS / CBO Instant Decision'
          : state.tobacco === 'recent_quit'
          ? 'Eagle Premier (3-yr non-smoker)'
          : 'Eagle Select 1';
      }
    } else if (carrierId === 'transamerica') {
      if (status === 'decline') {
        productTier = isTermGoal ? 'Level Term (Pivot FE/GI)' : 'Declined (Pivot GI)';
      } else if (status === 'depends') {
        productTier = isTermGoal ? 'Level Term / Living Benefits' : 'Transamerica Select (Immediate)';
        if (!isTermGoal) {
          reasons.push('Select offers immediate coverage; Premier is stricter on recent conditions.');
        }
      } else {
        productTier = isTermGoal
          ? 'Level Term / Living Benefits'
          : hasConditionOrMed
          ? 'Transamerica Select'
          : 'Transamerica Premier / Select';
      }
    } else if (carrierId === 'instabrain') {
      productTier = 'Instant-Decision Term';
    }

    // Scoring adjustments by decision status
    if (status === 'ok') score += 35;
    else if (status === 'depends') score += 10;
    else score -= 45;

    // Transamerica Select advantage for CHF, A-fib, CKD, cardiomyopathy, MS, Parkinson's, Hep, multiple conditions (p12-16, p29)
    const transamericaPreferredConds = state.selectedConditions.filter((id) =>
      ['chf', 'cardiomyopathy', 'afib', 'ckd', 'hepatitis', 'parkinsons', 'ms', 'diabetes_complications', 'bipolar_schizophrenia'].includes(id)
    );
    if (!isTermGoal && carrierId === 'transamerica' && status !== 'decline') {
      if (transamericaPreferredConds.length > 0) score += 18 + (transamericaPreferredConds.length - 1) * 6;
      if (state.selectedConditions.length >= 2) score += 10;
    }

    // Slight bonus for Americo Eagle Select on single heart/lung/diabetes or DUI/alcohol history (p12-15, p29)
    if (!isTermGoal && carrierId === 'americo' && status !== 'decline') {
      if (state.selectedConditions.includes('icd')) score += 20;
      if (state.selectedConditions.includes('dui') || state.selectedConditions.includes('alcohol_drug')) score += 18;
    }

    // Slight bonus for Corebridge GIWL when GI everywhere is triggered and client is 50–80
    if (giTriggers.length > 0 && !isTermGoal) {
      if (carrierId === 'corebridge' && state.age >= 50 && state.age <= 80) score += 28;
      if (carrierId === 'mutual_of_omaha') score += state.age > 80 ? 32 : 24;
    }

    // Strengths/reasons from guide
    if (reasons.length === 0) {
      if (carrierId === 'mutual_of_omaha' && status !== 'decline') {
        reasons.push('Highest AM Best rating in lineup (A+ Superior) and trusted household name.');
      }
      if (carrierId === 'corebridge' && status !== 'decline') {
        reasons.push('NAIC complaint index 0.53 (better than 1.0 industry avg) & fast no-exam UW.');
      }
      if (carrierId === 'transamerica' && status !== 'decline') {
        reasons.push('Strong living-benefit riders (chronic, critical, terminal illness).');
      }
      if (carrierId === 'americo' && status !== 'decline') {
        reasons.push(
          isTermGoal
            ? 'Top mortgage protection & ROP cash-back term fit in lineup.'
            : 'Strong heart, lung, and diabetes flexibility through Eagle Select 1/2.'
        );
      }
      if (carrierId === 'instabrain' && status !== 'decline') {
        reasons.push('Fully digital, no exam, decision in minutes — close on the first call.');
      }
    }

    const headline =
      giTriggers.length > 0 && isGI
        ? 'Guaranteed Issue path — no exam, no health questions (2-yr graded).'
        : status === 'ok'
        ? 'Strong clear path based on current guide rules.'
        : status === 'depends'
        ? 'Possible approval — check exact timing/tier in agent guide.'
        : termWarnings.length > 0
        ? 'Term knockout flagged — pivot to FE or GI.'
        : 'Declined on standard underwriting.';

    return {
      carrierId,
      carrier,
      status: giTriggers.length > 0 && !isTermGoal && isGI ? 'depends' : status,
      productTier,
      score,
      rank: 0,
      headline,
      reasons,
      warnings,
      conditionHits,
      medicationHits,
      termWarnings,
      isGI,
    };
  });

  // Sort & rank
  evaluations.sort((a, b) => b.score - a.score);
  evaluations.forEach((ev, idx) => {
    ev.rank = idx + 1;
  });

  // Determine Pivot Ladder rung (p29)
  const feCarriers = evaluations.filter((e) => e.carrierId !== 'instabrain');
  const anyOk = feCarriers.some((e) => e.status === 'ok');
  const anyDependsNonGI = feCarriers.some((e) => e.status === 'depends' && !e.isGI);
  const americoEval = evaluations.find((e) => e.carrierId === 'americo');
  const transEval = evaluations.find((e) => e.carrierId === 'transamerica');
  const hasHeartLungDiabetes = state.selectedConditions.some((id) =>
    [
      'chf', 'heart_attack', 'stents_bypass', 'afib', 'cardiomyopathy', 'icd', 'pacemaker',
      'stroke', 'tia', 'angina_cad', 'copd', 'asthma', 'diabetes_insulin', 'diabetes_complications',
    ].includes(id)
  );

  const hasTransamericaAnchor = state.selectedConditions.some((id) =>
    ['chf', 'cardiomyopathy', 'afib', 'ckd', 'hepatitis', 'parkinsons', 'ms', 'diabetes_complications', 'bipolar_schizophrenia'].includes(id)
  );

  let pivotStep: 1 | 2 | 3 | 4 | 5 = 1;
  if (giTriggers.length > 0 || activeMetastaticCancer || (!anyOk && !anyDependsNonGI)) {
    pivotStep = 5;
  } else if (!anyOk && (hasTransamericaAnchor || state.selectedConditions.length >= 2) && transEval?.status === 'depends') {
    pivotStep = 3;
  } else if (!anyOk && transEval?.status === 'depends' && (!americoEval || americoEval.status === 'decline')) {
    pivotStep = 3;
  } else if (hasHeartLungDiabetes && !anyOk && americoEval?.status === 'depends') {
    pivotStep = 2;
  } else if (!anyOk && anyDependsNonGI) {
    pivotStep = 4;
  } else {
    pivotStep = 1;
  }

  const pivotInfo = PIVOT_LADDER[pivotStep - 1];

  // Primary / backup / fallback
  let primaryPick = evaluations[0];
  if (giTriggers.length > 0 && !isTermGoal) {
    primaryPick =
      evaluations.find((e) => e.carrierId === (state.age >= 50 && state.age <= 80 ? 'corebridge' : 'mutual_of_omaha')) ||
      evaluations[0];
  }
  const others = evaluations.filter((e) => e.carrierId !== primaryPick.carrierId);
  const backupPick = others.find((e) => e.status !== 'decline' || e.isGI) || others[0];
  const fallbackPick =
    others.find((e) => e.carrierId !== backupPick?.carrierId && (e.isGI || e.status !== 'decline')) ||
    others.find((e) => e.carrierId !== backupPick?.carrierId);

  const termPivotSuggested =
    isTermGoal &&
    (giTriggers.length > 0 ||
      feCarriers.some((e) => e.termWarnings.length > 0) ||
      state.termFlags.americoAnyYes);

  const termPivotAdvice = termPivotSuggested
    ? giTriggers.length > 0
      ? 'Health triggers rule out standard term & FE — pivot to Guaranteed Issue for funeral costs (Corebridge GIWL or Mutual of Omaha GI).'
      : 'When term declines, cover part of the mortgage with a level final expense policy: Americo Eagle Select → Transamerica Select. Still declined: guaranteed issue.'
    : undefined;

  // Build concise action checklist for the agent
  const actionChecklist: string[] = [];
  if (giTriggers.length > 0) {
    actionChecklist.push("Don't waste a standard app — go straight to Guaranteed Issue (2-yr graded benefit).");
    actionChecklist.push(
      state.age >= 50 && state.age <= 80
        ? 'Present Corebridge GIWL (ages 50–80, up to $25k) or Mutual of Omaha GI.'
        : 'Confirm Mutual of Omaha Guaranteed Advantage issue ages for this client.'
    );
  } else {
    actionChecklist.push(`Lead with ${primaryPick.carrier.name} (${primaryPick.productTier}).`);
    if (backupPick) {
      actionChecklist.push(`Keep ${backupPick.carrier.name} (${backupPick.productTier}) ready as backup.`);
    }
    if (state.selectedMedications.length > 0) {
      actionChecklist.push('Double-check exact dosages and fill dates in the carrier e-app Rx check.');
    }
    if (isTermGoal && (state.termFlags.americoAnyYes || hasEliminatingMeds)) {
      actionChecklist.push('Have the Final Expense pivot script ready before submitting term.');
    }
    if (state.tobacco === 'recent_quit') {
      actionChecklist.push('Highlight Americo Eagle Premier 3-year non-smoker rate perk.');
    }
  }
  actionChecklist.push('Confirm final eligibility in each carrier’s current agent guide before submitting.');

  return {
    pivotStep,
    pivotLabel: pivotInfo.title,
    pivotSummary: pivotInfo.detail,
    giTriggered: giTriggers.length > 0,
    giTriggers,
    primaryPick,
    backupPick,
    fallbackPick,
    evaluations,
    termPivotSuggested,
    termPivotAdvice,
    actionChecklist,
  };
}

export function createInitialWalkthrough(defaultMode: 'agent' | 'diy' = 'agent'): WalkthroughState {
  return {
    clientName: '',
    clientPhone: '',
    clientEmail: '',
    age: 58,
    gender: 'female',
    state: 'TX',
    tobacco: 'non_smoker',
    goal: 'final_expense',
    coverageAmount: 15000,
    monthlyBudget: 85,
    selectedConditions: [],
    followUpAnswers: {},
    extraGIEverywhere: {
      pulmonaryFibrosis: false,
      mentalIncapacity: false,
      boneMarrowTransplant: false,
    },
    selectedMedications: [],
    termFlags: {
      americoAnyYes: false,
      duiReckless5Yr: false,
      alcoholDrug10Yr: false,
      felony10Yr: false,
      highBpHospital5Yr: false,
      tableRatingAbove4: false,
      overBuildChart: false,
    },
    notes: '',
    mode: defaultMode,
    step: 0,
  };
}
