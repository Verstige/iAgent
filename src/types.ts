export type CarrierId =
  | 'mutual_of_omaha'
  | 'americo'
  | 'transamerica'
  | 'corebridge'
  | 'instabrain';

export type DecisionStatus = 'ok' | 'depends' | 'decline';

export type CoverageGoal =
  | 'final_expense'
  | 'mortgage_protection'
  | 'level_term'
  | 'rop_term_iul'
  | 'living_benefits'
  | 'fast_no_exam'
  | 'iul_cash_value';

export type AppTab =
  | 'billing'
  | 'social'
  | 'workspace'
  | 'home'
  | 'walkthrough'
  | 'crm'
  | 'inbox'
  | 'chat'
  | 'ai_chat'
  | 'carriers'
  | 'business'
  | 'downline'
  | 'payments'
  | 'affiliates'
  | 'rankings'
  | 'leaderboard'
  | 'demographics'
  | 'onboarding'
  | 'education'
  | 'lookup'
  | 'tasks'
  | 'calendar'
  | 'campaigns'
  | 'funnels'
  | 'admin'
  | 'ai_outreach';

/** Every tab the shell can navigate to — used to validate history entries. */
export const APP_TABS = [
  'billing',
  'social',
  'workspace',
  'home',
  'walkthrough',
  'crm',
  'inbox',
  'chat',
  'ai_chat',
  'carriers',
  'business',
  'downline',
  'payments',
  'affiliates',
  'rankings',
  'leaderboard',
  'demographics',
  'onboarding',
  'education',
  'lookup',
  'tasks',
  'calendar',
  'campaigns',
  'funnels',
  'admin',
  'ai_outreach',
] as const satisfies readonly AppTab[];

/** Narrow an unknown value (history state, query param) to a real tab. */
export function isAppTab(value: unknown): value is AppTab {
  return typeof value === 'string' && (APP_TABS as readonly string[]).includes(value);
}

export type ThemeId = 'standard' | 'black' | 'white';

export type AppearanceMode = ThemeId | 'system' | 'light' | 'dark';

export type WalkthroughMode = 'agent' | 'diy';

export type DefaultPipelineStage =
  | 'new_lead'
  | 'ai_call_center'
  | 'quoted'
  | 'app_submitted'
  | 'pending_uw'
  | 'issued'
  | 'follow_up';

export type PipelineStage = DefaultPipelineStage | (string & {});

export interface PipelineColumn {
  id: PipelineStage;
  label: string;
  color: string;
  bg: string;
  isDefault?: boolean;
}

export type KanbanColumnScope = 'user' | 'agency';
export type KanbanColumnSource = 'user' | 'agency' | 'default';

export interface KanbanColumnsState {
  columns: PipelineColumn[];
  source: KanbanColumnSource;
  userColumns: PipelineColumn[] | null;
  agencyColumns: PipelineColumn[] | null;
  agencyKey?: string;
  agencyName: string;
  agencyUpdatedBy?: string;
  agencyUpdatedAt?: string | null;
  canManageAgency: boolean;
  defaults: PipelineColumn[];
}

export interface CarrierProfile {
  id: CarrierId;
  name: string;
  shortName: string;
  feProduct: string;
  giProduct?: string;
  termProduct?: string;
  founded: string;
  amBest: string;
  amBestNote?: string;
  accent: string;
  accentSoft: string;
  bestFor: string;
  why: string;
  pitch: string;
  naicNote?: string;
  drugListNote: string;
  fitScores: {
    finalExpense: number;
    mortgageProtection: number;
    term: number;
    iulCashValue: number;
    noExamSpeed: number;
    livingBenefits: number;
  };
  termLoaded: boolean;
}

export interface ConditionFollowUpOption {
  value: string;
  label: string;
  hint?: string;
}

export interface ConditionFollowUp {
  id: string;
  prompt: string;
  options: ConditionFollowUpOption[];
}

export interface CarrierRule {
  status: DecisionStatus;
  detail: string;
}

