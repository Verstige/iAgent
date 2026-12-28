import type {
  AgentApplication,
  AppearanceMode,
  ApplicationStatus,
  CarrierContact,
  CrmClient,
  CrmTask,
  KanbanColumnScope,
  KanbanColumnsState,
  LifecycleStage,
  LicensedStatus,
  PipelineColumn,
  StudyProgress,
  TeamMember,
  TeamRole,
} from '../types';

export interface AuthUser extends TeamMember {
  agencyName: string;
  appearance: AppearanceMode;
  defaultMode: 'agent' | 'diy';
}

export interface AdminUserRow extends AuthUser {
  stats: {
    clientCount: number;
    issuedCount: number;
    totalAP: number;
  };
}

export interface WorkspacePayload {
  user: AuthUser;
  team: AuthUser[];
  clients: CrmClient[];
  tasks: CrmTask[];
}

export interface AdminOverviewPayload {
  applications: AgentApplication[];
  users: AdminUserRow[];
}

export interface DownlineDataGap {
  key: string;
  title: string;
  detail: string;
}

export interface DownlinePolicyStatusCounts {
  quoting: number;
  submitted: number;
  pending_uw: number;
  approved: number;
  issued: number;
  declined: number;
  lapsed: number;
}

export interface DownlineProfile {
  id: string;
  name: string;
  email: string;
  phone: string;
  npn: string;
  role: TeamRole;
  uplineId: string | null;
  uplineName: string | null;
  depth: number;
  agencyName: string;
  active: boolean;
  avatarData: string;
  licenseState: string;
  licensedStatus: LicensedStatus;
  lifecycleStage: LifecycleStage;
  onboardingCompleted: boolean;
  onboardingCompletedAt: string | null;
  onboardingCheckedCount: number;
  approvedCarriersCount: number;
  writingNumbersCount: number;
  approvedCarrierKeys: string[];
  writingNumberKeys: string[];
  joinedAt: string;
}

export interface DownlineMemberSummary extends DownlineProfile {
  clientCount: number;
  activeLeadsCount: number;
  issuedCount: number;
  issuedMonthly: number;
  issuedAP: number;
  writingCount: number;
  writingAP: number;
  totalTrackedAP: number;
  weeklyIssuedAP: number;
  monthlyIssuedAP: number;
  weeklyNewClients: number;
  monthlyNewClients: number;
  openTasksCount: number;
  overdueTasksCount: number;
  upcomingBookingsCount: number;
  callTasksCount: number;
  ownDownlineCount: number;
  directDownlineCount: number;
  googleCalendarConnected: boolean;
  policyStatusCounts: DownlinePolicyStatusCounts;
}

export interface DownlineOverviewPayload {
  agencyName: string;
  viewerRole: TeamRole;
  summary: {
    totalDownline: number;
    activeDownline: number;
    directCount: number;
    indirectCount: number;
    onboardingCount: number;
    totalClients: number;
    totalIssuedPolicies: number;
    totalIssuedAP: number;
    totalWritingPolicies: number;
    totalWritingAP: number;
    totalOpenTasks: number;
    totalOverdueTasks: number;
    totalUpcomingBookings: number;
  };
  members: DownlineMemberSummary[];
  dataSources: Record<string, string>;
  dataGaps: DownlineDataGap[];
  updatedAt: string;
}

export interface DownlinePeriodBucket {
  key: string;
  label: string;
  start?: string;
  end?: string;
  newClients: number;
  writtenCount: number;
  issuedCount: number;
  writingAP: number;
  issuedAP: number;
}

export interface DownlinePolicyRow {
  clientId: string;
  clientName: string;
  carrierId: string;
  productName: string;
  policyNumber: string;
  coverageAmount: number;
  monthlyPremium: number;
  annualizedAP: number;
  draftDay: string;
  effectiveDate: string;
  submittedDate: string;
  issuedPaidDate: string;
  dateSource: string;
  status: string;
}

export interface DownlineClientRow {
  id: string;
  name: string;
  state: string;
  stage: string;
  goal: string;
  source: string;
  coverageAmount: number;
  monthlyPremium: number;
  annualizedAP: number;
  carrierId: string;
  productName: string;
  policyStatus: string | null;
  updatedAt: string;
  createdAt: string;
}

export interface DownlineSubMember {
  id: string;
  name: string;
  role: TeamRole;
  depth: number;
  uplineId: string | null;
  uplineName: string | null;
  active: boolean;
  lifecycleStage: LifecycleStage;
  licensedStatus: LicensedStatus;
  onboardingCompleted: boolean;
  clientCount: number;
  issuedCount: number;
  issuedAP: number;
}

export interface DownlineTaskItem {
  id: string;
  title: string;
  dueDate: string;
  dueTime: string;
  priority: 'high' | 'medium' | 'low';
  category: string;
  completed: boolean;
  linkedClientName: string | null;
  createdAt: string;
}

