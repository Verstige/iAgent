export type AiChatConnectionMode = 'chatgpt_oauth' | 'openai_api_key' | null;

export interface AiChatModelOption {
  id: string;
  name: string;
}

export interface AiChatConnectionSummary {
  connected: boolean;
  mode: AiChatConnectionMode;
  provider: string | null;
  accountIdMasked: string | null;
  emailMasked: string | null;
  planHint: string | null;
  defaultModel: string;
  reconnectRequired: boolean;
  retireReason: string | null;
  expiresAt: string | null;
  updatedAt: string | null;
  availableModels: AiChatModelOption[];
  encryptionConfigured: boolean;
}

export interface AiChatOAuthBegin {
  loginId: string;
  provider: string;
  mode: 'device-code';
  userCode: string;
  verificationUri: string;
  expiresInSeconds: number;
}

export interface AiChatOAuthStatus {
  status: 'pending' | 'connected' | 'error';
  expiresInSeconds?: number;
  connection?: AiChatConnectionSummary;
  error?: string;
}

export interface AiChatThread {
  id: string;
  title: string;
  model: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiChatMessageMeta {
  actions?: import('../components/CopilotActions').CopilotAction[];
  toolsUsed?: Array<{ name: string; source: string; ok: boolean }>;
  securityBlocked?: boolean;
  category?: string | null;
  cooldown?: boolean;
  model?: string;
}

export interface AiChatMessage {
  id: string;
  threadId: string;
  role: 'user' | 'assistant';
  content: string;
  meta: AiChatMessageMeta;
  createdAt: string;
}

export type AiPermissionSource =
  | 'email'
  | 'messages'
  | 'crm'
  | 'calendar'
  | 'campaigns'
  | 'tasks'
  | 'performance'
  | 'transcripts';

export interface AiPermissionsState {
  permissions: Record<AiPermissionSource, 'off' | 'read'>;
  consent_version: string;
  updated_at: string | null;
  audit?: Array<{ event: string; details: Record<string, unknown>; created_at: string }>;
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data as { error?: string }).error || `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = (data as { code?: string }).code;
    throw err;
  }
  return data as T;
}

export const aiChatApi = {
  getConnection: () => reqJson<{ connection: AiChatConnectionSummary }>('/api/ai-chat/connection'),
  beginOAuth: () => reqJson<AiChatOAuthBegin>('/api/ai-chat/oauth/begin', { method: 'POST' }),
  pollOAuth: (loginId: string) =>
    reqJson<AiChatOAuthStatus>(`/api/ai-chat/oauth/status/${encodeURIComponent(loginId)}`),
  cancelOAuth: (loginId: string) =>
    reqJson<{ ok: boolean }>('/api/ai-chat/oauth/cancel', {
      method: 'POST',
      body: JSON.stringify({ loginId }),
    }),
  saveApiKey: (apiKey: string, defaultModel?: string) =>
    reqJson<{ connection: AiChatConnectionSummary }>('/api/ai-chat/api-key', {
      method: 'POST',
      body: JSON.stringify({ apiKey, defaultModel }),
    }),
  updateModel: (model: string) =>
    reqJson<{ connection: AiChatConnectionSummary }>('/api/ai-chat/connection/model', {
      method: 'PATCH',
      body: JSON.stringify({ model }),
    }),
  disconnect: () => reqJson<{ ok: boolean; connection: AiChatConnectionSummary }>('/api/ai-chat/connection', { method: 'DELETE' }),

  listThreads: () => reqJson<{ threads: AiChatThread[] }>('/api/ai-chat/threads'),
  createThread: (title?: string) =>
    reqJson<{ thread: AiChatThread }>('/api/ai-chat/threads', {
      method: 'POST',
      body: JSON.stringify({ title }),
    }),
  getThread: (threadId: string) =>
    reqJson<{ thread: AiChatThread; messages: AiChatMessage[] }>(`/api/ai-chat/threads/${encodeURIComponent(threadId)}`),
  deleteThread: (threadId: string) =>
    reqJson<{ ok: boolean }>(`/api/ai-chat/threads/${encodeURIComponent(threadId)}`, { method: 'DELETE' }),

  sendMessage: (payload: { threadId?: string; message: string; model?: string }) =>
    reqJson<{
      thread: AiChatThread;
      userMessage: AiChatMessage | null;
      assistantMessage: AiChatMessage;
      blocked?: boolean;
      category?: string;
    }>('/api/ai-chat/messages', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getPermissions: () => reqJson<AiPermissionsState>('/api/ai-permissions'),
  savePermissions: (permissions: Record<AiPermissionSource, 'off' | 'read'>, version: string) =>
    reqJson<AiPermissionsState>('/api/ai-permissions', {
      method: 'PUT',
      body: JSON.stringify({ permissions, version }),
    }),
};
