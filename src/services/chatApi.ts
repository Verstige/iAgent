import type { TeamMember } from '../types';
import {
  buildDemoDealCard,
  type ChatWorkspaceSettings,
  type DealCardPayload,
} from '../utils/dealCardFormatting';

export type { ChatWorkspaceSettings, DealCardPayload };

export type ChatChannelKind = 'channel' | 'group' | 'announcement' | 'dm';
export type ChatMemberRole = 'owner' | 'moderator' | 'member';

export interface ChatMember {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'leader' | 'agent';
  uplineId: string | null;
  avatarData: string;
  isWorkspaceOwner: boolean;
  isLeader: boolean;
  isMuted?: boolean;
  mutedUntil?: string | null;
}

export interface ChatBan {
  userId: string;
  mutedUntil: string | null;
  reason: string;
  createdBy: string | null;
  createdAt: string | null;
}

export interface ChatChannel {
  id: string;
  workspaceOwnerId: string;
  slug: string;
  name: string;
  description: string;
  kind: ChatChannelKind;
  isPrivate: boolean;
  isReadonly: boolean;
  dmKey: string | null;
  createdBy: string | null;
  archivedAt: string | null;
  lastMessageAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  muted: boolean;
  lastReadAt: string | null;
  memberRole: ChatMemberRole;
  unreadCount: number;
  memberIds: string[];
  peerUser: ChatMember | null;
}

export interface ChatMessage {
  id: string;
  channelId: string;
  workspaceOwnerId: string;
  senderId: string | null;
  senderName: string;
  senderRole: ChatMemberRole;
  parentId: string | null;
  body: string;
  messageType?: 'text' | 'deal_card';
  card?: DealCardPayload | null;
  reactions: Record<string, string[]>;
  isPinned: boolean;
  pinnedBy: string | null;
  pinnedAt: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  deletedBy: string | null;
  createdAt: string;
}

export interface ChatSearchResult extends ChatMessage {
  channelName: string;
  channelKind: ChatChannelKind;
}

export interface ChatModerationLogEntry {
  id: string;
  channelId: string | null;
  actorId: string | null;
  actorName: string;
  targetUserId: string | null;
  targetMessageId: string | null;
  action: string;
  reason: string;
  meta: Record<string, unknown>;
  createdAt: string | null;
}

export interface ChatAccessResponse {
  eligible: boolean;
  reason?: string;
  workspaceOwnerId?: string;
  workspaceName?: string;
  chatRole?: ChatMemberRole;
  canModerate?: boolean;
  isWorkspaceOwner?: boolean;
  memberCount?: number;
  unreadCount: number;
}

export interface ChatBootstrapResponse {
  eligible: boolean;
  workspace: {
    ownerUserId: string;
    agencyName: string;
    ownerName: string;
  };
  workspaceOptions?: Array<{ ownerUserId: string; agencyName: string; ownerName: string }>;
  joinedAsUpline?: boolean;
  me: {
    userId: string;
    chatRole: ChatMemberRole;
    isWorkspaceOwner: boolean;
    canModerate: boolean;
    activeBan: ChatBan | null;
  };
  channels: ChatChannel[];
  members: ChatMember[];
  bans: ChatBan[];
  totalUnread: number;
}

export const CHAT_QUICK_REACTIONS = ['👍', '❤️', '🔥', '🎉', '👏', '😂', '🚀', '✅', '💯', '🙌'];

