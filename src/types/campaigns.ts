export type CampaignVisibility = 'private' | 'agency';

export type AutomationTriggerType =
  | 'kanban_transition'
  | 'new_lead'
  | 'appointment_booked'
  | 'policy_issued'
  | 'tag_added'
  | 'no_reply_timeout';

export type AutomationActionType =
  | 'send_sms'
  | 'send_email'
  | 'ai_voice_call'
  | 'add_tag'
  | 'remove_tag'
  | 'move_stage'
  | 'create_task'
  | 'notify_user'
  | 'wait_delay'
  | 'enroll_drip';

export interface CampaignStep {
  id?: string;
  day: number;
  channel: 'call' | 'sms' | 'email' | 'task' | 'wait' | string;
  action: string;
  message?: string;
  subject?: string;
}

export interface CampaignSchedule {
  enabled: boolean;
  startHour: number;
  endHour: number;
  timezone: string;
  days: number[];
  startDate?: string;
  endDate?: string;
}

export interface CampaignAudience {
  includeTags: string[];
  excludeTags: string[];
  stages: string[];
  states: string[];
  goals: string[];
}

export interface CampaignAbTest {
  enabled: boolean;
  splitPct: number;
  variantA?: { label?: string; message?: string; subject?: string };
  variantB?: { label?: string; message?: string; subject?: string };
}

export interface AutomationTriggerConfig {
  type: AutomationTriggerType;
  fromStage?: string;
  toStage?: string;
  tag?: string;
  stage?: string;
  timeoutHours?: number;
}

export interface AutomationConditionRule {
  field: string;
  operator: string;
  value: string;
}

export interface AutomationConditionsConfig {
  match: 'all' | 'any';
  rules: AutomationConditionRule[];
}

export interface AutomationAction {
  id: string;
  type: AutomationActionType;
  config: Record<string, string | number | boolean | undefined>;
  onError: 'continue' | 'stop';
}

export interface AutomationSafety {
  cooldownMinutes: number;
  maxRunsPerDay: number;
  maxDepth: number;
}

export interface CampaignMetrics {
  enrolled?: number;
  sent?: number;
  replies?: number;
  appointments?: number;
  issued?: number;
  conversions?: number;
  runs?: number;
  succeeded?: number;
  failed?: number;
  skipped?: number;
  loopBlocked?: number;
}

export interface DripCampaign {
  id: string;
  owner_id?: string;
  agency_key?: string;
  visibility?: CampaignVisibility;
  name: string;
  description?: string;
  trigger_stage: string;
  active: boolean;
  steps: CampaignStep[];
  schedule?: CampaignSchedule;
  audience?: CampaignAudience;
  ab_test?: CampaignAbTest;
  metrics?: CampaignMetrics;
  shared_by_name?: string;
  cloned_from_id?: string | null;
  canEdit?: boolean;
  isOwner?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface CampaignAutomation {
  id: string;
  owner_id?: string;
  agency_key?: string;
  visibility: CampaignVisibility;
  name: string;
  description?: string;
  active: boolean;
  trigger_config: AutomationTriggerConfig;
  conditions_config: AutomationConditionsConfig;
  actions_config: AutomationAction[];
  schedule: CampaignSchedule;
  audience: CampaignAudience;
  ab_test: CampaignAbTest;
  safety: AutomationSafety;
  metrics: CampaignMetrics;
  shared_by_name?: string;
  cloned_from_id?: string | null;
  canEdit?: boolean;
  isOwner?: boolean;
  last_run_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface AutomationStepResult {
  index: number;
  actionId?: string;
  type: string;
  status: 'completed' | 'simulated' | 'skipped' | 'waiting' | 'failed';
  summary: string;
  error?: string;
  durationMs?: number;
}

export interface AutomationRunLog {
  id: string;
  automation_id: string;
  automation_name: string;
  owner_id: string;
  agency_key: string;
  client_id?: string | null;
  client_name: string;
  trigger_type: string;
  trigger_payload: Record<string, string>;
  status: 'completed' | 'waiting' | 'skipped' | 'failed' | 'loop_blocked' | 'test_run';
  is_test: boolean;
  variant?: 'A' | 'B' | null;
  depth: number;
  step_results: AutomationStepResult[];
  error_message: string;
  duration_ms: number;
  created_at: string;
}

export interface CampaignTemplate {
  id: string;
  kind: 'automation' | 'drip' | 'funnel';
  category: string;
  name: string;
  description: string;
  trigger?: AutomationTriggerConfig;
  conditions?: AutomationConditionsConfig;
  actions?: AutomationAction[];
  triggerStage?: string;
  steps?: CampaignStep[];
  abTest?: CampaignAbTest;
  funnelPath?: string;
  tags: string[];
}

export interface CampaignsOverviewPayload {
  summary: {
    totalCampaigns: number;
    dripCount: number;
    automationCount: number;
    activeCount: number;
    agencySharedCount: number;
    totalEnrolled: number;
    totalReplies: number;
    totalAppointments: number;
    totalIssued: number;
    automationRuns: number;
    automationSucceeded: number;
    automationFailed: number;
    loopBlocked: number;
    conversionRatePct: number;
    runsByStatus: Record<string, number>;
  };
  perCampaign: Array<{
    id: string;
    kind: 'drip' | 'automation';
    name: string;
    active: boolean;
    visibility: CampaignVisibility;
    volume: number;
    replies: number;
    appointments: number;
    issued: number;
    failed?: number;
    loopBlocked?: number;
    conversionRatePct: number;
    abEnabled: boolean;
    abTest?: CampaignAbTest;
  }>;
  permissions: {
    canShareAgency: boolean;
    canManageAgency: boolean;
    agencyKey: string;
  };
}

export interface AutomationTestResult {
  ok: boolean;
  triggerMatched: boolean;
  conditionsPassed: boolean;
  conditionDetails: Array<{ check: string; pass: boolean }>;
  withinSchedule: boolean;
  variant: 'A' | 'B' | null;
  wouldRun: boolean;
  stepResults: AutomationStepResult[];
  resultingClient: Record<string, unknown>;
}