export interface HealthCondition {
  id: string;
  name: string;
  category:
    | 'Heart & Circulation'
    | 'Cancer & Blood'
    | 'Lungs & Respiratory'
    | 'Diabetes & Metabolic'
    | 'Kidney & Liver'
    | 'Neurological & Mental Health'
    | 'Immune & Autoimmune'
    | 'Lifestyle & Mobility'
    | 'GI & Other';
  alwaysGI?: boolean;
  rules: Record<'americo' | 'mutual_of_omaha' | 'corebridge' | 'transamerica', CarrierRule>;
  pivotTo: string;
  keywords?: string[];
  followUp?: ConditionFollowUp;
}

export interface MedicationEntry {
  name: string;
  category: string;
  conditionId?: string;
  moo: DecisionStatus;
  americo: DecisionStatus | 'unlisted';
  corebridge: DecisionStatus | 'unlisted';
  transamerica: DecisionStatus | 'unlisted';
  termFlag?: string;
  note?: string;
}

export interface TermKnockoutFlags {
  americoAnyYes: boolean;
  duiReckless5Yr: boolean;
  alcoholDrug10Yr: boolean;
  felony10Yr: boolean;
  highBpHospital5Yr: boolean;
  tableRatingAbove4: boolean;
  overBuildChart: boolean;
}

export type ExistingPolicyType = 'term' | 'whole_life' | 'group_work' | 'other';

export interface ExistingPolicyInfo {
  hasPolicy: boolean;
  type: ExistingPolicyType;
  monthlyPremium: number;
  coverageAmount: number;
  yearsRemaining?: number;
}

export interface VeteranProfile {
  enabled: boolean;
  serviceStatus: 'veteran' | 'transitioning' | 'reserve_guard' | 'military_family';
  branch: string;
  separationDate: string;
  existingCoverage: 'unknown' | 'none_confirmed' | 'SGLI' | 'VGLI' | 'VALife' | 'private' | 'multiple';
  existingCoverageAmount: string;
  monthlyPremium: string;
  serviceConnectedDisability: 'unknown' | 'yes' | 'no' | 'prefer_not_to_say';
  dependents: string;
  mortgageBalance: string;
  familyIncomeNeed: string;
  beneficiaryReviewed: boolean;
  benefitsReviewed: boolean;
  contactPermission: boolean;
  nextReviewDate: string;
}

export interface WalkthroughState {
  veteranProfile?: VeteranProfile;
  linkedClientId?: string;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  age: number;
  gender: 'female' | 'male' | 'other';
  state: string;
  tobacco: 'non_smoker' | 'smoker' | 'recent_quit';
  goal: CoverageGoal;
  coverageAmount: number;
  monthlyBudget: number;
  existingPolicy?: ExistingPolicyInfo;
  selectedConditions: string[];
  followUpAnswers: Record<string, string>;
  extraGIEverywhere: {
    pulmonaryFibrosis: boolean;
    mentalIncapacity: boolean;
    boneMarrowTransplant: boolean;
  };
  selectedMedications: string[];
  termFlags: TermKnockoutFlags;
  notes: string;
  mode: WalkthroughMode;
  step: number;
}

export interface CarrierEvaluation {
  carrierId: CarrierId;
  carrier: CarrierProfile;
  status: DecisionStatus;
  productTier: string;
  score: number;
  rank: number;
  headline: string;
  reasons: string[];
  warnings: string[];
  conditionHits: Array<{
    conditionName: string;
    status: DecisionStatus;
    detail: string;
  }>;
  medicationHits: Array<{
    medicationName: string;
    status: DecisionStatus;
    note: string;
  }>;
  termWarnings: string[];
  isGI: boolean;
}

export interface UnderwritingResult {
  pivotStep: 1 | 2 | 3 | 4 | 5;
  pivotLabel: string;
  pivotSummary: string;
  giTriggered: boolean;
  giTriggers: string[];
  primaryPick: CarrierEvaluation;
  backupPick?: CarrierEvaluation;
  fallbackPick?: CarrierEvaluation;
  evaluations: CarrierEvaluation[];
  termPivotSuggested: boolean;
  termPivotAdvice?: string;
  actionChecklist: string[];
}

