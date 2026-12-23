export type ExamCategory =
  | 'General Life Concepts'
  | 'Policies & Riders'
  | 'Provisions & Options'
  | 'Underwriting & Law'
  | 'Beneficiaries & Taxes'
  | 'Sales & Ethics';

export interface ExamQuestion {
  id: string;
  category: ExamCategory;
  question: string;
  choices: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  source?: 'sample' | 'state_exam';
}

export const EXAM_CATEGORIES: ExamCategory[] = [
  'General Life Concepts',
  'Policies & Riders',
  'Provisions & Options',
  'Underwriting & Law',
  'Beneficiaries & Taxes',
  'Sales & Ethics',
];

/**
 * Starter concept bank so the Education tab works immediately.
 * Ready to replace/expand with your exact state exam question & answer list!
 */
export const EXAM_QUESTIONS: ExamQuestion[] = [
  {
    id: 'q-01',
    category: 'General Life Concepts',
    question: 'What is the primary purpose of life insurance?',
    choices: [
      'To maximize short-term stock market returns',
      'To protect beneficiaries against the financial loss caused by the insured’s death',
      'To replace a checking account for monthly bills',
      'To avoid paying federal income taxes on wages',
    ],
    correctIndex: 1,
    explanation: 'Life insurance transfers the risk of financial loss due to premature death from the individual/family to the insurer.',
    source: 'sample',
  },
  {
    id: 'q-02',
    category: 'General Life Concepts',
    question: 'When must insurable interest exist for a life insurance policy?',
    choices: [
      'Only at the time of death',
      'At the time of application only',
      'Continuously for the entire life of the policy',
      'Only when the policy builds cash value',
    ],
    correctIndex: 1,
    explanation: 'In life insurance, insurable interest only needs to exist at the time of application—not at the time of a claim.',
    source: 'sample',
  },
  {
    id: 'q-03',
    category: 'General Life Concepts',
    question: 'What distinguishes a pure risk from a speculative risk?',
    choices: [
      'Pure risk offers a chance of gain or loss',
      'Pure risk involves only the chance of loss or no loss—and is insurable',
      'Speculative risk is always covered by life insurance',
      'There is no difference between the two',
    ],
    correctIndex: 1,
    explanation: 'Only pure risks (chance of loss only, never gain) are insurable. Speculative risks like gambling or investing are not.',
    source: 'sample',
  },
  {
    id: 'q-04',
    category: 'Policies & Riders',
    question: 'Which life insurance policy provides pure death benefit protection for a set period with no cash value?',
    choices: [
      'Whole Life',
      'Indexed Universal Life',
      'Term Life',
      'Variable Universal Life',
    ],
    correctIndex: 2,
    explanation: 'Term life covers a specified term (e.g., 10, 20, 30 years) with no cash accumulation—making it the lowest-cost initial coverage.',
    source: 'sample',
  },
  {
    id: 'q-05',
    category: 'Policies & Riders',
    question: 'What does a Conversion Privilege in a term policy allow the policyowner to do?',
    choices: [
      'Cancel for a full refund at any age',
      'Convert the term policy to permanent coverage without proving insurability',
      'Double the death benefit after 5 years with no extra cost',
      'Switch the insured person to a spouse',
    ],
    correctIndex: 1,
    explanation: 'Conversion lets the policyowner move to a permanent policy without a medical exam or proof of insurability during the conversion window.',
    source: 'sample',
  },
  {
    id: 'q-06',
    category: 'Policies & Riders',
    question: 'In an Indexed Universal Life (IUL) policy, what is the purpose of the 0% floor?',
    choices: [
      'It guarantees zero policy fees forever',
      'It prevents negative index-linked crediting losses when the market drops',
      'It caps annual premiums at zero',
      'It eliminates the contestability period',
    ],
    correctIndex: 1,
    explanation: 'The 0% floor protects cash value from negative index performance, though normal policy charges/fees still apply.',
    source: 'sample',
  },
  {
    id: 'q-07',
    category: 'Policies & Riders',
    question: 'What does the Accelerated Death Benefit (Living Benefits) rider allow?',
    choices: [
      'Borrowing money from another policyholder',
      'Accessing a portion of the death benefit while living for qualifying chronic, critical, or terminal illness',
      'Skipping premium payments indefinitely without lapse',
      'Doubling the payout for natural causes',
    ],
    correctIndex: 1,
    explanation: 'Living benefit riders accelerate part of the death benefit early if the insured experiences a qualifying illness.',
    source: 'sample',
  },
  {
    id: 'q-08',
    category: 'Policies & Riders',
    question: 'Which rider pays an additional benefit (often 2× face amount) if death results directly from an accident?',
    choices: [
      'Waiver of Premium',
      'Guaranteed Insurability Rider',
      'Accidental Death Benefit (Double Indemnity)',
      'Payor Benefit Rider',
    ],
    correctIndex: 2,
    explanation: 'The Accidental Death Benefit (ADB) rider pays an extra benefit when the insured dies due to a covered accident.',
    source: 'sample',
  },
  {
    id: 'q-09',
    category: 'Provisions & Options',
    question: 'What does the Incontestability Clause generally prevent the insurer from doing after 2 years?',
    choices: [
      'Charging monthly premiums',
      'Voiding the policy due to misstatements in the application (excluding fraud/nonpayment)',
      'Paying the death benefit',
      'Requiring a beneficiary designation',
    ],
    correctIndex: 1,
    explanation: 'After the 2-year contestability period, the insurer generally cannot contest the policy for innocent misstatements.',
    source: 'sample',
  },
  {
    id: 'q-10',
    category: 'Provisions & Options',
    question: 'What happens during the Grace Period of a life insurance policy?',
    choices: [
      'Coverage immediately cancels on the due date',
      'The policy stays in force (typically 30–31 days) allowing overdue premium payment without lapse',
      'The insurer doubles the premium automatically',
      'The policy converts to Guaranteed Issue',
    ],
    correctIndex: 1,
    explanation: 'The grace period keeps coverage active for ~30–31 days after a missed due date; if death occurs, overdue premium is deducted.',
    source: 'sample',
  },
  {
    id: 'q-11',
    category: 'Provisions & Options',
    question: 'What does the Free-Look Period give a new policyowner?',
    choices: [
      'Free coverage for 10 years',
      'A limited window (commonly 10–30 days) after delivery to return the policy for a full refund',
      'Permission to change the insured’s age',
      'Guaranteed underwriting approval',
    ],
    correctIndex: 1,
    explanation: 'The Free-Look period lets policyowners review their issued policy and cancel for a full refund of premiums paid.',
    source: 'sample',
  },
  {
    id: 'q-12',
    category: 'Provisions & Options',
    question: 'If an insured’s age was misstated on the application and discovered at death, what does the insurer typically do?',
    choices: [
      'Void the policy and keep all premiums',
      'Adjust the death benefit to the amount the paid premiums would have purchased at the correct age',
      'Charge double to the beneficiary',
      'Delay payment for 10 years',
    ],
    correctIndex: 1,
    explanation: 'Under the Misstatement of Age clause, the benefit is adjusted rather than voiding the contract.',
    source: 'sample',
  },
  {
    id: 'q-13',
    category: 'Provisions & Options',
    question: 'What is the typical duration of the Suicide Clause in most states?',
    choices: [
      '30 days',
      '6 months',
      '2 years from policy issue',
      '10 years from policy issue',
    ],
    correctIndex: 2,
    explanation: 'If death by suicide occurs within the first 2 years, insurers generally return premiums paid rather than paying the full death benefit.',
    source: 'sample',
  },
  {
    id: 'q-14',
    category: 'Underwriting & Law',
    question: 'What is the primary role of the Medical Information Bureau (MIB)?',
    choices: [
      'Setting federal income tax rates',
      'Helping insurers detect undisclosed health risks and prior application impairments',
      'Approving agent state licenses',
      'Collecting monthly policy drafts',
    ],
    correctIndex: 1,
    explanation: 'MIB shares coded underwriting impairment records among member insurers to combat misrepresentation and fraud.',
    source: 'sample',
  },
  {
    id: 'q-15',
    category: 'Underwriting & Law',
    question: 'Which statement accurately describes a contract of adhesion?',
    choices: [
      'Both parties negotiate every sentence equally',
      'The insurer drafts the contract on a take-it-or-leave-it basis, so ambiguities favor the insured',
      'Only verbal promises are binding',
      'The policyowner writes the exclusions',
    ],
    correctIndex: 1,
    explanation: 'Because the insurer writes the contract alone, courts interpret ambiguous terms in favor of the insured.',
    source: 'sample',
  },
  {
    id: 'q-16',
    category: 'Underwriting & Law',
    question: 'Under the Fair Credit Reporting Act (FCRA), what must an insurer do before ordering a consumer investigative report?',
    choices: [
      'Nothing—permission is never required',
      'Notify the applicant in writing within the required window',
      'Cancel the applicant’s credit cards',
      'Publish results on a public website',
    ],
    correctIndex: 1,
    explanation: 'FCRA requires proper applicant disclosure/notification and gives applicants rights if adverse action occurs.',
    source: 'sample',
  },
  {
    id: 'q-17',
    category: 'Beneficiaries & Taxes',
    question: 'How are lump-sum life insurance death benefits generally treated for federal income tax purposes?',
    choices: [
      'Taxed as ordinary income to the beneficiary',
      'Generally received income-tax-free by the beneficiary',
      'Taxed at a flat 40% capital gains rate',
      'Taxed only if the policy was term life',
    ],
    correctIndex: 1,
    explanation: 'Life insurance death benefits paid to a named beneficiary are generally federal income-tax-free (interest earned on delayed payouts is taxable).',
    source: 'sample',
  },
  {
    id: 'q-18',
    category: 'Beneficiaries & Taxes',
    question: 'What rights does an Irrevocable Beneficiary have?',
    choices: [
      'None—the owner can remove them anytime',
      'A vested interest; their written consent is generally required to change the beneficiary or borrow cash value',
      'They must pay the premiums personally',
      'They automatically replace the agent',
    ],
    correctIndex: 1,
    explanation: 'Unlike a revocable beneficiary, an irrevocable beneficiary holds a vested interest requiring written consent for key policy changes.',
    source: 'sample',
  },
  {
    id: 'q-19',
    category: 'Sales & Ethics',
    question: 'What is "twisting" in insurance sales?',
    choices: [
      'Offering a client multiple coverage options',
      'Using misrepresentation or incomplete comparisons to induce a client to drop an existing policy for a new one',
      'Selling a policy over Zoom',
      'Recommending a Guaranteed Issue plan when standard is declined',
    ],
    correctIndex: 1,
    explanation: 'Twisting is an illegal unfair trade practice that misleads a client into replacing an existing policy to their detriment.',
    source: 'sample',
  },
  {
    id: 'q-20',
    category: 'Sales & Ethics',
    question: 'What is "rebating"?',
    choices: [
      'Helping a client compare carrier rates',
      'Offering a kickback, part of the commission, or valuable inducement not stated in the policy to buy coverage',
      'Explaining a 2-year graded benefit',
      'Sending a policy confirmation text after approval',
    ],
    correctIndex: 1,
    explanation: 'Rebating (giving undisclosed money/gifts to induce a sale) is prohibited in most states as an unfair trade practice.',
    source: 'sample',
  },
];
