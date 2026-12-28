import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BACK_GESTURE_EVENT } from '../utils/appNavigation';
import {
  Bell,
  BellOff,
  BellRing,
  Calendar,
  Check,
  CheckCheck,
  CreditCard,
  GitBranch,
  Handshake,
  Mail,
  MailOpen,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import {
  DEFAULT_NOTIFICATION_CATEGORIES,
  formatRelativeTime,
  notificationsApi,
  type AppNotification,
  type ChannelPrefsMap,
  type EmailDigestMode,
  type NotificationCategory,
  type NotificationCategoryMeta,
} from '../services/notificationsApi';
import type { AppTab, CrmClient, CrmTask } from '../types';
import { getNotificationPermission, showAppNotification } from '../utils/notifications';
import { isClientWriting } from '../utils/productionMetrics';
import {
  clearDeepLinkSearch,
  parseDeepLinkFromSearch,
  setAppBadgeCount,
  type NotificationDeepLink,
} from '../utils/push';
import { todayISO } from '../utils/storage';

const DEMO_READ_KEY = 'iagent_demo_notif_read_v1';
const DEMO_MUTED_KEY = 'iagent_demo_notif_muted_v1';

function loadStringSet(key: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(key);
    const arr = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveStringSet(key: string, set: Set<string>) {
  try {
    window.localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch {
    // ignore storage errors
  }
}

const CATEGORY_DISPLAY_LABELS: Record<NotificationCategory, string> = {
  crm: 'CRM',
  tasks: 'Tasks',
  appointments: 'Appointments',
  inbox: 'Inbox',
  email: 'Email',
  chat: 'Chat',
  workflows: 'Workflows',
  affiliates: 'Affiliates',
  billing: 'Billing',
  agency: 'Agency',
};

function getCategoryIcon(category: NotificationCategory) {
  switch (category) {
    case 'crm':
      return Users;
    case 'tasks':
      return Check;
    case 'appointments':
      return Calendar;
    case 'inbox':
      return MessageSquare;
    case 'email':
      return Mail;
    case 'chat':
      return MessageCircle;
    case 'workflows':
      return Workflow;
    case 'affiliates':
      return Handshake;
    case 'billing':
      return CreditCard;
    case 'agency':
      return GitBranch;
    default:
      return Bell;
  }
}

function getSeverityDotClass(severity: AppNotification['severity']): string {
  switch (severity) {
    case 'success':
      return 'bg-[var(--status-ok)]';
    case 'warning':
      return 'bg-[var(--status-warn)]';
    case 'danger':
      return 'bg-[var(--badge-danger-bg)]';
    default:
      return 'bg-[var(--accent)]';
  }
}

function getCategoryIconTone(severity: AppNotification['severity']): string {
  switch (severity) {
    case 'success':
      return 'bg-[var(--status-ok-bg)] text-[var(--status-ok)]';
    case 'warning':
      return 'bg-[var(--status-warn-bg)] text-[var(--status-warn)]';
    case 'danger':
      return 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]';
    default:
      return 'bg-[var(--bg-fill)] text-[var(--text-primary)]';
  }
}

function buildDemoNotifications(
  tasks: CrmTask[],
  clients: CrmClient[],
  readIds: Set<string>,
  muted: NotificationCategory[]
): AppNotification[] {
  const today = todayISO();
  const mutedSet = new Set(muted);
  const items: AppNotification[] = [];
  const now = Date.now();

  for (const t of tasks.filter((x) => !x.completed && x.dueDate < today).slice(0, 4)) {
    const id = `demo_task_over_${t.id}`;
    items.push({
      id,
      userId: 'demo',
      category: 'tasks',
      eventType: 'task.overdue',
      title: `Overdue task: ${t.title}`,
      body: `Was due ${t.dueDate}${t.dueTime ? ` at ${t.dueTime}` : ''}. Tap to open Tasks.`,
      deepLinkTab: 'tasks',
      deepLinkEntityType: 'task',
      deepLinkEntityId: t.id,
      severity: 'danger',
      meta: {},
      read: readIds.has(id),
      readAt: readIds.has(id) ? new Date(now).toISOString() : null,
      createdAt: new Date(now - 25 * 60_000).toISOString(),
    });
  }

  for (const t of tasks.filter((x) => !x.completed && x.dueDate === today).slice(0, 4)) {
    const id = `demo_task_today_${t.id}`;
    items.push({
      id,
      userId: 'demo',
      category: 'tasks',
      eventType: 'task.due_today',
      title: `Due today: ${t.title}`,
      body: t.dueTime ? `Scheduled for ${t.dueTime}.` : 'Scheduled for today.',
      deepLinkTab: 'tasks',
      deepLinkEntityType: 'task',
      deepLinkEntityId: t.id,
      severity: 'warning',
      meta: {},
      read: readIds.has(id),
      readAt: readIds.has(id) ? new Date(now).toISOString() : null,
      createdAt: new Date(now - 45 * 60_000).toISOString(),
    });
  }

  for (const c of clients.filter(isClientWriting).slice(0, 3)) {
    const id = `demo_crm_uw_${c.id}`;
    items.push({
      id,
      userId: 'demo',
      category: 'crm',
      eventType: 'crm.pending_uw',
      title: `Pending underwriting: ${c.name}`,
      body: c.policy?.productName || c.recommendedProduct || 'Check underwriting packet in CRM.',
      deepLinkTab: 'crm',
      deepLinkEntityType: 'client',
      deepLinkEntityId: c.id,
      severity: 'info',
      meta: {},
      read: readIds.has(id),
      readAt: readIds.has(id) ? new Date(now).toISOString() : null,
      createdAt: new Date(now - 2 * 3600_000).toISOString(),
    });
  }

  const extras: Array<Omit<AppNotification, 'userId' | 'read' | 'readAt' | 'meta'>> = [
    {
      id: 'demo_aff_comm_1',
      category: 'affiliates',
      eventType: 'affiliate.commission_recorded',
      title: 'Commission pending: $35.80',
      body: 'WHOP · Pro plan referral renewal recorded.',
      deepLinkTab: 'affiliates',
      deepLinkEntityType: 'commission',
      deepLinkEntityId: 'demo_comm_1',
      severity: 'success',
      createdAt: new Date(now - 3 * 3600_000).toISOString(),
    },
    {
      id: 'demo_appt_1',
      category: 'appointments',
      eventType: 'appointment.booked',
      title: 'New appointment: Jordan Ellis',
      body: 'Tomorrow at 10:30 AM · Final Expense review',
      deepLinkTab: 'calendar',
      deepLinkEntityType: 'booking',
      deepLinkEntityId: 'demo_book_1',
      severity: 'success',
      createdAt: new Date(now - 5 * 3600_000).toISOString(),
    },
    {
      id: 'demo_inbox_1',
      category: 'inbox',
      eventType: 'inbox.sms_inbound',
      title: 'New SMS from Maria Santos',
      body: '"Sounds good, can we talk around 2pm tomorrow?"',
      deepLinkTab: 'campaigns',
      deepLinkEntityType: 'thread',
      deepLinkEntityId: 'demo_thread_1',
      severity: 'info',
      createdAt: new Date(now - 7 * 3600_000).toISOString(),
    },
    {
      id: 'demo_billing_1',
      category: 'billing',
      eventType: 'billing.subscription_active',
      title: 'Plan active: GROWTH',
      body: '1,200 AI credits available for outreach.',
      deepLinkTab: 'payments',
      deepLinkEntityType: 'billing',
      deepLinkEntityId: 'demo_bill_1',
      severity: 'success',
      createdAt: new Date(now - 24 * 3600_000).toISOString(),
    },
    {
      id: 'demo_agency_1',
      category: 'agency',
      eventType: 'agency.member_joined',
      title: 'New team member joined: Casey Brooks',
      body: 'Added to your downline roster.',
      deepLinkTab: 'downline',
      deepLinkEntityType: 'member',
      deepLinkEntityId: 'demo_member_1',
      severity: 'info',
      createdAt: new Date(now - 28 * 3600_000).toISOString(),
    },
  ];

  for (const e of extras) {
    items.push({
      ...e,
      userId: 'demo',
      meta: {},
      read: readIds.has(e.id),
      readAt: readIds.has(e.id) ? new Date(now).toISOString() : null,
    });
  }

  return items
    .filter((i) => !mutedSet.has(i.category))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

type FilterMode = 'all' | 'unread' | NotificationCategory;

export function NotificationCenter({
  isCloud = false,
  tasks,
  clients,
  browserAlertsEnabled,
  onEnableAlerts,
  onOpenClient,
  onNavigate,
  onDeepLink,
  onToast,
  compact = false,
}: {
  isCloud?: boolean;
  tasks: CrmTask[];
  clients: CrmClient[];
  browserAlertsEnabled: boolean;
  onEnableAlerts: () => void;
  onToggleTask?: (taskId: string) => void;
  onSnoozeTask?: (taskId: string, days: number) => void;
  onOpenClient: (clientId: string) => void;
  onNavigate: (tab: AppTab) => void;
  onDeepLink?: (link: NotificationDeepLink) => void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [liveState, setLiveState] = useState<'live' | 'polling' | 'demo'>(isCloud ? 'polling' : 'demo');

  // The back gesture closes the panel instead of leaving the page behind it.
  useEffect(() => {
    const onBack = () => {
      setOpen(false);
      setShowPrefs(false);
    };
    window.addEventListener(BACK_GESTURE_EVENT, onBack);
    return () => window.removeEventListener(BACK_GESTURE_EVENT, onBack);
  }, []);

  // Cloud state
  const [cloudItems, setCloudItems] = useState<AppNotification[]>([]);
  const [cloudUnread, setCloudUnread] = useState<number>(0);
  const [cloudMuted, setCloudMuted] = useState<NotificationCategory[]>([]);
  const [pushEnabled, setPushEnabled] = useState<boolean>(true);
  const [emailMode, setEmailMode] = useState<EmailDigestMode>('daily');
  const [chatAllMessages, setChatAllMessages] = useState<boolean>(true);
  const [channelPrefs, setChannelPrefs] = useState<ChannelPrefsMap>({});
  const [emailProviderConfigured, setEmailProviderConfigured] = useState<boolean>(false);
  const [testingEmail, setTestingEmail] = useState<boolean>(false);
  const [categories, setCategories] = useState<NotificationCategoryMeta[]>(DEFAULT_NOTIFICATION_CATEGORIES);

  // Demo state
  const [demoReadIds, setDemoReadIds] = useState<Set<string>>(() => loadStringSet(DEMO_READ_KEY));
  const [demoMuted, setDemoMuted] = useState<NotificationCategory[]>(
    () => Array.from(loadStringSet(DEMO_MUTED_KEY)) as NotificationCategory[]
  );

  const backfilledOnceRef = useRef(false);
  const deepLinkHandledRef = useRef(false);
  const perm = getNotificationPermission();

  const fetchCloudNotifications = useCallback(
    async ({ backfill = false, silent = false } = {}) => {
      if (!isCloud) return;
      if (!silent) setLoading(true);
      try {
        const res = await notificationsApi.list({ limit: 50, backfill });
        setCloudItems(res.notifications || []);
        setCloudUnread(Number(res.unreadCount) || 0);
        if (Array.isArray(res.mutedCategories)) setCloudMuted(res.mutedCategories);
        if (Array.isArray(res.categories) && res.categories.length > 0) {
          setCategories(res.categories);
        }
      } catch {
        // Keep existing UI state on transient errors
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [isCloud]
  );

  // Initial load + real-time SSE + 30s polling fallback for cloud mode
  useEffect(() => {
    if (!isCloud) return;

    const doBackfill = !backfilledOnceRef.current;
    backfilledOnceRef.current = true;
    const initTimer = window.setTimeout(() => {
      void fetchCloudNotifications({ backfill: doBackfill });
    }, 0);

    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/notifications/stream', { withCredentials: true });
      es.addEventListener('connected', (ev) => {
        setLiveState('live');
        try {
          const data = JSON.parse((ev as MessageEvent).data || '{}');
          if (typeof data.unreadCount === 'number') {
            setCloudUnread(data.unreadCount);
          }
        } catch {
          // ignore
        }
      });
      es.addEventListener('notification', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data || '{}');
          const incoming = data.notification as AppNotification | undefined;
          if (incoming) {
            setCloudItems((prev) => {
              if (prev.some((x) => x.id === incoming.id)) return prev;
              return [incoming, ...prev].slice(0, 60);
            });
          }
          if (typeof data.unreadCount === 'number') {
            setCloudUnread(data.unreadCount);
          } else if (incoming && !incoming.read) {
            setCloudUnread((n) => n + 1);
          }
        } catch {
          // ignore
        }
      });
      es.addEventListener('read_state', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data || '{}');
          if (typeof data.unreadCount === 'number') {
            setCloudUnread(data.unreadCount);
          }
          if (data.allRead) {
            const cat = data.category as string | null;
            setCloudItems((prev) =>
              prev.map((n) =>
                !cat || n.category === cat
                  ? { ...n, read: true, readAt: n.readAt || new Date().toISOString() }
                  : n
              )
            );
          } else if (data.deletedId) {
            setCloudItems((prev) => prev.filter((n) => n.id !== data.deletedId));
          } else if (data.id && typeof data.read === 'boolean') {
            setCloudItems((prev) =>
              prev.map((n) =>
                n.id === data.id
                  ? { ...n, read: data.read, readAt: data.read ? new Date().toISOString() : null }
                  : n
              )
            );
          }
          if (Array.isArray(data.mutedCategories)) {
            setCloudMuted(data.mutedCategories);
          }
        } catch {
          // ignore
        }
      });
      es.onerror = () => {
        setLiveState('polling');
      };
    } catch {
      window.setTimeout(() => setLiveState('polling'), 0);
    }

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchCloudNotifications({ silent: true });
      }
    }, 30_000);

    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(pollTimer);
      if (es) es.close();
    };
  }, [isCloud, fetchCloudNotifications]);

  const fetchPreferences = useCallback(async () => {
    if (!isCloud) return;
    try {
      const p = await notificationsApi.getPreferences();
      setCloudMuted(p.mutedCategories || []);
      setPushEnabled(p.pushEnabled !== false);
      setEmailMode(p.emailMode || 'daily');
      setChatAllMessages(p.chatAllMessages !== false);
      setChannelPrefs(p.channelPrefs || {});
      setEmailProviderConfigured(Boolean(p.emailProviderConfigured));
      if (Array.isArray(p.categories) && p.categories.length > 0) {
        setCategories(p.categories);
      }
    } catch {
      // ignore
    }
  }, [isCloud]);

  // Refresh when panel opens in cloud mode
  const handleOpen = () => {
    setShowPrefs(false);
    setOpen(true);
    if (isCloud) {
      void fetchCloudNotifications({ silent: cloudItems.length > 0 });
      void fetchPreferences();
    }
  };

  // Sync Home Screen / App Icon badge whenever unread count changes
  const activeUnreadForBadge = isCloud
    ? cloudUnread
    : buildDemoNotifications(tasks, clients, demoReadIds, demoMuted).reduce(
        (sum, n) => sum + (n.read ? 0 : 1),
        0
      );
  useEffect(() => {
    if (!isCloud) return;
    void setAppBadgeCount(activeUnreadForBadge);
  }, [isCloud, activeUnreadForBadge]);

  // Dispatch deep links cleanly via callback or fallback navigation
  const routeDeepLink = useCallback(
    (link: NotificationDeepLink) => {
      if (onDeepLink) {
        onDeepLink(link);
        return;
      }
      if (link.tab === 'crm' && link.entityType === 'client' && link.entityId) {
        onOpenClient(link.entityId);
        return;
      }
      onNavigate(link.tab || 'home');
    },
    [onDeepLink, onOpenClient, onNavigate]
  );

  // Handle URL query deep link when launched from a closed-state push notification
  useEffect(() => {
    if (deepLinkHandledRef.current) return;
    const link = parseDeepLinkFromSearch(window.location.search);
    if (!link) return;
    deepLinkHandledRef.current = true;
    clearDeepLinkSearch();
    routeDeepLink(link);
  }, [routeDeepLink]);

  // Listen to Service Worker push & deep-link messages when app is open/backgrounded
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (ev: MessageEvent) => {
      const msg = ev.data || {};
      if (msg.type === 'PUSH_RECEIVED') {
        if (typeof msg.unreadCount === 'number') {
          setCloudUnread(msg.unreadCount);
          void setAppBadgeCount(msg.unreadCount);
        }
        if (isCloud) void fetchCloudNotifications({ silent: true });
      } else if (msg.type === 'NOTIFICATION_DEEP_LINK' && msg.deepLink?.tab) {
        routeDeepLink({
          tab: msg.deepLink.tab,
          entityType: msg.deepLink.entityType || '',
          entityId: msg.deepLink.entityId || '',
          subTab: msg.deepLink.subTab || '',
        });
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, [isCloud, fetchCloudNotifications, routeDeepLink]);

  const handleClose = () => {
    setOpen(false);
    setShowPrefs(false);
  };

  // Escape closes panel
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const demoItems = useMemo(
    () => (isCloud ? [] : buildDemoNotifications(tasks, clients, demoReadIds, demoMuted)),
    [isCloud, tasks, clients, demoReadIds, demoMuted]
  );

  const allItems = isCloud ? cloudItems : demoItems;
  const displayLiveState = isCloud ? liveState : 'demo';
  const mutedCategories = isCloud ? cloudMuted : demoMuted;
  const unreadCount = isCloud
    ? cloudUnread
    : demoItems.reduce((sum, n) => sum + (n.read ? 0 : 1), 0);

  const filteredItems = useMemo(() => {
    if (filter === 'all') return allItems;
    if (filter === 'unread') return allItems.filter((n) => !n.read);
    return allItems.filter((n) => n.category === filter);
  }, [allItems, filter]);

  const markRead = async (item: AppNotification, read = true) => {
    if (isCloud) {
      // Optimistic update
      setCloudItems((prev) =>
        prev.map((n) =>
          n.id === item.id ? { ...n, read, readAt: read ? new Date().toISOString() : null } : n
        )
      );
      if (item.read !== read) {
        setCloudUnread((c) => Math.max(0, c + (read ? -1 : 1)));
      }
      try {
        const res = await notificationsApi.setRead(item.id, read);
        setCloudUnread(Number(res.unreadCount) || 0);
      } catch (err) {
        fetchCloudNotifications({ silent: true });
        onToast('Could not update notification', err instanceof Error ? err.message : undefined, 'danger');
      }
    } else {
      setDemoReadIds((prev) => {
        const next = new Set(prev);
        if (read) next.add(item.id);
        else next.delete(item.id);
        saveStringSet(DEMO_READ_KEY, next);
        return next;
      });
    }
  };

  const handleMarkAllRead = async () => {
    const activeCat =
      filter !== 'all' && filter !== 'unread' ? (filter as NotificationCategory) : undefined;
    if (isCloud) {
      setCloudItems((prev) =>
        prev.map((n) =>
          !activeCat || n.category === activeCat
            ? { ...n, read: true, readAt: n.readAt || new Date().toISOString() }
            : n
        )
      );
      if (!activeCat) setCloudUnread(0);
      try {
        const res = await notificationsApi.markAllRead(activeCat);
        setCloudUnread(Number(res.unreadCount) || 0);
        onToast('All caught up', activeCat ? `Marked ${activeCat} read.` : 'All notifications marked read.', 'success');
      } catch {
        fetchCloudNotifications({ silent: true });
      }
    } else {
      setDemoReadIds((prev) => {
        const next = new Set(prev);
        for (const n of demoItems) {
          if (!activeCat || n.category === activeCat) next.add(n.id);
        }
        saveStringSet(DEMO_READ_KEY, next);
        return next;
      });
      onToast('All caught up', 'All notifications marked read.', 'success');
    }
  };

  const handleDelete = async (item: AppNotification) => {
    if (isCloud) {
      setCloudItems((prev) => prev.filter((n) => n.id !== item.id));
      if (!item.read) setCloudUnread((c) => Math.max(0, c - 1));
      try {
        const res = await notificationsApi.remove(item.id);
        setCloudUnread(Number(res.unreadCount) || 0);
      } catch {
        fetchCloudNotifications({ silent: true });
      }
    } else {
      setDemoReadIds((prev) => {
        const next = new Set(prev);
        next.add(item.id);
        saveStringSet(DEMO_READ_KEY, next);
        return next;
      });
    }
  };

  const handleToggleMute = async (catId: NotificationCategory) => {
    const isMuted = mutedCategories.includes(catId);
    const next = isMuted
      ? mutedCategories.filter((c) => c !== catId)
      : [...mutedCategories, catId];
    if (isCloud) {
      setCloudMuted(next);
      try {
        const res = await notificationsApi.savePreferences(next);
        setCloudMuted(res.mutedCategories);
        setCloudUnread(Number(res.unreadCount) || 0);
        fetchCloudNotifications({ silent: true });
      } catch (err) {
        onToast('Could not save preferences', err instanceof Error ? err.message : undefined, 'danger');
        fetchCloudNotifications({ silent: true });
      }
    } else {
      setDemoMuted(next);
      saveStringSet(DEMO_MUTED_KEY, new Set(next));
    }
  };

  const handleToggleChannelPref = async (
    catId: NotificationCategory,
    channel: 'inApp' | 'push' | 'email'
  ) => {
    const existing = channelPrefs[catId] || {
      inApp: !mutedCategories.includes(catId),
      push: !mutedCategories.includes(catId),
      email: !mutedCategories.includes(catId),
    };
    const nextEntry = { ...existing, [channel]: !existing[channel] };
    const nextMap: ChannelPrefsMap = { ...channelPrefs, [catId]: nextEntry };
    setChannelPrefs(nextMap);
    if (isCloud) {
      try {
        await notificationsApi.savePreferences({ channelPrefs: nextMap });
      } catch (err) {
        onToast('Could not save channel preference', err instanceof Error ? err.message : undefined, 'danger');
        void fetchPreferences();
      }
    }
  };

  const handleSaveGlobalPref = async (patch: {
    pushEnabled?: boolean;
    emailMode?: EmailDigestMode;
    chatAllMessages?: boolean;
  }) => {
    if (patch.pushEnabled !== undefined) setPushEnabled(patch.pushEnabled);
    if (patch.emailMode !== undefined) setEmailMode(patch.emailMode);
    if (patch.chatAllMessages !== undefined) setChatAllMessages(patch.chatAllMessages);
    if (isCloud) {
      try {
        await notificationsApi.savePreferences(patch);
        onToast('Preferences saved', undefined, 'success');
      } catch (err) {
        onToast('Could not save preferences', err instanceof Error ? err.message : undefined, 'danger');
        void fetchPreferences();
      }
    }
  };

  const handleSendTestEmail = async () => {
    setTestingEmail(true);
    try {
      const res = await notificationsApi.sendTestEmail();
      if (res.ok) {
        onToast('Test email sent', 'Check your inbox.', 'success');
      } else {
        onToast(
          res.configured ? 'Could not send email' : 'Email provider not configured',
          res.error || 'Add RESEND_API_KEY and RESEND_FROM_EMAIL on Railway to send emails.',
          'warning'
        );
      }
    } catch (err) {
      onToast('Test email failed', err instanceof Error ? err.message : undefined, 'danger');
    } finally {
      setTestingEmail(false);
    }
  };

  const handleOpenNotification = (item: AppNotification) => {
    if (!item.read) {
      void markRead(item, true);
    }
    setOpen(false);
    routeDeepLink({
      tab: item.deepLinkTab || 'home',
      entityType: item.deepLinkEntityType || '',
      entityId: item.deepLinkEntityId || '',
      subTab: typeof item.meta?.subTab === 'string' ? item.meta.subTab : '',
    });
  };

  const handleSyncBackfill = async () => {
    if (!isCloud) {
      onToast('Demo feed refreshed', undefined, 'info');
      return;
    }
    setSyncing(true);
    try {
      const res = await notificationsApi.backfill();
      await fetchCloudNotifications({ silent: true });
      onToast(
        res.created > 0 ? `Synced ${res.created} new alert${res.created === 1 ? '' : 's'}` : 'Up to date',
        'Checked CRM, tasks, appointments, inbox, affiliates & billing.',
        'success'
      );
    } catch {
      onToast('Sync failed', 'Please try again.', 'danger');
    } finally {
      setSyncing(false);
    }
  };

  const handleTestNotification = async () => {
    const ok = await showAppNotification(
      'iAgent Notification Test',
      'Browser alerts are active for tasks, leads, bookings, and affiliate events.',
      'iagent-test'
    );
    if (ok) {
      onToast('Test Notification Sent', 'Check your device notification banner.', 'success');
    } else {
      onToast('Alerts Not Active Yet', 'Tap "Enable" first to grant browser permission.', 'warning');
    }
  };

  return (
    <>
      {/* Top-Right Notification Bell Button — badge ONLY renders when unreadCount > 0 */}
      <button
        type="button"
        onClick={handleOpen}
        className={`relative cursor-pointer flex items-center justify-center rounded-full transition-all duration-150 active:scale-[0.95] ${
          compact
            ? 'w-11 h-11 bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] text-[var(--text-primary)]'
            : 'w-11 h-11 md:w-10 md:h-10 glass-btn text-[var(--text-primary)]'
        }`}
        aria-label={unreadCount > 0 ? `Open notifications (${unreadCount} unread)` : 'Open notifications'}
        title={unreadCount > 0 ? `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}` : 'Notifications'}
        data-testid="notification-bell"
      >
        <Bell className="w-[18px] h-[18px]" strokeWidth={1.9} />
        {unreadCount > 0 ? (
          <span
            data-testid="notification-badge"
            className={`absolute ${
              compact ? 'top-0 right-0' : '-top-0.5 -right-0.5'
            } z-10 min-w-[19px] h-[19px] px-1 rounded-full bg-[var(--badge-danger-bg)] text-[var(--badge-danger-fg)] text-[11px] font-bold leading-none flex items-center justify-center tabular-nums antialiased ring-2 ring-[var(--bg-base)] shadow-[0_1px_2px_rgba(0,0,0,0.28)]`}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        ) : null}
      </button>

      {open
        ? createPortal(
            <div className="fixed inset-0 z-[120] flex justify-end" role="dialog" aria-modal="true" aria-label="Notifications panel">
              <div
                className="absolute inset-0 bg-black/35 dark:bg-black/62 backdrop-blur-md"
                onClick={handleClose}
                aria-hidden="true"
              />
              <div
                data-testid="notification-panel"
                className="relative z-10 w-full sm:max-w-[440px] h-[100dvh] sm:h-[calc(100dvh-24px)] sm:my-3 sm:mr-3 sm:rounded-[26px] glass-elevated flex flex-col overflow-hidden animate-sheet"
              >
                {/* Header */}
                <div className="px-5 py-4 border-b border-[var(--divider)] flex items-center justify-between gap-2 shrink-0 mobile-panel-header">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-[12px] bg-[var(--bg-fill)] flex items-center justify-center text-[var(--text-primary)] shrink-0">
                      <BellRing className="w-[17px] h-[17px]" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className="text-[16px] font-semibold tracking-tight leading-tight text-[var(--text-primary)]">
                          {showPrefs ? 'Preferences' : 'Notifications'}
                        </h2>
                        <span
                          className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]"
                          title={
                            displayLiveState === 'live'
                              ? 'Connected in real time'
                              : displayLiveState === 'demo'
                              ? 'Preview mode'
                              : 'Auto-refreshing every 30s'
                          }
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              displayLiveState === 'live'
                                ? 'bg-[var(--status-ok)]'
                                : displayLiveState === 'demo'
                                ? 'bg-[var(--text-muted)]'
                                : 'bg-[var(--status-warn)]'
                            }`}
                          />
                          {displayLiveState === 'live' ? 'Live' : displayLiveState === 'demo' ? 'Demo' : 'Sync'}
                        </span>
                      </div>
                      <p className="text-[12.5px] text-[var(--text-muted)] mt-0.5 truncate">
                        {showPrefs
                          ? 'Choose which alerts appear in your feed'
                          : unreadCount === 0
                          ? 'You’re all caught up'
                          : `${unreadCount} unread alert${unreadCount === 1 ? '' : 's'}`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!showPrefs && unreadCount > 0 ? (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] px-2.5 h-8 text-[12px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer transition-colors"
                        title="Mark all read"
                        data-testid="mark-all-read-btn"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Mark all</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setShowPrefs((v) => !v)}
                      className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                        showPrefs
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] text-[var(--text-secondary)]'
                      }`}
                      aria-label="Notification preferences"
                      title="Preferences"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleClose}
                      className="w-8 h-8 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer transition-colors"
                      aria-label="Close notifications"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {showPrefs ? (
                  /* Inline Preferences View */
                  <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-5 safe-pb">
                    {/* Global Delivery Controls */}
                    <div className="rounded-[18px] bg-[var(--bg-fill)] p-4 flex flex-col gap-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">Push alerts</p>
                          <p className="text-[12px] text-[var(--text-muted)]">
                            Deliver alerts to your connected phones &amp; browsers
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleSaveGlobalPref({ pushEnabled: !pushEnabled })}
                          className={`relative w-10 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                            pushEnabled ? 'bg-[var(--accent)]' : 'bg-[var(--bg-fill-hover)]'
                          }`}
                          aria-label="Toggle push alerts"
                        >
                          <span
                            className={`absolute top-0.5 w-5 h-5 rounded-full bg-[var(--bg-elevated)] shadow-sm transition-transform ${
                              pushEnabled ? 'left-[18px]' : 'left-0.5'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--divider)]">
                        <div>
                          <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                            All agency chat messages
                          </p>
                          <p className="text-[12px] text-[var(--text-muted)]">
                            Notify for every channel message, not just @mentions &amp; DMs
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleSaveGlobalPref({ chatAllMessages: !chatAllMessages })}
                          className={`relative w-10 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                            chatAllMessages ? 'bg-[var(--accent)]' : 'bg-[var(--bg-fill-hover)]'
                          }`}
                          aria-label="Toggle all agency chat notifications"
                        >
                          <span
                            className={`absolute top-0.5 w-5 h-5 rounded-full bg-[var(--bg-elevated)] shadow-sm transition-transform ${
                              chatAllMessages ? 'left-[18px]' : 'left-0.5'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="pt-3 border-t border-[var(--divider)] flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                              Email alerts &amp; digests
                            </p>
                            <p className="text-[12px] text-[var(--text-muted)]">
                              {emailProviderConfigured
                                ? 'Choose how often to receive email summaries'
                                : 'Set RESEND_API_KEY & RESEND_FROM_EMAIL on server to deliver'}
                            </p>
                          </div>
                          {isCloud ? (
                            <button
                              type="button"
                              onClick={handleSendTestEmail}
                              disabled={testingEmail}
                              className="glass-btn rounded-full px-3 py-1 text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
                            >
                              <Mail className="w-3 h-3" />
                              {testingEmail ? 'Sending…' : 'Test'}
                            </button>
                          ) : null}
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          {(
                            [
                              { id: 'instant', label: 'Instant' },
                              { id: 'hourly', label: 'Hourly' },
                              { id: 'daily', label: 'Daily' },
                              { id: 'off', label: 'Off' },
                            ] as Array<{ id: EmailDigestMode; label: string }>
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => void handleSaveGlobalPref({ emailMode: opt.id })}
                              className={`rounded-full py-1.5 text-[12px] font-medium cursor-pointer transition-colors ${
                                emailMode === opt.id
                                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                  : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Local Browser Alert Fallback */}
                    <div className="rounded-[18px] bg-[var(--bg-fill)] px-4 py-3 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                          In-tab browser alerts:{' '}
                          <span
                            className={
                              perm === 'granted' && browserAlertsEnabled
                                ? 'text-[var(--status-ok)]'
                                : 'text-[var(--text-muted)]'
                            }
                          >
                            {perm === 'unsupported'
                              ? 'Unsupported'
                              : perm === 'granted' && browserAlertsEnabled
                              ? 'Active'
                              : perm === 'denied'
                              ? 'Blocked'
                              : 'Off'}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {perm !== 'granted' || !browserAlertsEnabled ? (
                          <button
                            type="button"
                            onClick={onEnableAlerts}
                            className="glass-btn rounded-full px-3 py-1 text-[11.5px] font-medium cursor-pointer"
                          >
                            Enable
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={handleTestNotification}
                          className="glass-btn rounded-full px-3 py-1 text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3 h-3" /> Test
                        </button>
                      </div>
                    </div>

                    {/* Per-Category Channel Switches (Mute + In-App / Push / Email) */}
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between px-1">
                        <p className="text-[12px] font-semibold text-[var(--text-muted)]">
                          Notification categories
                        </p>
                        <div className="flex items-center gap-3 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                          <span title="In-app bell"><Bell className="w-3 h-3 inline" /></span>
                          <span title="Push alert"><Smartphone className="w-3 h-3 inline" /></span>
                          <span title="Email"><Mail className="w-3 h-3 inline" /></span>
                        </div>
                      </div>
                      <div className="list-group">
                        {categories.map((cat) => {
                          const muted = mutedCategories.includes(cat.id);
                          const chPref = channelPrefs[cat.id] || {
                            inApp: !muted,
                            push: !muted,
                            email: !muted,
                          };
                          const Icon = getCategoryIcon(cat.id);
                          return (
                            <div
                              key={cat.id}
                              className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[var(--bg-fill)] transition-colors"
                            >
                              <button
                                type="button"
                                onClick={() => handleToggleMute(cat.id)}
                                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                                title={muted ? `Unmute ${cat.label}` : `Mute ${cat.label}`}
                              >
                                <div
                                  className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${
                                    muted
                                      ? 'bg-[var(--bg-fill)] text-[var(--text-muted)]'
                                      : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                  }`}
                                >
                                  {muted ? <BellOff className="w-4 h-4" /> : <Icon className="w-4 h-4" />}
                                </div>
                                <div className="min-w-0">
                                  <p
                                    className={`text-[13px] font-medium truncate ${
                                      muted ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-primary)]'
                                    }`}
                                  >
                                    {cat.label}
                                  </p>
                                  <p className="text-[11.5px] text-[var(--text-muted)] truncate">
                                    {cat.description}
                                  </p>
                                </div>
                              </button>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {(['inApp', 'push', 'email'] as const).map((chKey) => {
                                  const enabled = !muted && chPref[chKey] !== false;
                                  const ChIcon = chKey === 'inApp' ? Bell : chKey === 'push' ? Smartphone : Mail;
                                  return (
                                    <button
                                      key={chKey}
                                      type="button"
                                      onClick={() => void handleToggleChannelPref(cat.id, chKey)}
                                      disabled={muted}
                                      aria-label={`Toggle ${chKey} for ${cat.label}`}
                                      title={`${chKey === 'inApp' ? 'In-app' : chKey === 'push' ? 'Push' : 'Email'}: ${enabled ? 'On' : 'Off'}`}
                                      className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors disabled:opacity-35 ${
                                        enabled
                                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                          : 'bg-[var(--bg-fill)] text-[var(--text-muted)] hover:bg-[var(--bg-fill-hover)]'
                                      }`}
                                    >
                                      <ChIcon className="w-3.5 h-3.5" />
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleSyncBackfill}
                      disabled={syncing}
                      className="glass-btn rounded-full px-4 py-2.5 text-[13px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                      {syncing ? 'Syncing recent activity…' : 'Sync recent activity'}
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Horizontal Filter Pills */}
                    <div className="px-4 py-2.5 border-b border-[var(--divider)] flex items-center gap-1.5 overflow-x-auto shrink-0 no-scrollbar">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'unread', label: unreadCount > 0 ? `Unread (${unreadCount})` : 'Unread' },
                          { id: 'chat', label: 'Chat & DMs' },
                          { id: 'email', label: 'Email' },
                          { id: 'crm', label: 'CRM' },
                          { id: 'tasks', label: 'Tasks' },
                          { id: 'appointments', label: 'Appts' },
                          { id: 'inbox', label: 'Inbox' },
                          { id: 'workflows', label: 'Workflows' },
                          { id: 'affiliates', label: 'Affiliates' },
                          { id: 'billing', label: 'Billing' },
                          { id: 'agency', label: 'Agency' },
                        ] as Array<{ id: FilterMode; label: string }>
                      )
                        .filter((f) => f.id === 'all' || f.id === 'unread' || !mutedCategories.includes(f.id as NotificationCategory))
                        .map((chip) => {
                          const active = filter === chip.id;
                          return (
                            <button
                              key={chip.id}
                              type="button"
                              onClick={() => setFilter(chip.id)}
                              className={`rounded-full px-3 py-1 text-[12px] font-medium whitespace-nowrap cursor-pointer transition-colors shrink-0 ${
                                active
                                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                  : 'bg-[var(--bg-fill)] text-[var(--text-secondary)] hover:bg-[var(--bg-fill-hover)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {chip.label}
                            </button>
                          );
                        })}
                    </div>

                    {/* Notification Feed */}
                    <div className="flex-1 overflow-y-auto px-3 py-3 flex flex-col gap-1.5 safe-pb">
                      {loading && filteredItems.length === 0 ? (
                        <div className="flex flex-col gap-2 p-2">
                          {[0, 1, 2].map((i) => (
                            <div key={i} className="h-[72px] rounded-[16px] bg-[var(--bg-fill)] animate-pulse" />
                          ))}
                        </div>
                      ) : filteredItems.length > 0 ? (
                        filteredItems.map((item) => {
                          const Icon = getCategoryIcon(item.category);
                          return (
                            <div
                              key={item.id}
                              className={`group relative rounded-[16px] px-3.5 py-3 flex items-start gap-3 transition-colors border ${
                                item.read
                                  ? 'bg-transparent border-transparent hover:bg-[var(--bg-fill)] opacity-75 hover:opacity-100'
                                  : 'bg-[var(--bg-fill)] border-[var(--glass-border-outer)] hover:bg-[var(--bg-fill-hover)]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleOpenNotification(item)}
                                className="flex items-start gap-3 min-w-0 flex-1 text-left cursor-pointer"
                              >
                                <div className="relative shrink-0 mt-0.5">
                                  <div
                                    className={`w-9 h-9 rounded-[11px] flex items-center justify-center ${getCategoryIconTone(
                                      item.severity
                                    )}`}
                                  >
                                    <Icon className="w-[17px] h-[17px]" strokeWidth={1.9} />
                                  </div>
                                  {!item.read ? (
                                    <span
                                      className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[var(--bg-elevated)] ${getSeverityDotClass(
                                        item.severity
                                      )}`}
                                      aria-label="Unread"
                                    />
                                  ) : null}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p
                                    className={`text-[13.5px] leading-snug text-[var(--text-primary)] ${
                                      item.read ? 'font-medium' : 'font-semibold'
                                    }`}
                                  >
                                    {item.title}
                                  </p>
                                  {item.body ? (
                                    <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5 line-clamp-2 leading-snug">
                                      {item.body}
                                    </p>
                                  ) : null}
                                  <div className="flex items-center gap-1.5 mt-1.5 text-[11.5px] text-[var(--text-muted)]">
                                    <span>{CATEGORY_DISPLAY_LABELS[item.category] || item.category}</span>
                                    <span>·</span>
                                    <span className="tabular-nums">{formatRelativeTime(item.createdAt)}</span>
                                  </div>
                                </div>
                              </button>

                              {/* Row Actions */}
                              <div className="flex flex-col gap-1 shrink-0 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void markRead(item, !item.read);
                                  }}
                                  className="w-7 h-7 rounded-full hover:bg-[var(--bg-elevated)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                                  title={item.read ? 'Mark unread' : 'Mark read'}
                                  aria-label={item.read ? 'Mark unread' : 'Mark read'}
                                >
                                  {item.read ? <MailOpen className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleDelete(item);
                                  }}
                                  className="w-7 h-7 rounded-full hover:bg-[var(--status-danger-bg)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                                  title="Dismiss"
                                  aria-label="Dismiss notification"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <div className="py-16 px-6 text-center flex flex-col items-center gap-2 my-auto">
                          <div className="w-12 h-12 rounded-full bg-[var(--bg-fill)] flex items-center justify-center text-[var(--text-muted)] mb-1">
                            <Bell className="w-5 h-5 opacity-70" />
                          </div>
                          <p className="text-[15px] font-semibold text-[var(--text-primary)]">
                            {filter === 'unread' ? 'No unread notifications' : 'You’re all caught up'}
                          </p>
                          <p className="text-[13px] text-[var(--text-muted)] max-w-[260px] leading-relaxed">
                            CRM updates, tasks, appointments, inbox replies, affiliates, billing, and team activity show up here in real time.
                          </p>
                          {filter !== 'all' ? (
                            <button
                              type="button"
                              onClick={() => setFilter('all')}
                              className="glass-btn rounded-full px-4 py-1.5 text-[12.5px] font-medium mt-2 cursor-pointer"
                            >
                              Show all
                            </button>
                          ) : null}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