let selectedWorkspaceOwnerId: string | null = null;
export function setSelectedChatWorkspace(ownerUserId: string | null) {
  selectedWorkspaceOwnerId = ownerUserId;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (selectedWorkspaceOwnerId) headers['X-Chat-Workspace-Owner'] = selectedWorkspaceOwnerId;
  const res = await fetch(path, {
    credentials: 'include',
    headers,
    ...options,
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) {
    const msg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const chatApi = {
  access() {
    return request<ChatAccessResponse>('/api/chat/access');
  },
  bootstrap() {
    return request<ChatBootstrapResponse>('/api/chat/bootstrap');
  },
  joinWorkspace(ownerUserId: string) {
    return request<{ joined: boolean; workspaceOwnerId: string; channelCount: number }>(
      `/api/chat/workspaces/${encodeURIComponent(ownerUserId)}/join`, { method: 'POST' }
    );
  },
  streamUrl() {
    const params = new URLSearchParams();
    if (selectedWorkspaceOwnerId) params.set('workspaceOwnerId', selectedWorkspaceOwnerId);
    return `/api/chat/stream${params.size ? `?${params}` : ''}`;
  },
  createChannel(input: {
    name: string;
    description?: string;
    kind?: 'channel' | 'group' | 'announcement';
    isPrivate?: boolean;
    isReadonly?: boolean;
    memberIds?: string[];
  }) {
    return request<{ channel: ChatChannel }>('/api/chat/channels', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  updateChannel(
    channelId: string,
    input: {
      name?: string;
      description?: string;
      isPrivate?: boolean;
      isReadonly?: boolean;
      archived?: boolean;
    }
  ) {
    return request<{ channel: ChatChannel }>(`/api/chat/channels/${encodeURIComponent(channelId)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  addMembers(channelId: string, userIds: string[]) {
    return request<{ ok: boolean; addedUserIds: string[] }>(
      `/api/chat/channels/${encodeURIComponent(channelId)}/members`,
      { method: 'POST', body: JSON.stringify({ userIds }) }
    );
  },
  removeMember(channelId: string, userId: string) {
    return request<{ ok: boolean }>(
      `/api/chat/channels/${encodeURIComponent(channelId)}/members/${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    );
  },
  setMemberRole(channelId: string, userId: string, role: 'moderator' | 'member') {
    return request<{ ok: boolean; userId: string; role: string }>(
      `/api/chat/channels/${encodeURIComponent(channelId)}/members/${encodeURIComponent(userId)}/role`,
      { method: 'PATCH', body: JSON.stringify({ role }) }
    );
  },
  setChannelMute(channelId: string, muted: boolean) {
    return request<{ ok: boolean; channelId: string; muted: boolean }>(
      `/api/chat/channels/${encodeURIComponent(channelId)}/mute`,
      { method: 'PATCH', body: JSON.stringify({ muted }) }
    );
  },
  openDm(userId: string) {
    return request<{ channel: ChatChannel }>('/api/chat/dm', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  },
  listMessages(
    channelId: string,
    params?: { before?: string; limit?: number; pinnedOnly?: boolean; q?: string }
  ) {
    const qs = new URLSearchParams();
    if (params?.before) qs.set('before', params.before);
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.pinnedOnly) qs.set('pinnedOnly', '1');
    if (params?.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ messages: ChatMessage[]; hasMore: boolean }>(
      `/api/chat/channels/${encodeURIComponent(channelId)}/messages${suffix}`
    );
  },
  sendMessage(channelId: string, body: string, parentId?: string | null) {
    return request<{ message: ChatMessage }>(
      `/api/chat/channels/${encodeURIComponent(channelId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({ body, parentId: parentId || undefined }),
      }
    );
  },
  editMessage(messageId: string, body: string) {
    return request<{ message: ChatMessage }>(`/api/chat/messages/${encodeURIComponent(messageId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ body }),
    });
  },
  deleteMessage(messageId: string, reason?: string) {
    return request<{ ok: boolean; messageId: string }>(
      `/api/chat/messages/${encodeURIComponent(messageId)}`,
      {
        method: 'DELETE',
        body: JSON.stringify(reason ? { reason } : {}),
      }
    );
  },
  pinMessage(messageId: string, pinned: boolean) {
    return request<{ message: ChatMessage }>(`/api/chat/messages/${encodeURIComponent(messageId)}/pin`, {
      method: 'POST',
      body: JSON.stringify({ pinned }),
    });
  },
  toggleReaction(messageId: string, emoji: string) {
    return request<{ messageId: string; reactions: Record<string, string[]> }>(
      `/api/chat/messages/${encodeURIComponent(messageId)}/reactions`,
      { method: 'POST', body: JSON.stringify({ emoji }) }
    );
  },
  reportMessage(messageId: string, reason: string) {
    return request<{ ok: boolean }>(`/api/chat/messages/${encodeURIComponent(messageId)}/report`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },
  markRead(channelId: string) {
    return request<{ ok: boolean; channelId: string }>(
      `/api/chat/channels/${encodeURIComponent(channelId)}/read`,
      { method: 'POST' }
    );
  },
  typing(channelId: string) {
    return request<{ ok: boolean }>(
      `/api/chat/channels/${encodeURIComponent(channelId)}/typing`,
      { method: 'POST' }
    ).catch(() => ({ ok: false }));
  },
  search(q: string) {
    return request<{ results: ChatSearchResult[] }>(`/api/chat/search?q=${encodeURIComponent(q)}`);
  },
  moderationLog() {
    return request<{ entries: ChatModerationLogEntry[] }>('/api/chat/moderation/log');
  },
  muteMember(userId: string, durationMinutes: number | null, reason: string) {
    return request<{ ok: boolean; userId: string; mutedUntil: string | null }>(
      '/api/chat/moderation/mute',
      {
        method: 'POST',
        body: JSON.stringify({ userId, durationMinutes, reason }),
      }
    );
  },
  unmuteMember(userId: string) {
    return request<{ ok: boolean; userId: string }>(
      `/api/chat/moderation/mute/${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    );
  },
  getSettings() {
    return request<{
      settings: ChatWorkspaceSettings;
      resolvedChannelId: string | null;
      resolvedChannelName: string | null;
      canEdit: boolean;
    }>('/api/chat/settings');
  },
  updateSettings(patch: Partial<ChatWorkspaceSettings>) {
    return request<{
      settings: ChatWorkspaceSettings;
      resolvedChannelId: string | null;
      resolvedChannelName: string | null;
      canEdit: boolean;
    }>('/api/chat/settings', {
      method: 'PATCH',
      body: JSON.stringify({ settings: patch }),
    });
  },
  shareDealCard(input: {
    clientId?: string;
    channelId?: string | null;
    policy?: {
      carrierId?: string;
      productName?: string;
      monthlyPremium?: number;
      coverageAmount?: number;
      state?: string;
    };
  }) {
    return request<{
      ok: boolean;
      message: ChatMessage;
      channelId: string;
      channelName: string;
    }>('/api/chat/deal-card', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
};

export function buildDemoChatState(activeUser: TeamMember, team: TeamMember[]) {
  const now = Date.now();
  const owner = team.find((m) => m.role === 'owner') || activeUser;
  const members: ChatMember[] = team.map((m) => ({
    id: m.id,
    name: m.name,
    email: m.email,
    role: m.id === owner.id ? 'owner' : m.role === 'leader' ? 'leader' : 'agent',
    uplineId: m.uplineId || null,
    avatarData: m.avatarData || '',
    isWorkspaceOwner: m.id === owner.id,
    isLeader: m.role === 'owner' || m.role === 'leader' || Boolean(m.isLeader),
  }));

  const other = members.find((m) => m.id !== activeUser.id) || members[0];
  const channels: ChatChannel[] = [
    {
      id: 'demo-ch-announcements',
      workspaceOwnerId: owner.id,
      slug: 'announcements',
      name: 'announcements',
      description: 'Official agency updates, huddles, and leadership notices.',
      kind: 'announcement',
      isPrivate: false,
      isReadonly: true,
      dmKey: null,
      createdBy: owner.id,
      archivedAt: null,
      lastMessageAt: new Date(now - 3600_000 * 3).toISOString(),
      createdAt: new Date(now - 86400_000 * 5).toISOString(),
      updatedAt: new Date(now - 3600_000 * 3).toISOString(),
      muted: false,
      lastReadAt: null,
      memberRole: activeUser.id === owner.id ? 'owner' : 'member',
      unreadCount: 1,
      memberIds: members.map((m) => m.id),
      peerUser: null,
    },
    {
      id: 'demo-ch-general',
      workspaceOwnerId: owner.id,
      slug: 'general',
      name: 'general',
      description: 'Daily agency discussion, underwriting questions, and teamwork.',
      kind: 'channel',
      isPrivate: false,
      isReadonly: false,
      dmKey: null,
      createdBy: owner.id,
      archivedAt: null,
      lastMessageAt: new Date(now - 1000 * 60 * 18).toISOString(),
      createdAt: new Date(now - 86400_000 * 5).toISOString(),
      updatedAt: new Date(now - 1000 * 60 * 18).toISOString(),
      muted: false,
      lastReadAt: null,
      memberRole: activeUser.id === owner.id ? 'owner' : 'member',
      unreadCount: 2,
      memberIds: members.map((m) => m.id),
      peerUser: null,
    },
    {
      id: 'demo-ch-wins',
      workspaceOwnerId: owner.id,
      slug: 'wins',
      name: 'wins',
      description: 'Celebrate submitted policies, issued AP, and milestones!',
      kind: 'channel',
      isPrivate: false,
      isReadonly: false,
      dmKey: null,
      createdBy: owner.id,
      archivedAt: null,
      lastMessageAt: new Date(now - 1000 * 60 * 90).toISOString(),
      createdAt: new Date(now - 86400_000 * 5).toISOString(),
      updatedAt: new Date(now - 1000 * 60 * 90).toISOString(),
      muted: false,
      lastReadAt: null,
      memberRole: activeUser.id === owner.id ? 'owner' : 'member',
      unreadCount: 0,
      memberIds: members.map((m) => m.id),
      peerUser: null,
    },
    ...(other && other.id !== activeUser.id
      ? [
          {
            id: 'demo-dm-1',
            workspaceOwnerId: owner.id,
            slug: 'demo-dm-1',
            name: other.name,
            description: '',
            kind: 'dm' as const,
            isPrivate: true,
            isReadonly: false,
            dmKey: [activeUser.id, other.id].sort().join('::'),
            createdBy: other.id,
            archivedAt: null,
            lastMessageAt: new Date(now - 1000 * 60 * 42).toISOString(),
            createdAt: new Date(now - 86400_000 * 2).toISOString(),
            updatedAt: new Date(now - 1000 * 60 * 42).toISOString(),
            muted: false,
            lastReadAt: null,
            memberRole: 'member' as const,
            unreadCount: 1,
            memberIds: [activeUser.id, other.id],
            peerUser: other,
          },
        ]
      : []),
  ];

  const messages: Record<string, ChatMessage[]> = {
    'demo-ch-announcements': [
      {
        id: 'demo-msg-1',
        channelId: 'demo-ch-announcements',
        workspaceOwnerId: owner.id,
        senderId: owner.id,
        senderName: owner.name,
        senderRole: 'owner',
        parentId: null,
        body: 'Welcome to our built-in Agency Team Chat! No more switching to Discord — all huddles, underwriting Q&A, wins, and 1:1 team DMs live right here in iAgent.',
        reactions: { '🔥': [owner.id], '🚀': members.slice(0, 2).map((m) => m.id) },
        isPinned: true,
        pinnedBy: owner.id,
        pinnedAt: new Date(now - 3600_000 * 2).toISOString(),
        editedAt: null,
        deletedAt: null,
        deletedBy: null,
        createdAt: new Date(now - 3600_000 * 3).toISOString(),
      },
    ],
    'demo-ch-general': [
      {
        id: 'demo-msg-2',
        channelId: 'demo-ch-general',
        workspaceOwnerId: owner.id,
        senderId: owner.id,
        senderName: owner.name,
        senderRole: 'owner',
        parentId: null,
        body: 'Morning team! Drop any underwriting edge cases or carrier questions in here so everyone learns together.',
        reactions: { '👍': [other?.id || owner.id] },
        isPinned: false,
        pinnedBy: null,
        pinnedAt: null,
        editedAt: null,
        deletedAt: null,
        deletedBy: null,
        createdAt: new Date(now - 1000 * 60 * 50).toISOString(),
      },
      {
        id: 'demo-msg-3',
        channelId: 'demo-ch-general',
        workspaceOwnerId: owner.id,
        senderId: other?.id || owner.id,
        senderName: other?.name || owner.name,
        senderRole: other?.isLeader ? 'moderator' : 'member',
        parentId: 'demo-msg-2',
        body: 'Quick win tip: Mutual of Omaha Living Promise approved a COPD client on graded faster than expected after we ran the Contract walkthrough first.',
        reactions: { '🙌': [owner.id] },
        isPinned: false,
        pinnedBy: null,
        pinnedAt: null,
        editedAt: null,
        deletedAt: null,
        deletedBy: null,
        createdAt: new Date(now - 1000 * 60 * 18).toISOString(),
      },
    ],
    'demo-ch-wins': [
      {
        id: 'demo-msg-4-gold',
        channelId: 'demo-ch-wins',
        workspaceOwnerId: owner.id,
        senderId: owner.id,
        senderName: owner.name,
        senderRole: 'owner',
        parentId: null,
        body: `${owner.name} closed a $5,100 AP policy ($425.00/mo) — Mutual of Omaha Living Promise (FL)`,
        messageType: 'deal_card',
        card: buildDemoDealCard({
          agentId: owner.id,
          agentName: owner.name,
          agentRole: 'owner',
          agentAvatar: owner.avatarData,
          agencyName: activeUser.agencyName || 'Agency Community',
          monthlyPremium: 425,
          coverageAmount: 100000,
          carrier: {
            id: 'mutual_of_omaha',
            name: 'Mutual of Omaha',
            shortName: 'MoO',
            accent: '#0d9488',
          },
          productName: 'Living Promise Level',
          state: 'FL',
          clientFirstName: null,
          style: 'gold',
        }),
        reactions: { '🔥': [owner.id, other?.id || owner.id], '🎉': [other?.id || owner.id], '🚀': [owner.id] },
        isPinned: true,
        pinnedBy: owner.id,
        pinnedAt: new Date(now - 1000 * 60 * 140).toISOString(),
        editedAt: null,
        deletedAt: null,
        deletedBy: null,
        createdAt: new Date(now - 1000 * 60 * 180).toISOString(),
      },
      {
        id: 'demo-msg-4',
        channelId: 'demo-ch-wins',
        workspaceOwnerId: owner.id,
        senderId: other?.id || owner.id,
        senderName: other?.name || owner.name,
        senderRole: other?.isLeader ? 'moderator' : 'member',
        parentId: null,
        body: `${other?.name || owner.name} closed a $1,980 AP policy ($165.00/mo) — Americo Eagle Select (TX)`,
        messageType: 'deal_card',
        card: buildDemoDealCard({
          agentId: other?.id || owner.id,
          agentName: other?.name || owner.name,
          agentRole: other?.isLeader ? 'leader' : 'agent',
          agentAvatar: other?.avatarData,
          agencyName: activeUser.agencyName || 'Agency Community',
          monthlyPremium: 165,
          coverageAmount: 25000,
          carrier: {
            id: 'americo',
            name: 'Americo',
            shortName: 'Americo',
            accent: '#ea580c',
          },
          productName: 'Eagle Select',
          state: 'TX',
          clientFirstName: 'Maria',
          style: 'spotlight',
        }),
        reactions: { '🎉': [owner.id], '💯': [owner.id] },
        isPinned: false,
        pinnedBy: null,
        pinnedAt: null,
        editedAt: null,
        deletedAt: null,
        deletedBy: null,
        createdAt: new Date(now - 1000 * 60 * 90).toISOString(),
      },
      {
        id: 'demo-msg-4-reply',
        channelId: 'demo-ch-wins',
        workspaceOwnerId: owner.id,
        senderId: owner.id,
        senderName: owner.name,
        senderRole: 'owner',
        parentId: 'demo-msg-4',
        body: 'Huge close!! Keep that momentum rolling into the weekend! 🙌',
        reactions: { '❤️': [other?.id || owner.id] },
        isPinned: false,
        pinnedBy: null,
        pinnedAt: null,
        editedAt: null,
        deletedAt: null,
        deletedBy: null,
        createdAt: new Date(now - 1000 * 60 * 75).toISOString(),
      },
    ],
    ...(other && other.id !== activeUser.id
      ? {
          'demo-dm-1': [
            {
              id: 'demo-msg-5',
              channelId: 'demo-dm-1',
              workspaceOwnerId: owner.id,
              senderId: other.id,
              senderName: other.name,
              senderRole: other.isLeader ? 'moderator' : 'member',
              parentId: null,
              body: 'Hey! Do you have 5 minutes later today to review my Corebridge case before I submit?',
              reactions: {},
              isPinned: false,
              pinnedBy: null,
              pinnedAt: null,
              editedAt: null,
              deletedAt: null,
              deletedBy: null,
              createdAt: new Date(now - 1000 * 60 * 42).toISOString(),
            },
          ],
        }
      : {}),
  };

  return {
    workspace: {
      ownerUserId: owner.id,
      agencyName: activeUser.agencyName || 'Agency Community',
      ownerName: owner.name,
    },
    me: {
      userId: activeUser.id,
      chatRole: (activeUser.id === owner.id ? 'owner' : activeUser.isLeader ? 'moderator' : 'member') as ChatMemberRole,
      isWorkspaceOwner: activeUser.id === owner.id,
      canModerate: activeUser.id === owner.id || activeUser.role === 'owner' || activeUser.role === 'leader' || Boolean(activeUser.isLeader),
      activeBan: null,
    },
    channels,
    members,
    messages,
  };
}
