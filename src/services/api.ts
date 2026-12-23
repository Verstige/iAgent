import type {
  AgentApplication,
  ApplicationStatus,
  CarrierContact,
  CrmClient,
  CrmTask,
  LifecycleStage,
  LicensedStatus,
  StudyProgress,
  TeamMember,
  TeamRole,
} from '../types';

export interface AuthUser extends TeamMember {
  agencyName: string;
  appearance: 'light' | 'dark';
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