export interface DownlineBookingItem {
  id: string;
  clientName: string;
  bookingDate: string;
  bookingTime: string;
  status: string;
  notes: string;
  createdAt: string;
}

export interface DownlineSnapshotPayload {
  profile: DownlineProfile;
  clients: {
    totalCount: number;
    activeLeadsCount: number;
    issuedCount: number;
    writingCount: number;
    totalTrackedAP: number;
    issuedMonthly: number;
    issuedAP: number;
    writingAP: number;
    stageCounts: Record<string, number>;
    policyStatusCounts: DownlinePolicyStatusCounts;
    recentClients: DownlineClientRow[];
  };
  analysis: {
    writeRatePct: number;
    issueRatePct: number;
    avgCaseSizeAP: number;
    carrierMix: Array<{ carrierId: string; count: number; ap: number; sharePct: number }>;
    sourceMix: Array<{ source: string; count: number }>;
    stageFunnel: Array<{ stage: string; count: number; pct: number }>;
  };
  performance: {
    currentWeek: DownlinePeriodBucket;
    previousWeek: DownlinePeriodBucket;
    currentMonth: DownlinePeriodBucket;
    previousMonth: DownlinePeriodBucket;
    weekly: DownlinePeriodBucket[];
    monthly: DownlinePeriodBucket[];
    missingIssuedPaidDatesCount: number;
  };
  issuedAndPolicies: {
    issuedPolicies: DownlinePolicyRow[];
    pipelinePolicies: DownlinePolicyRow[];
    totals: {
      issuedCount: number;
      issuedMonthly: number;
      issuedAP: number;
      writingCount: number;
      writingAP: number;
      approvedCount: number;
      pendingUwCount: number;
      submittedCount: number;
      quotingCount: number;
      declinedCount: number;
      lapsedCount: number;
      confirmedPaidDateCount: number;
      missingPaidDateCount: number;
    };
    payoutLedgerAvailable: boolean;
  };
  passportStatus: {
    lifecycleStage: LifecycleStage;
    licensedStatus: LicensedStatus;
    onboardingCompleted: boolean;
    onboardingCompletedAt: string | null;
    onboardingCheckedCount: number;
    licenseState: string;
    npn: string;
    active: boolean;
    approvedCarriersCount: number;
    writingNumbersCount: number;
    approvedCarrierKeys: string[];
    writingNumberKeys: string[];
    labelNote: string;
  };
  downline: {
    directCount: number;
    indirectCount: number;
    totalCount: number;
    activeCount: number;
    onboardingCount: number;
    members: DownlineSubMember[];
  };
  tasks: {
    totalCount: number;
    openCount: number;
    overdueCount: number;
    dueTodayCount: number;
    upcomingCount: number;
    completedCount: number;
    items: DownlineTaskItem[];
  };
  appointments: {
    bookingsCount: number;
    upcomingBookingsCount: number;
    callTasksCount: number;
    googleCalendarConnected: boolean;
    bookings: DownlineBookingItem[];
    callTasks: DownlineTaskItem[];
    externalCalendarNote: string;
  };
  dataSources: Record<string, string>;
  dataGaps: DownlineDataGap[];
  updatedAt: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${res.status})`;
    const err = new Error(errMsg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return data as T;
}

export interface PublicLeader {
  id: string;
  name: string;
  agencyName: string;
  role: TeamRole;
}

export const api = {
  async health(): Promise<{ ok: boolean; db: boolean }> {
    return request('/api/health');
  },
  async setupStatus(): Promise<{ needsFirstAdmin: boolean }> {
    return request('/api/setup-status');
  },
  async listLeaders(): Promise<{ leaders: PublicLeader[] }> {
    return request('/api/leaders');
  },
  async getLeaderApplicants(): Promise<{ applications: AgentApplication[] }> {
    return request('/api/leader/applicants');
  },
  async getDownline(): Promise<DownlineOverviewPayload> {
    return request('/api/downline');
  },
  async getDownlineSnapshot(memberId: string): Promise<DownlineSnapshotPayload> {
    return request(`/api/downline/${encodeURIComponent(memberId)}/snapshot`);
  },
  async lookupInvite(code: string): Promise<{ valid: boolean; uplineName: string; agencyName: string }> {
    return request(`/api/invites/${encodeURIComponent(code.trim().toUpperCase())}`);
  },
  async submitApplication(payload: {
    fullName: string;
    email: string;
    phone: string;
    state: string;
    licensedStatus: LicensedStatus;
    npn?: string;
    availability: 'full_time' | 'part_time';
    experience?: string;
    referredBy?: string;
    referredByLeaderId?: string;
    monthlyIncomeGoal?: string;
    whyInsurance?: string;
  }): Promise<{ application: AgentApplication }> {
    return request('/api/applications', { method: 'POST', body: JSON.stringify(payload) });
  },
  async signup(payload: {
    name: string;
    email: string;
    password: string;
    agencyName?: string;
    npn?: string;
    phone?: string;
    inviteCode?: string;
    referralCode?: string;
  }): Promise<{ user: AuthUser }> {
    return request('/api/auth/signup', { method: 'POST', body: JSON.stringify(payload) });
  },
  async login(payload: { email: string; password: string }): Promise<{ user: AuthUser }> {
    return request('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) });
  },
  async logout(): Promise<{ ok: boolean }> {
    return request('/api/auth/logout', { method: 'POST' });
  },
  async getWorkspace(): Promise<WorkspacePayload> {
    return request('/api/workspace');
  },
  async updateMe(
    patch: Partial<
      Pick<AuthUser, 'name' | 'agencyName' | 'phone' | 'npn' | 'appearance' | 'defaultMode' | 'inviteCode'>
    >
  ): Promise<{ user: AuthUser }> {
    return request('/api/me', { method: 'PATCH', body: JSON.stringify(patch) });
  },
  async updateAgencyBranding(patch: {
    agencyName?: string;
    agencyLogo?: string;
    brandingLocked?: boolean;
  }): Promise<{ user: AuthUser }> {
    return request('/api/agency/branding', { method: 'PATCH', body: JSON.stringify(patch) });
  },
  async saveOnboarding(payload: {
    checkedIds: string[];
    alreadyLicensed?: boolean;
    notes?: Record<string, string>;
    npn?: string;
    licenseState?: string;
    licensedStatus?: LicensedStatus;
    writingNumbers?: Record<string, string>;
    complete?: boolean;
  }): Promise<{ user: AuthUser }> {
    return request('/api/onboarding', { method: 'PUT', body: JSON.stringify(payload) });
  },
  async upsertClient(client: CrmClient): Promise<{ client: CrmClient }> {
    return request(`/api/clients/${encodeURIComponent(client.id)}`, {
      method: 'PUT',
      body: JSON.stringify(client),
    });
  },
  async deleteClient(clientId: string): Promise<{ ok: boolean }> {
    return request(`/api/clients/${encodeURIComponent(clientId)}`, { method: 'DELETE' });
  },
  async getKanbanColumns(): Promise<KanbanColumnsState> {
    return request('/api/crm/columns');
  },
  async saveKanbanColumns(payload: {
    scope: KanbanColumnScope;
    columns: PipelineColumn[];
    reassignDeletedTo?: string;
    reassignMap?: Record<string, string>;
  }): Promise<KanbanColumnsState & { ok: boolean; scope: KanbanColumnScope; reassignedCount: number; reassigned: Record<string, { to: string; count: number }> }> {
    return request('/api/crm/columns', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  async resetKanbanColumns(scope: KanbanColumnScope): Promise<KanbanColumnsState & { ok: boolean; scope: KanbanColumnScope }> {
    return request(`/api/crm/columns?scope=${encodeURIComponent(scope)}`, {
      method: 'DELETE',
    });
  },
  async upsertTask(task: CrmTask): Promise<{ task: CrmTask }> {
    return request(`/api/tasks/${encodeURIComponent(task.id)}`, {
      method: 'PUT',
      body: JSON.stringify(task),
    });
  },
  async deleteTask(taskId: string): Promise<{ ok: boolean }> {
    return request(`/api/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' });
  },
  async updateTeamMember(memberId: string, compLevel: number): Promise<{ member: AuthUser }> {
    return request(`/api/team/${encodeURIComponent(memberId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ compLevel }),
    });
  },
  async savePassport(payload: {
    npn?: string;
    licenseState?: string;
    writingNumbers?: Record<string, string>;
    carrierContacts?: CarrierContact[];
    carrierConfig?: Record<string, { approved?: boolean; eAppUrl?: string; notes?: string }>;
    avatarData?: string;
    agencyLogo?: string;
  }): Promise<{ user: AuthUser }> {
    return request('/api/passport', { method: 'PUT', body: JSON.stringify(payload) });
  },
  async saveStudyProgress(progress: StudyProgress): Promise<{ user: AuthUser }> {
    return request('/api/study', { method: 'PUT', body: JSON.stringify(progress) });
  },
  // Admin Console
  async getAdminOverview(): Promise<AdminOverviewPayload> {
    return request('/api/admin/overview');
  },
  async updateApplication(
    appId: string,
    patch: { status?: ApplicationStatus; adminNotes?: string }
  ): Promise<{ application: AgentApplication }> {
    return request(`/api/admin/applications/${encodeURIComponent(appId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },
  async deleteApplication(appId: string): Promise<{ ok: boolean }> {
    return request(`/api/admin/applications/${encodeURIComponent(appId)}`, { method: 'DELETE' });
  },
  async updateAdminUser(
    userId: string,
    patch: Partial<{
      lifecycleStage: LifecycleStage;
      role: TeamRole;
      compLevel: number;
      active: boolean;
      isAdmin: boolean;
      isLeader: boolean;
      onboardingCompleted: boolean;
      writingNumbers: Record<string, string>;
    }>
  ): Promise<{ user: AuthUser }> {
    return request(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },
};