export interface ActivityItem {
  id: string;
  type: 'note' | 'call' | 'sms' | 'email' | 'walkthrough' | 'stage' | 'policy' | 'task';
  text: string;
  timestamp: string;
}

export interface PolicyRecord {
  issuedPaidDate?: string;
  carrierId: CarrierId;
  productName: string;
  policyNumber: string;
  coverageAmount: number;
  monthlyPremium: number;
  draftDay: string;
  effectiveDate: string;
  submittedDate: string;
  status: 'quoting' | 'submitted' | 'pending_uw' | 'approved' | 'issued' | 'declined' | 'lapsed';
}

export interface ContractPacket {
  fullName: string;
  dob: string;
  age: string;
  gender: string;
  ssnLast4: string;
  phone: string;
  email: string;
  address: string;
  cityStateZip: string;
  heightWeight: string;
  tobaccoStatus: string;
  primaryBeneficiary: string;
  beneficiaryRelation: string;
  contingentBeneficiary: string;
  bankName: string;
  accountType: 'Checking' | 'Savings' | '';
  routingHint: string;
  draftDate: string;
  healthSummary: string;
  medicationsList: string;
  recommendedCarrier: string;
  recommendedProduct: string;
  coverageAmount: string;
  notes: string;
}

export type TeamRole = 'owner' | 'leader' | 'agent';

export type LifecycleStage =
  | 'applied'
  | 'approved'
  | 'onboarding'
  | 'contracting'
  | 'active'
  | 'paused';

export type LicensedStatus = 'licensed' | 'studying' | 'unlicensed';

export type ApplicationStatus =
  | 'new'
  | 'reviewing'
  | 'interview'
  | 'approved'
  | 'rejected'
  | 'converted';

export interface OnboardingProgress {
  checkedIds: string[];
  alreadyLicensed?: boolean;
  notes?: Record<string, string>;
  updatedAt?: string;
}

