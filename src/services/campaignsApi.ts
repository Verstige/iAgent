import type {
  AutomationRunLog,
  AutomationTestResult,
  CampaignAutomation,
  CampaignsOverviewPayload,
  CampaignTemplate,
  DripCampaign,
} from '../types/campaigns';

async function jsonRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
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
    const msg =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${res.status})`;
    const err = new Error(msg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export const campaignsApi = {
  getOverview: () => jsonRequest<CampaignsOverviewPayload>('/api/campaigns/overview'),
  getTemplates: () => jsonRequest<{ templates: CampaignTemplate[] }>('/api/campaigns/templates'),
  getDrips: () => jsonRequest<{ drips: DripCampaign[] }>('/api/campaigns/drips'),
  saveDrip: (payload: Partial<DripCampaign> & { triggerStage?: string; abTest?: DripCampaign['ab_test']; clonedFromId?: string }) =>
    jsonRequest<{ ok: boolean; drip: DripCampaign }>('/api/campaigns/drips', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  cloneDrip: (id: string) =>
    jsonRequest<{ ok: boolean; drip: DripCampaign }>(`/api/campaigns/drips/${encodeURIComponent(id)}/clone`, {
      method: 'POST',
    }),
  deleteDrip: (id: string) =>
    jsonRequest<{ ok: boolean }>(`/api/campaigns/drips/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getAutomations: () => jsonRequest<{ automations: CampaignAutomation[] }>('/api/campaigns/automations'),
  saveAutomation: (payload: Record<string, unknown>) =>
    jsonRequest<{ ok: boolean; automation: CampaignAutomation }>('/api/campaigns/automations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  toggleAutomation: (id: string, active: boolean) =>
    jsonRequest<{ ok: boolean; automation: CampaignAutomation }>(
      `/api/campaigns/automations/${encodeURIComponent(id)}/toggle`,
      { method: 'PATCH', body: JSON.stringify({ active }) }
    ),
  cloneAutomation: (id: string) =>
    jsonRequest<{ ok: boolean; automation: CampaignAutomation }>(
      `/api/campaigns/automations/${encodeURIComponent(id)}/clone`,
      { method: 'POST' }
    ),
  deleteAutomation: (id: string) =>
    jsonRequest<{ ok: boolean }>(`/api/campaigns/automations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  testAutomation: (payload: {
    id?: string;
    draft?: Record<string, unknown>;
    client?: Record<string, unknown>;
    event?: Record<string, unknown>;
    persistLog?: boolean;
  }) =>
    jsonRequest<AutomationTestResult>('/api/campaigns/automations/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getRuns: (params?: { status?: string; automationId?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.automationId) qs.set('automationId', params.automationId);
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return jsonRequest<{ runs: AutomationRunLog[] }>(`/api/campaigns/runs${suffix}`);
  },
};
