import type { AppTab } from '../types';

export type NotificationCategory =
  | 'crm'
  | 'tasks'
  | 'appointments'
  | 'inbox'
  | 'email'
  | 'chat'
  | 'workflows'
  | 'affiliates'
  | 'billing'
  | 'agency';

export type NotificationSeverity = 'info' | 'success' | 'warning' | 'danger';
export type EmailDigestMode = 'off' | 'instant' | 'hourly' | 'daily';

export interface CategoryChannelPref {
  inApp: boolean;
  push: boolean;
  email: boolean;
}

export type ChannelPrefsMap = Partial<Record<NotificationCategory, CategoryChannelPref>>;

export interface PushSubscriptionInfo {
  id: string;
  userId: string;
  endpoint: string;
  platform: string;
  isIos: boolean;
  isStandalone: boolean;
  deviceLabel: string;
  active: boolean;
  lastError: string;
  lastSentAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface NotificationPreferencesResponse {
  mutedCategories: NotificationCategory[];
  pushEnabled: boolean;
  emailMode: EmailDigestMode;
  chatAllMessages: boolean;
  channelPrefs: ChannelPrefsMap;
  quietHoursStart: string;
  quietHoursEnd: string;
  categories: NotificationCategoryMeta[];
  pushSubscriptionCount: number;
  vapidPublicKey: string;
  emailProviderConfigured: boolean;
}

export interface NotificationCategoryMeta {
  id: NotificationCategory;
  label: string;
  description: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  category: NotificationCategory;
  eventType: string;
  title: string;
  body: string;
  deepLinkTab: AppTab;
  deepLinkEntityType: string;
  deepLinkEntityId: string;
  severity: NotificationSeverity;
  meta: Record<string, unknown>;
  read: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationsListResponse {
  notifications: AppNotification[];
  unreadCount: number;
  mutedCategories: NotificationCategory[];
  categories: NotificationCategoryMeta[];
  hasMore: boolean;
}

export interface AffiliatePopupStateResponse {
  dismissedAt: string | null;
  dismissCount: number;
  shouldShow: boolean;
  reason: string;
  cooldownDays: number;
  nextShowAt: string | null;
}

export const DEFAULT_NOTIFICATION_CATEGORIES: NotificationCategoryMeta[] = [
  { id: 'crm', label: 'CRM & Policies', description: 'New leads, stage updates, and policy closes' },
  { id: 'tasks', label: 'Tasks', description: 'Due-today, overdue, and newly added tasks' },
  { id: 'appointments', label: 'Appointments', description: 'Client bookings and calendar requests' },
  { id: 'inbox', label: 'Inbox & AI Calls', description: 'Inbound SMS messages and completed AI calls' },
  { id: 'email', label: 'Email Notifications', description: 'New inbound emails and replies in your mailbox' },
  { id: 'chat', label: 'Agency Chat & DMs', description: 'Direct messages, team channels, @mentions, and announcements' },
  { id: 'workflows', label: 'Workflows', description: 'Follow-up sequences and automation updates' },
  { id: 'affiliates', label: 'Affiliates', description: 'New referrals, commissions, and payouts' },
  { id: 'billing', label: 'Billing', description: 'Subscription renewals, credits, and payment alerts' },
  { id: 'agency', label: 'Agency', description: 'Recruits, applications, and team activity' },
];

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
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

export const notificationsApi = {
  list(params?: {
    category?: NotificationCategory | '';
    unreadOnly?: boolean;
    limit?: number;
    offset?: number;
    backfill?: boolean;
  }) {
    const qs = new URLSearchParams();
    if (params?.category) qs.set('category', params.category);
    if (params?.unreadOnly) qs.set('unreadOnly', '1');
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.offset) qs.set('offset', String(params.offset));
    if (params?.backfill) qs.set('backfill', '1');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<NotificationsListResponse>(`/api/notifications${suffix}`);
  },
  unreadCount() {
    return request<{ unreadCount: number }>('/api/notifications/unread-count');
  },
  badgeCount() {
    return request<{ badgeCount: number; unreadCount: number }>('/api/notifications/badge-count');
  },
  setRead(id: string, read = true) {
    return request<{ notification: AppNotification; unreadCount: number }>(
      `/api/notifications/${encodeURIComponent(id)}/read`,
      { method: 'PATCH', body: JSON.stringify({ read }) }
    );
  },
  markAllRead(category?: NotificationCategory | '') {
    return request<{ ok: boolean; updatedCount: number; unreadCount: number }>(
      '/api/notifications/mark-all-read',
      { method: 'POST', body: JSON.stringify(category ? { category } : {}) }
    );
  },
  remove(id: string) {
    return request<{ ok: boolean; unreadCount: number }>(
      `/api/notifications/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  },
  getPreferences() {
    return request<NotificationPreferencesResponse>('/api/notifications/preferences');
  },
  savePreferences(
    payload:
      | NotificationCategory[]
      | {
          mutedCategories?: NotificationCategory[];
          pushEnabled?: boolean;
          emailMode?: EmailDigestMode;
          chatAllMessages?: boolean;
          channelPrefs?: ChannelPrefsMap;
          quietHoursStart?: string;
          quietHoursEnd?: string;
        }
  ) {
    const body = Array.isArray(payload) ? { mutedCategories: payload } : payload;
    return request<{
      ok: boolean;
      mutedCategories: NotificationCategory[];
      pushEnabled: boolean;
      emailMode: EmailDigestMode;
      chatAllMessages: boolean;
      channelPrefs: ChannelPrefsMap;
      quietHoursStart: string;
      quietHoursEnd: string;
      unreadCount: number;
    }>('/api/notifications/preferences', { method: 'PUT', body: JSON.stringify(body) });
  },
  getVapidPublicKey() {
    return request<{
      publicKey: string;
      configured: boolean;
      source: string;
      emailProviderConfigured: boolean;
    }>('/api/notifications/push/vapid-public-key');
  },
  listPushSubscriptions() {
    return request<{ subscriptions: PushSubscriptionInfo[] }>('/api/notifications/push/subscriptions');
  },
  subscribePush(payload: {
    subscription: PushSubscriptionJSON;
    isStandalone: boolean;
    userAgent?: string;
    deviceLabel?: string;
  }) {
    return request<{ ok: boolean; subscription: PushSubscriptionInfo }>(
      '/api/notifications/push/subscribe',
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },
  unsubscribePush(payload: { endpoint?: string; id?: string }) {
    return request<{ ok: boolean; removed: number }>('/api/notifications/push/subscribe', {
      method: 'DELETE',
      body: JSON.stringify(payload),
    });
  },
  sendTestPush() {
    return request<{
      ok: boolean;
      sent: number;
      failed: number;
      removed: number;
      total: number;
    }>('/api/notifications/push/test', { method: 'POST' });
  },
  sendTestEmail() {
    return request<{ ok: boolean; configured: boolean; error?: string }>(
      '/api/notifications/email/test',
      { method: 'POST' }
    );
  },
  sendDigestNow() {
    return request<{ ok: boolean; configured: boolean; itemCount?: number; error?: string }>(
      '/api/notifications/email/digest-now',
      { method: 'POST' }
    );
  },
  backfill() {
    return request<{ ok: boolean; created: number; unreadCount: number }>(
      '/api/notifications/backfill',
      { method: 'POST' }
    );
  },
  getAffiliatePopupState() {
    return request<AffiliatePopupStateResponse>('/api/notifications/affiliate-popup-state');
  },
  dismissAffiliatePopup() {
    return request<{
      ok: boolean;
      dismissedAt: string;
      dismissCount: number;
      cooldownDays: number;
      nextShowAt: string;
    }>('/api/notifications/affiliate-popup/dismiss', { method: 'POST' });
  },
};

export function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'Yesterday';
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