export interface AgentApplication {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  state: string;
  licensedStatus: LicensedStatus;
  npn: string;
  availability: 'full_time' | 'part_time';
  experience: string;
  referredBy: string;
  monthlyIncomeGoal: string;
  whyInsurance: string;
  status: ApplicationStatus;
  adminNotes: string;
  referredByLeaderId?: string;
  linkedUserId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExamAttempt {
  id: string;
  date: string;
  mode: 'practice' | 'timed' | 'weak_spots' | 'missed';
  category: string;
  totalQuestions: number;
  correctCount: number;
  scorePct: number;
  durationSec: number;
  missedIds: string[];
  byCategory: Record<string, { correct: number; total: number }>;
}

export type FlashcardMastery = 'learning' | 'almost' | 'mastered';

export interface StudyProgress {
  attempts: ExamAttempt[];
  mastery: Record<string, FlashcardMastery>;
  questionStats: Record<string, { seen: number; correct: number }>;
  passTargetPct: number;
}

export interface CarrierContact {
  id: string;
  carrierName: string;
  contactName: string;
  phone: string;
  email: string;
  notes?: string;
}

export interface CarrierContractEntry {
  approved?: boolean;
  eAppUrl?: string;
  effectiveDate?: string;
  notes?: string;
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  agencyName?: string;
  phone?: string;
  npn: string;
  role: TeamRole;
  compLevel: number; // e.g., 110, 95, 85 (%)
  uplineId?: string;
  inviteCode: string;
  active: boolean;
  joinedAt: string;
  isAdmin?: boolean;
  isLeader?: boolean;
  affiliateOnly?: boolean;
  onboardingCompleted?: boolean;
  onboardingCompletedAt?: string;
  onboardingProgress?: OnboardingProgress;
  licenseState?: string;
  licensedStatus?: LicensedStatus;
  lifecycleStage?: LifecycleStage;
  writingNumbers?: Record<string, string>;
  carrierConfig?: Record<string, CarrierContractEntry>;
  agencyLogo?: string;
  brandingLocked?: boolean;
  brandingLockedByUpline?: boolean;
  brandingLockedByName?: string;
  studyProgress?: StudyProgress;
  avatarData?: string;
  carrierContacts?: CarrierContact[];
  isDemo?: boolean;
}

export interface AgencySettingsConfig {
  monthlyTeamApGoal: number;
  annualTeamApGoal: number;
  monthlyAgentApGoal: number;
  startingCompLevel: number;
  maxCompLevel: number;
  compStep: number;
  advancePercent: number;
  advanceMonths: number;
  customNote: string;
  customGrid: Array<{
    level: number;
    title: string;
    track: 'starter' | 'producer_or_builder' | 'builder_only';
    producerIP?: number;
    builderIP?: number;
    builderLegs?: number;
    legMinIP?: number;
  }> | null;
  customBonusTiers: Array<{
    volumeIP: number;
    bonus: number;
    note?: string;
  }> | null;
  discordServerName?: string;
  discordInviteUrl?: string;
  discordPolicyWebhookUrl?: string;
  discordLeaderboardWebhookUrl?: string;
  discordAnnouncementsWebhookUrl?: string;
}

export const DEFAULT_AGENCY_SETTINGS: AgencySettingsConfig = {
  monthlyTeamApGoal: 50000,
  annualTeamApGoal: 600000,
  monthlyAgentApGoal: 10000,
  startingCompLevel: 80,
  maxCompLevel: 145,
  compStep: 5,
  advancePercent: 75,
  advanceMonths: 9,
  customNote: '',
  customGrid: null,
  customBonusTiers: null,
  discordServerName: '',
  discordInviteUrl: '',
  discordPolicyWebhookUrl: '',
  discordLeaderboardWebhookUrl: '',
  discordAnnouncementsWebhookUrl: '',
};

export interface CrmAiCallRecord {
  id: string;
  summary: string;
  sentiment: string;
  durationSec: number;
  nextAction?: string;
  transcript: { role: 'agent' | 'client'; text: string; ts?: string }[];
  createdAt: string;
}

export interface CrmClient {
  veteranProfile?: VeteranProfile;
  aiCalls?: CrmAiCallRecord[];
  caseRequirements?: { id: string; text: string; done: boolean }[];
  id: string;
  ownerId?: string; // TeamMember.id — auto-tracks producer & upline roll-up
  name: string;
  phone: string;
  email: string;
  state: string;
  city: string;
  address: string;
  dob: string;
  age: number;
  gender: 'female' | 'male' | 'other';
  tobacco: 'non_smoker' | 'smoker' | 'recent_quit';
  goal: CoverageGoal;
  stage: PipelineStage;
  source: string;
  tags: string[];
  coverageAmount: number;
  monthlyBudget: number;
  conditions: string[];
  followUpAnswers: Record<string, string>;
  medications: string[];
  recommendedCarrierId?: CarrierId;
  recommendedProduct?: string;
  backupCarrierId?: CarrierId;
  pivotStep?: 1 | 2 | 3 | 4 | 5;
  policy?: PolicyRecord;
  contract: Partial<ContractPacket>;
  notes: string;
  activity: ActivityItem[];
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
}

export interface CrmTask {
  id: string;
  title: string;
  clientId?: string;
  dueDate: string; // ISO YYYY-MM-DD
  dueTime?: string; // HH:mm
  priority: 'high' | 'medium' | 'low';
  category: 'call' | 'follow_up' | 'application' | 'uw_check' | 'draft_verify' | 'general';
  completed: boolean;
  notes?: string;
  createdAt: string;
}

export interface AgentSettings {
  agentName: string;
  agencyName: string;
  npn: string;
  phone: string;
  email: string;
  activeUserId: string;
  appearance: AppearanceMode;
  accentTheme?: string;
  defaultMode: WalkthroughMode;
  browserAlertsEnabled: boolean;
}

export interface ToastMessage {
  id: string;
  title: string;
  subtitle?: string;
  tone?: 'info' | 'success' | 'warning' | 'danger';
}
