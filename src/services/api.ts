import type { CrmClient, CrmTask, TeamMember } from '../types';

export interface AuthUser extends TeamMember {
  agencyName: string;
  appearance: 'light' | 'dark';
  defaultMode: 'agent' | 'diy';
}

export interface WorkspacePayload {
  user: AuthUser;
  team: AuthUser[];
  clients: CrmClient[];
  tasks: CrmTask[];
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

export const api = {
  async health(): Promise<{ ok: boolean; db: boolean }> {
    return request('/api/health');
  },
  async lookupInvite(code: string): Promise<{ valid: boolean; uplineName: string; agencyName: string }> {
    return request(`/api/invites/${encodeURIComponent(code.trim().toUpperCase())}`);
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
  async updateMe(patch: Partial<Pick<AuthUser, 'name' | 'agencyName' | 'phone' | 'npn' | 'appearance' | 'defaultMode'>>): Promise<{ user: AuthUser }> {
    return request('/api/me', { method: 'PATCH', body: JSON.stringify(patch) });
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
};
