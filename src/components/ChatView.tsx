import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  Crown,
  Flag,
  Hash,
  Info,
  Lock,
  Megaphone,
  MessageCircle,
  Pencil,
  Pin,
  Plus,
  Reply,
  Search,
  Send,
  Settings2,
  Shield,
  SmilePlus,
  Trash2,
  Trophy,
  UserMinus,
  UserPlus,
  Users,
  VolumeX,
  X,
} from 'lucide-react';
import {
  buildDemoChatState,
  CHAT_QUICK_REACTIONS,
  chatApi,
  setSelectedChatWorkspace,
  type ChatBan,
  type ChatChannel,
  type ChatMember,
  type ChatMemberRole,
  type ChatMessage,
  type ChatModerationLogEntry,
  type ChatSearchResult,
} from '../services/chatApi';
import type { TeamMember } from '../types';
import {
  DEFAULT_CHAT_WORKSPACE_SETTINGS,
  formatDealCurrency,
  type ChatWorkspaceSettings,
} from '../utils/dealCardFormatting';
import { DealCelebrationCard } from './DealCelebrationCard';
import { DealCardSettingsModal } from './DealCardSettingsModal';
import { EmptyState, Sheet } from './GlassUI';

function initialsOf(name: string) {
  return String(name || '?')
    .trim()
    .split(/\s+/)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('')
    .slice(0, 2) || '?';
}

function formatTime(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function formatDayLabel(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((today - target) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function ChannelIcon({ channel, className = 'w-4 h-4' }: { channel: ChatChannel; className?: string }) {
  if (channel.kind === 'dm') return <MessageCircle className={className} />;
  if (channel.kind === 'announcement') return <Megaphone className={className} />;
  if (channel.isPrivate) return <Lock className={className} />;
  if (channel.kind === 'group') return <Users className={className} />;
  return <Hash className={className} />;
}

function RoleBadge({ role, isOwner }: { role?: string; isOwner?: boolean }) {
  if (isOwner || role === 'owner') {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 px-1.5 py-0.5 text-[10.5px] font-semibold">
        <Crown className="w-2.5 h-2.5" /> Owner
      </span>
    );
  }
  if (role === 'moderator' || role === 'leader') {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] px-1.5 py-0.5 text-[10.5px] font-semibold">
        <Shield className="w-2.5 h-2.5" /> Mod
      </span>
    );
  }
  return null;
}

function renderBodyWithMentions(body: string) {
  const parts = body.split(/(@[A-Za-z0-9._-]+)/g);
  return parts.map((part, idx) => {
    if (/^@[A-Za-z0-9._-]+$/.test(part)) {
      return (
        <span
          key={idx}
          className="rounded-md bg-[var(--accent-soft)] text-[var(--accent)] font-medium px-1 py-0.25"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export function ChatView({
  activeUser,
  team,
  isCloud,
  initialChannelId,
  onInitialChannelHandled,
  onUnreadChange,
  onThreadOpenChange,
  onToast,
}: {
  activeUser: TeamMember;
  team: TeamMember[];
  isCloud: boolean;
  initialChannelId?: string | null;
  onInitialChannelHandled?: () => void;
  onUnreadChange?: (count: number) => void;
  onThreadOpenChange?: (open: boolean) => void;
  onToast?: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const demoSeed = useMemo(() => buildDemoChatState(activeUser, team), [activeUser, team]);

  const [loading, setLoading] = useState(isCloud);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(!isCloud);

  const [workspace, setWorkspace] = useState(demoSeed.workspace);
  const [workspaceOptions, setWorkspaceOptions] = useState<Array<{ ownerUserId: string; agencyName: string; ownerName: string }>>([]);
  const [joinedAsUpline, setJoinedAsUpline] = useState(false);
  const [me, setMe] = useState<{
    userId: string;
    chatRole: ChatMemberRole;
    isWorkspaceOwner: boolean;
    canModerate: boolean;
    activeBan: ChatBan | null;
  }>(demoSeed.me);
  const [channels, setChannels] = useState<ChatChannel[]>(() => (isCloud ? [] : demoSeed.channels));
  const [members, setMembers] = useState<ChatMember[]>(() => (isCloud ? [] : demoSeed.members));
  const [activeBanCount, setActiveBanCount] = useState(0);
  const [messagesByChannel, setMessagesByChannel] = useState<Record<string, ChatMessage[]>>(() =>
    isCloud ? {} : demoSeed.messages
  );
  const [hasMoreByChannel, setHasMoreByChannel] = useState<Record<string, boolean>>({});
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const [activeChannelId, setActiveChannelId] = useState<string | null>(() =>
    isCloud ? null : demoSeed.channels[1]?.id || demoSeed.channels[0]?.id || null
  );
  // On mobile, show channel list until user picks a channel
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [activeTouchMsgId, setActiveTouchMsgId] = useState<string | null>(null);
  const [viewportStyle, setViewportStyle] = useState<{ top: number; height: number; keyboardOpen: boolean } | null>(null);

  useEffect(() => {
    onThreadOpenChange?.(mobileShowThread);
    return () => {
      onThreadOpenChange?.(false);
    };
  }, [mobileShowThread, onThreadOpenChange]);

  // Keep mobile chat thread pinned cleanly above the iOS/Android virtual keyboard
  useEffect(() => {
    if (!mobileShowThread || typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => {
      if (!mq.matches) {
        setViewportStyle(null);
        return;
      }
      const vv = window.visualViewport;
      const height = Math.round(vv?.height || window.innerHeight);
      const top = Math.round(vv?.offsetTop || 0);
      const keyboardOpen = window.innerHeight - height > 120;
      setViewportStyle({ top, height, keyboardOpen });
    };
    const raf = window.requestAnimationFrame(update);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    mq.addEventListener('change', update);
    return () => {
      window.cancelAnimationFrame(raf);
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      mq.removeEventListener('change', update);
    };
  }, [mobileShowThread]);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(null);
  const [typingByChannel, setTypingByChannel] = useState<Record<string, Array<{ userId: string; name: string; ts: number }>>>({});

  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [rightTab, setRightTab] = useState<'members' | 'pins' | 'modlog'>('members');
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 1024px)').matches
      : true
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const activeViewportStyle = mobileShowThread && !isDesktop ? viewportStyle : null;
  const [modLog, setModLog] = useState<ChatModerationLogEntry[]>([]);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [channelSearch, setChannelSearch] = useState('');
  const [showChannelSearch, setShowChannelSearch] = useState(false);

  // Modals / Sheets
  const [createOpen, setCreateOpen] = useState(false);
  const [editChannelOpen, setEditChannelOpen] = useState(false);
  const [dmOpen, setDmOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [muteTarget, setMuteTarget] = useState<ChatMember | null>(null);
  const [reportTarget, setReportTarget] = useState<ChatMessage | null>(null);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [dealSettingsOpen, setDealSettingsOpen] = useState(false);
  const [chatSettings, setChatSettings] = useState<ChatWorkspaceSettings>(
    DEFAULT_CHAT_WORKSPACE_SETTINGS
  );
  const [freshDealIds, setFreshDealIds] = useState<Record<string, boolean>>({});

  // Channel form state
  const [chName, setChName] = useState('');
  const [chDesc, setChDesc] = useState('');
  const [chKind, setChKind] = useState<'channel' | 'group' | 'announcement'>('channel');
  const [chPrivate, setChPrivate] = useState(false);
  const [chReadonly, setChReadonly] = useState(false);
  const [chMemberIds, setChMemberIds] = useState<string[]>([]);

  // DM picker & Global search
  const [dmFilter, setDmFilter] = useState('');
  const [globalQuery, setGlobalQuery] = useState('');
  const [globalResults, setGlobalResults] = useState<ChatSearchResult[]>([]);
  const [searchingGlobal, setSearchingGlobal] = useState(false);

  // Mute & Report forms
  const [muteMinutes, setMuteMinutes] = useState<string>('60');
  const [muteReason, setMuteReason] = useState('');
  const [reportReason, setReportReason] = useState('');

  // @mention autocomplete
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const activeChannelIdRef = useRef<string | null>(activeChannelId);
  useEffect(() => {
    activeChannelIdRef.current = activeChannelId;
  }, [activeChannelId]);

  // Honor deep-link channel selection (from push notification or in-app bell)
  useEffect(() => {
    if (!initialChannelId) return;
    if (channels.some((c) => c.id === initialChannelId)) {
      // oxlint-disable-next-line react/set-state-in-effect -- Apply a notification deep link after server channels become available.
      setActiveChannelId(initialChannelId);
      setMobileShowThread(true);
      onInitialChannelHandled?.();
    }
  }, [initialChannelId, channels, onInitialChannelHandled]);

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) || null,
    [channels, activeChannelId]
  );

  const groupChannels = useMemo(
    () => channels.filter((c) => c.kind !== 'dm'),
    [channels]
  );
  const dmChannels = useMemo(
    () => channels.filter((c) => c.kind === 'dm'),
    [channels]
  );

  const totalUnread = useMemo(
    () => channels.reduce((sum, c) => sum + (c.muted ? 0 : c.unreadCount || 0), 0),
    [channels]
  );

  useEffect(() => {
    onUnreadChange?.(totalUnread);
  }, [totalUnread, onUnreadChange]);

  const memberById = useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members]
  );

  const rawMessages = useMemo(
    () => (activeChannelId ? messagesByChannel[activeChannelId] || [] : []),
    [activeChannelId, messagesByChannel]
  );
  const visibleMessages = useMemo(() => {
    let list = rawMessages;
    if (pinnedOnly) list = list.filter((m) => m.isPinned);
    const q = channelSearch.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (m) =>
          m.body.toLowerCase().includes(q) ||
          m.senderName.toLowerCase().includes(q)
      );
    }
    return list;
  }, [rawMessages, pinnedOnly, channelSearch]);

  const pinnedMessages = useMemo(
    () => rawMessages.filter((m) => m.isPinned),
    [rawMessages]
  );

  const messagesById = useMemo(
    () => new Map(rawMessages.map((m) => [m.id, m])),
    [rawMessages]
  );

  const repliesByParentId = useMemo(() => {
    const map = new Map<string, ChatMessage[]>();
    for (const m of rawMessages) {
      if (!m.parentId) continue;
      const list = map.get(m.parentId) || [];
      list.push(m);
      map.set(m.parentId, list);
    }
    return map;
  }, [rawMessages]);

  const activeTypers = useMemo(() => {
    if (!activeChannelId) return [];
    return (typingByChannel[activeChannelId] || []).filter((t) => t.userId !== me.userId);
  }, [typingByChannel, activeChannelId, me.userId]);

  const mentionSuggestions = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    const list: Array<{ id: string; label: string; insert: string }> = [];
    if (me.canModerate && 'all'.startsWith(q)) {
      list.push({ id: '__all', label: 'all (Notify channel)', insert: 'all' });
    }
    for (const m of members) {
      if (m.id === me.userId) continue;
      if (m.name.toLowerCase().includes(q)) {
        list.push({ id: m.id, label: m.name, insert: m.name.split(/\s+/)[0] });
      }
    }
    return list.slice(0, 5);
  }, [mentionQuery, members, me.canModerate, me.userId]);

  const scrollToBottom = useCallback((instant = false) => {
    requestAnimationFrame(() => {
      scrollEndRef.current?.scrollIntoView({ behavior: instant ? 'auto' : 'smooth', block: 'end' });
    });
  }, []);

  // Load workspace bootstrap (cloud)
  const loadBootstrap = useCallback(async (selectDefault = false) => {
    if (!isCloud) return;
    try {
      setError('');
      const [data, settingsData] = await Promise.all([
        chatApi.bootstrap(),
        chatApi.getSettings().catch(() => null),
      ]);
      setWorkspace(data.workspace);
      setWorkspaceOptions(data.workspaceOptions || []);
      setJoinedAsUpline(Boolean(data.joinedAsUpline));
      setMe(data.me);
      setChannels(data.channels);
      setMembers(data.members);
      setActiveBanCount(data.bans.length);
      if (settingsData?.settings) {
        setChatSettings(settingsData.settings);
      }
      if (selectDefault && !activeChannelIdRef.current && data.channels.length > 0) {
        const preferred =
          data.channels.find((c) => c.slug === 'general') || data.channels[0];
        setActiveChannelId(preferred.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load agency chat.');
    } finally {
      setLoading(false);
    }
  }, [isCloud]);

  useEffect(() => {
    if (isCloud) {
      // oxlint-disable-next-line react/set-state-in-effect -- Bootstrap server chat for the current session.
      void loadBootstrap(true);
    } else {
      setLoading(false);
    }
  }, [isCloud, loadBootstrap]);

  // Load messages when active channel changes
  const loadMessages = useCallback(async (channelId: string, before?: string) => {
    if (!isCloud) return;
    setLoadingMsgs(!before);
    try {
      const data = await chatApi.listMessages(channelId, { before, limit: 50 });
      setMessagesByChannel((prev) => {
        const existing = before ? prev[channelId] || [] : [];
        const merged = before ? [...data.messages, ...existing] : data.messages;
        const seen = new Set<string>();
        const deduped = merged.filter((m) => {
          if (seen.has(m.id)) return false;
          seen.add(m.id);
          return true;
        });
        return { ...prev, [channelId]: deduped };
      });
      setHasMoreByChannel((prev) => ({ ...prev, [channelId]: data.hasMore }));
      if (!before) {
        scrollToBottom(true);
      }
    } catch (err) {
      onToast?.('Could not load messages', err instanceof Error ? err.message : undefined, 'danger');
    } finally {
      setLoadingMsgs(false);
    }
  }, [isCloud, scrollToBottom, onToast]);

  useEffect(() => {
    if (!activeChannelId) return;
    // oxlint-disable-next-line react/set-state-in-effect -- Reset channel-specific composer state and synchronize the newly selected server channel.
    setReplyTo(null);
    setEditingMsg(null);
    setPinnedOnly(false);
    setChannelSearch('');
    setShowChannelSearch(false);

    // Clear unread optimistically
    setChannels((prev) =>
      prev.map((c) => (c.id === activeChannelId ? { ...c, unreadCount: 0 } : c))
    );

    if (isCloud) {
      void loadMessages(activeChannelId);
      void chatApi.markRead(activeChannelId).catch(() => {});
    } else {
      scrollToBottom(true);
    }
  }, [activeChannelId, isCloud, loadMessages, scrollToBottom]);

  // Clear expired typing indicators
  useEffect(() => {
    const iv = setInterval(() => {
      const now = Date.now();
      setTypingByChannel((prev) => {
        let changed = false;
        const next: typeof prev = {};
        for (const [cid, list] of Object.entries(prev)) {
          const kept = list.filter((t) => now - t.ts < 4000);
          if (kept.length !== list.length) changed = true;
          if (kept.length > 0) next[cid] = kept;
        }
        return changed ? next : prev;
      });
    }, 1500);
    return () => clearInterval(iv);
  }, []);

  // Realtime SSE stream + graceful fallback polling
  useEffect(() => {
    if (!isCloud) return;
    let es: EventSource | null = null;
    let closed = false;

    const connect = () => {
      if (closed) return;
      es = new EventSource(chatApi.streamUrl(), { withCredentials: true });
      es.addEventListener('connected', () => setConnected(true));

      es.addEventListener('message.created', (ev) => {
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as {
            channelId: string;
            message: ChatMessage;
          };
          setMessagesByChannel((prev) => {
            const existing = prev[payload.channelId] || [];
            if (existing.some((m) => m.id === payload.message.id)) return prev;
            return { ...prev, [payload.channelId]: [...existing, payload.message] };
          });
          const isActive = activeChannelIdRef.current === payload.channelId;
          const isMine = payload.message.senderId === activeUser.id;
          setChannels((prev) =>
            prev.map((c) => {
              if (c.id !== payload.channelId) return c;
              return {
                ...c,
                lastMessageAt: payload.message.createdAt,
                unreadCount: isActive || isMine ? 0 : (c.unreadCount || 0) + 1,
              };
            })
          );
          if (isActive) {
            scrollToBottom();
            if (!isMine) void chatApi.markRead(payload.channelId).catch(() => {});
          }
          if (payload.message.messageType === 'deal_card') {
            setFreshDealIds((prev) => ({ ...prev, [payload.message.id]: true }));
          }
        } catch {
          // ignore
        }
      });

      es.addEventListener('message.updated', (ev) => {
        try {
          const { channelId, message } = JSON.parse((ev as MessageEvent).data) as {
            channelId: string;
            message: ChatMessage;
          };
          setMessagesByChannel((prev) => ({
            ...prev,
            [channelId]: (prev[channelId] || []).map((m) => (m.id === message.id ? message : m)),
          }));
        } catch {
          // ignore
        }
      });

      es.addEventListener('message.deleted', (ev) => {
        try {
          const { channelId, messageId } = JSON.parse((ev as MessageEvent).data) as {
            channelId: string;
            messageId: string;
          };
          setMessagesByChannel((prev) => ({
            ...prev,
            [channelId]: (prev[channelId] || []).filter((m) => m.id !== messageId),
          }));
        } catch {
          // ignore
        }
      });

      es.addEventListener('message.reaction', (ev) => {
        try {
          const { channelId, messageId, reactions } = JSON.parse((ev as MessageEvent).data) as {
            channelId: string;
            messageId: string;
            reactions: Record<string, string[]>;
          };
          setMessagesByChannel((prev) => ({
            ...prev,
            [channelId]: (prev[channelId] || []).map((m) =>
              m.id === messageId ? { ...m, reactions } : m
            ),
          }));
        } catch {
          // ignore
        }
      });

      es.addEventListener('message.pinned', (ev) => {
        try {
          const { channelId, message } = JSON.parse((ev as MessageEvent).data) as {
            channelId: string;
            message: ChatMessage;
          };
          setMessagesByChannel((prev) => ({
            ...prev,
            [channelId]: (prev[channelId] || []).map((m) => (m.id === message.id ? message : m)),
          }));
        } catch {
          // ignore
        }
      });

      es.addEventListener('channel.created', (ev) => {
        try {
          const { channel } = JSON.parse((ev as MessageEvent).data) as { channel: ChatChannel };
          setChannels((prev) => (prev.some((c) => c.id === channel.id) ? prev : [...prev, channel]));
        } catch {
          // ignore
        }
      });

      es.addEventListener('channel.updated', () => {
        void loadBootstrap(false);
      });

      es.addEventListener('moderation', () => {
        void loadBootstrap(false);
      });

      es.addEventListener('settings.updated', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as {
            settings?: ChatWorkspaceSettings;
          };
          if (data.settings) setChatSettings(data.settings);
        } catch {
          // ignore
        }
      });

      es.addEventListener('typing', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as {
            channelId: string;
            userId: string;
            name: string;
            ts: number;
          };
          setTypingByChannel((prev) => {
            const list = (prev[data.channelId] || []).filter((t) => t.userId !== data.userId);
            return { ...prev, [data.channelId]: [...list, data] };
          });
        } catch {
          // ignore
        }
      });

      es.onerror = () => {
        setConnected(false);
      };
    };

    connect();

    // Fallback polling when stream drops
    const poll = setInterval(() => {
      if (!closed && (!es || es.readyState !== EventSource.OPEN)) {
        void loadBootstrap(false);
        if (activeChannelIdRef.current) {
          void loadMessages(activeChannelIdRef.current);
        }
      }
    }, 12_000);

    return () => {
      closed = true;
      clearInterval(poll);
      es?.close();
    };
  }, [isCloud, activeUser.id, loadBootstrap, loadMessages, scrollToBottom]);

  // Load moderation log when Mod Log tab opens
  useEffect(() => {
    if (!isCloud || !rightPanelOpen || rightTab !== 'modlog' || !me.canModerate) return;
    void chatApi
      .moderationLog()
      .then((d) => setModLog(d.entries))
      .catch(() => {});
  }, [isCloud, rightPanelOpen, rightTab, me.canModerate]);

  // Send or Edit Message
  const handleSend = async () => {
    const body = draft.trim();
    if (!body || !activeChannel || sending) return;

    if (editingMsg) {
      setSending(true);
      try {
        if (isCloud) {
          const { message } = await chatApi.editMessage(editingMsg.id, body);
          setMessagesByChannel((prev) => ({
            ...prev,
            [activeChannel.id]: (prev[activeChannel.id] || []).map((m) =>
              m.id === message.id ? message : m
            ),
          }));
        } else {
          setMessagesByChannel((prev) => ({
            ...prev,
            [activeChannel.id]: (prev[activeChannel.id] || []).map((m) =>
              m.id === editingMsg.id
                ? { ...m, body, editedAt: new Date().toISOString() }
                : m
            ),
          }));
        }
        setEditingMsg(null);
        setDraft('');
      } catch (err) {
        onToast?.('Could not edit message', err instanceof Error ? err.message : undefined, 'danger');
      } finally {
        setSending(false);
      }
      return;
    }

    setSending(true);
    try {
      if (isCloud) {
        const { message } = await chatApi.sendMessage(activeChannel.id, body, replyTo?.id || null);
        setMessagesByChannel((prev) => {
          const existing = prev[activeChannel.id] || [];
          if (existing.some((m) => m.id === message.id)) return prev;
          return { ...prev, [activeChannel.id]: [...existing, message] };
        });
      } else {
        const demoMsg: ChatMessage = {
          id: `demo-msg-${Date.now()}`,
          channelId: activeChannel.id,
          workspaceOwnerId: workspace.ownerUserId,
          senderId: me.userId,
          senderName: activeUser.name,
          senderRole: me.chatRole,
          parentId: replyTo?.id || null,
          body,
          reactions: {},
          isPinned: false,
          pinnedBy: null,
          pinnedAt: null,
          editedAt: null,
          deletedAt: null,
          deletedBy: null,
          createdAt: new Date().toISOString(),
        };
        setMessagesByChannel((prev) => ({
          ...prev,
          [activeChannel.id]: [...(prev[activeChannel.id] || []), demoMsg],
        }));
      }
      setDraft('');
      setReplyTo(null);
      setMentionQuery(null);
      scrollToBottom();
    } catch (err) {
      onToast?.('Message failed', err instanceof Error ? err.message : undefined, 'danger');
    } finally {
      setSending(false);
    }
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    const match = val.match(/(?:^|\s)@([A-Za-z0-9._-]{0,20})$/);
    setMentionQuery(match ? match[1] : null);
    if (isCloud && activeChannel && val.trim().length > 0) {
      void chatApi.typing(activeChannel.id);
    }
  };

  const insertMention = (token: string) => {
    setDraft((prev) => prev.replace(/@([A-Za-z0-9._-]{0,20})$/, `@${token} `));
    setMentionQuery(null);
    composerRef.current?.focus();
  };

  const handleDeleteMessage = async (msg: ChatMessage) => {
    if (!window.confirm('Delete this message?')) return;
    try {
      if (isCloud) {
        await chatApi.deleteMessage(msg.id);
      }
      setMessagesByChannel((prev) => ({
        ...prev,
        [msg.channelId]: (prev[msg.channelId] || []).filter((m) => m.id !== msg.id),
      }));
    } catch (err) {
      onToast?.('Delete failed', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const handleTogglePin = async (msg: ChatMessage) => {
    const nextPinned = !msg.isPinned;
    try {
      if (isCloud) {
        const { message } = await chatApi.pinMessage(msg.id, nextPinned);
        setMessagesByChannel((prev) => ({
          ...prev,
          [msg.channelId]: (prev[msg.channelId] || []).map((m) =>
            m.id === message.id ? message : m
          ),
        }));
      } else {
        setMessagesByChannel((prev) => ({
          ...prev,
          [msg.channelId]: (prev[msg.channelId] || []).map((m) =>
            m.id === msg.id ? { ...m, isPinned: nextPinned } : m
          ),
        }));
      }
      onToast?.(nextPinned ? 'Message pinned' : 'Message unpinned', undefined, 'success');
    } catch (err) {
      onToast?.('Could not update pin', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const handleToggleReaction = async (msg: ChatMessage, emoji: string) => {
    setReactionPickerMsgId(null);
    try {
      if (isCloud) {
        const { reactions } = await chatApi.toggleReaction(msg.id, emoji);
        setMessagesByChannel((prev) => ({
          ...prev,
          [msg.channelId]: (prev[msg.channelId] || []).map((m) =>
            m.id === msg.id ? { ...m, reactions } : m
          ),
        }));
      } else {
        setMessagesByChannel((prev) => ({
          ...prev,
          [msg.channelId]: (prev[msg.channelId] || []).map((m) => {
            if (m.id !== msg.id) return m;
            const next = { ...m.reactions };
            const arr = Array.isArray(next[emoji]) ? [...next[emoji]] : [];
            const idx = arr.indexOf(me.userId);
            if (idx >= 0) arr.splice(idx, 1);
            else arr.push(me.userId);
            if (arr.length === 0) delete next[emoji];
            else next[emoji] = arr;
            return { ...m, reactions: next };
          }),
        }));
      }
    } catch (err) {
      onToast?.('Reaction failed', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const handleToggleMuteChannel = async () => {
    if (!activeChannel) return;
    const nextMuted = !activeChannel.muted;
    setChannels((prev) =>
      prev.map((c) => (c.id === activeChannel.id ? { ...c, muted: nextMuted } : c))
    );
    if (isCloud) {
      try {
        await chatApi.setChannelMute(activeChannel.id, nextMuted);
      } catch (err) {
        onToast?.('Could not update mute', err instanceof Error ? err.message : undefined, 'danger');
      }
    }
    onToast?.(
      nextMuted ? `Muted #${activeChannel.name}` : `Unmuted #${activeChannel.name}`,
      undefined,
      'info'
    );
  };

  const openCreateModal = () => {
    setChName('');
    setChDesc('');
    setChKind('channel');
    setChPrivate(false);
    setChReadonly(false);
    setChMemberIds([]);
    setCreateOpen(true);
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (chName.trim().length < 2) {
      onToast?.('Name too short', 'Enter at least 2 characters.', 'warning');
      return;
    }
    try {
      if (isCloud) {
        const { channel } = await chatApi.createChannel({
          name: chName.trim(),
          description: chDesc.trim(),
          kind: chKind,
          isPrivate: chPrivate,
          isReadonly: chReadonly,
          memberIds: chPrivate ? chMemberIds : [],
        });
        setChannels((prev) => (prev.some((c) => c.id === channel.id) ? prev : [...prev, channel]));
        setActiveChannelId(channel.id);
        setMobileShowThread(true);
      } else {
        const slug = chName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const created: ChatChannel = {
          id: `demo-ch-${Date.now()}`,
          workspaceOwnerId: workspace.ownerUserId,
          slug,
          name: chName.trim(),
          description: chDesc.trim(),
          kind: chKind,
          isPrivate: chPrivate,
          isReadonly: chReadonly,
          dmKey: null,
          createdBy: me.userId,
          archivedAt: null,
          lastMessageAt: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          muted: false,
          lastReadAt: new Date().toISOString(),
          memberRole: 'owner',
          unreadCount: 0,
          memberIds: chPrivate ? [me.userId, ...chMemberIds] : members.map((m) => m.id),
          peerUser: null,
        };
        setChannels((prev) => [...prev, created]);
        setActiveChannelId(created.id);
        setMobileShowThread(true);
      }
      setCreateOpen(false);
      onToast?.(`Created #${chName.trim()}`, undefined, 'success');
    } catch (err) {
      onToast?.('Could not create channel', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const openEditChannel = () => {
    if (!activeChannel) return;
    setChName(activeChannel.name);
    setChDesc(activeChannel.description);
    setChPrivate(activeChannel.isPrivate);
    setChReadonly(activeChannel.isReadonly);
    setEditChannelOpen(true);
  };

  const handleSaveChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChannel) return;
    try {
      if (isCloud) {
        const { channel } = await chatApi.updateChannel(activeChannel.id, {
          name: chName.trim(),
          description: chDesc.trim(),
          isPrivate: chPrivate,
          isReadonly: chReadonly,
        });
        setChannels((prev) =>
          prev.map((c) => (c.id === channel.id ? { ...c, ...channel } : c))
        );
      } else {
        setChannels((prev) =>
          prev.map((c) =>
            c.id === activeChannel.id
              ? { ...c, name: chName.trim(), description: chDesc.trim(), isPrivate: chPrivate, isReadonly: chReadonly }
              : c
          )
        );
      }
      setEditChannelOpen(false);
      onToast?.('Channel updated', undefined, 'success');
    } catch (err) {
      onToast?.('Update failed', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const handleArchiveChannel = async () => {
    if (!activeChannel) return;
    if (!window.confirm(`Archive #${activeChannel.name}? Members will no longer see it.`)) return;
    try {
      if (isCloud) {
        await chatApi.updateChannel(activeChannel.id, { archived: true });
      }
      setChannels((prev) => prev.filter((c) => c.id !== activeChannel.id));
      setEditChannelOpen(false);
      setActiveChannelId(null);
      setMobileShowThread(false);
      onToast?.(`Archived #${activeChannel.name}`, undefined, 'info');
    } catch (err) {
      onToast?.('Archive failed', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const handleOpenDm = async (member: ChatMember) => {
    setDmOpen(false);
    try {
      if (isCloud) {
        const { channel } = await chatApi.openDm(member.id);
        setChannels((prev) => (prev.some((c) => c.id === channel.id) ? prev : [...prev, channel]));
        setActiveChannelId(channel.id);
        setMobileShowThread(true);
      } else {
        const existing = dmChannels.find((c) => c.peerUser?.id === member.id);
        if (existing) {
          setActiveChannelId(existing.id);
        } else {
          const dm: ChatChannel = {
            id: `demo-dm-${member.id}`,
            workspaceOwnerId: workspace.ownerUserId,
            slug: `dm-${member.id}`,
            name: member.name,
            description: '',
            kind: 'dm',
            isPrivate: true,
            isReadonly: false,
            dmKey: [me.userId, member.id].sort().join('::'),
            createdBy: me.userId,
            archivedAt: null,
            lastMessageAt: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            muted: false,
            lastReadAt: new Date().toISOString(),
            memberRole: 'member',
            unreadCount: 0,
            memberIds: [me.userId, member.id],
            peerUser: member,
          };
          setChannels((prev) => [...prev, dm]);
          setActiveChannelId(dm.id);
        }
        setMobileShowThread(true);
      }
    } catch (err) {
      onToast?.('Could not open DM', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const handleRunGlobalSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = globalQuery.trim();
    if (q.length < 2) return;
    setSearchingGlobal(true);
    try {
      if (isCloud) {
        const { results } = await chatApi.search(q);
        setGlobalResults(results);
      } else {
        const lower = q.toLowerCase();
        const results: ChatSearchResult[] = [];
        for (const ch of channels) {
          for (const m of messagesByChannel[ch.id] || []) {
            if (
              m.body.toLowerCase().includes(lower) ||
              m.senderName.toLowerCase().includes(lower)
            ) {
              results.push({ ...m, channelName: ch.name, channelKind: ch.kind });
            }
          }
        }
        setGlobalResults(results);
      }
    } finally {
      setSearchingGlobal(false);
    }
  };

  const handleConfirmMute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!muteTarget) return;
    const mins = muteMinutes === 'permanent' ? null : Number(muteMinutes);
    try {
      if (isCloud) {
        await chatApi.muteMember(muteTarget.id, mins, muteReason.trim());
        await loadBootstrap(false);
      } else {
        setMembers((prev) =>
          prev.map((m) => (m.id === muteTarget.id ? { ...m, isMuted: true } : m))
        );
      }
      onToast?.(`Muted ${muteTarget.name}`, undefined, 'warning');
      setMuteTarget(null);
      setMuteReason('');
    } catch (err) {
      onToast?.('Could not mute member', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const handleUnmute = async (member: ChatMember) => {
    try {
      if (isCloud) {
        await chatApi.unmuteMember(member.id);
        await loadBootstrap(false);
      } else {
        setMembers((prev) =>
          prev.map((m) => (m.id === member.id ? { ...m, isMuted: false, mutedUntil: null } : m))
        );
      }
      onToast?.(`Unmuted ${member.name}`, undefined, 'success');
    } catch (err) {
      onToast?.('Could not unmute member', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget) return;
    try {
      if (isCloud) {
        await chatApi.reportMessage(reportTarget.id, reportReason.trim() || 'Flagged for review');
      }
      onToast?.('Report submitted', 'Agency moderators have been notified.', 'success');
      setReportTarget(null);
      setReportReason('');
    } catch (err) {
      onToast?.('Report failed', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const handleAddMembers = async (userIds: string[]) => {
    if (!activeChannel || userIds.length === 0) return;
    try {
      if (isCloud) {
        await chatApi.addMembers(activeChannel.id, userIds);
        await loadBootstrap(false);
      } else {
        setChannels((prev) =>
          prev.map((c) =>
            c.id === activeChannel.id
              ? { ...c, memberIds: Array.from(new Set([...c.memberIds, ...userIds])) }
              : c
          )
        );
      }
      setAddMemberOpen(false);
      onToast?.('Members updated', undefined, 'success');
    } catch (err) {
      onToast?.('Could not add members', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const handleRemoveFromGroup = async (userId: string) => {
    if (!activeChannel) return;
    try {
      if (isCloud) {
        await chatApi.removeMember(activeChannel.id, userId);
        await loadBootstrap(false);
      } else {
        setChannels((prev) =>
          prev.map((c) =>
            c.id === activeChannel.id
              ? { ...c, memberIds: c.memberIds.filter((id) => id !== userId) }
              : c
          )
        );
      }
      onToast?.('Member removed from group', undefined, 'info');
    } catch (err) {
      onToast?.('Could not remove member', err instanceof Error ? err.message : undefined, 'danger');
    }
  };

  const canPostHere = useMemo(() => {
    if (!activeChannel) return false;
    if (me.activeBan && !me.isWorkspaceOwner) return false;
    if (activeChannel.isReadonly && !me.canModerate && activeChannel.memberRole !== 'moderator') {
      return false;
    }
    return true;
  }, [activeChannel, me]);

  const channelMembers = useMemo(() => {
    if (!activeChannel) return [];
    if (activeChannel.kind === 'dm' || activeChannel.isPrivate) {
      const set = new Set(activeChannel.memberIds);
      return members.filter((m) => set.has(m.id));
    }
    return members;
  }, [activeChannel, members]);

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full min-h-0">
      {/* Workspace header */}
      <div className="px-4 py-3.5 border-b border-[var(--divider)] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-[15.5px] font-semibold tracking-tight truncate text-[var(--text-primary)]">
              {workspace.agencyName}
            </h2>
            <span
              title={connected ? 'Live updates connected' : 'Syncing via polling'}
              className={`w-2 h-2 rounded-full shrink-0 ${
                connected ? 'bg-emerald-500' : 'bg-amber-400 animate-pulse'
              }`}
            />
          </div>
          <p className="text-[11.5px] text-[var(--text-muted)] truncate mt-0.5">
            {members.length} team {members.length === 1 ? 'member' : 'members'} ·{' '}
            {me.isWorkspaceOwner ? 'Owner' : me.canModerate ? 'Moderator' : 'Member'}
          </p>
          {workspaceOptions.length > 0 && (
            <select
              aria-label="Choose or join a downline agency chat"
              value={workspace.ownerUserId}
              onChange={(event) => {
                const ownerId = event.target.value;
                setSelectedChatWorkspace(ownerId === activeUser.id ? null : ownerId);
                setChannels([]);
                setActiveChannelId(null);
                setMessagesByChannel({});
                void loadBootstrap(true);
              }}
              className="mt-2 max-w-full rounded-lg border border-[var(--divider)] bg-[var(--bg-card)] px-2 py-1 text-xs text-[var(--text-primary)]"
            >
              <option value={workspace.ownerUserId}>{workspace.agencyName}</option>
              {workspaceOptions.map((option) => (
                <option key={option.ownerUserId} value={option.ownerUserId}>{option.agencyName}</option>
              ))}
            </select>
          )}
          {joinedAsUpline && <p className="text-[10px] text-[var(--accent)] mt-1">You joined as the agency upline</p>}
          {joinedAsUpline && (
            <button type="button" className="mt-1 text-left text-[11px] font-semibold text-[var(--accent)] hover:opacity-75" onClick={async () => {
              try { const result = await chatApi.joinWorkspace(workspace.ownerUserId); await loadBootstrap(true); onToast?.('Joined agency chat', `You joined as the upline. ${result.channelCount} channels are available.`, 'success'); }
              catch (err) { onToast?.('Could not join agency chat', err instanceof Error ? err.message : undefined, 'danger'); }
            }}>Join as upline</button>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setDealSettingsOpen(true)}
            className="w-11 h-11 md:w-8 md:h-8 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-emerald-600 dark:text-emerald-400 cursor-pointer shrink-0 transition-colors"
            aria-label="CRM deal card and privacy settings"
            title="Deal cards & privacy"
          >
            <Trophy className="w-4 h-4 md:w-3.5 md:h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setGlobalQuery('');
              setGlobalResults([]);
              setSearchOpen(true);
            }}
            className="w-11 h-11 md:w-8 md:h-8 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer shrink-0 transition-colors"
            aria-label="Search agency chat"
            title="Search messages"
          >
            <Search className="w-4 h-4 md:w-3.5 md:h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable channel + DM lists */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-2.5 py-3 space-y-5">
        {/* Channels */}
        <div>
          <div className="px-2 pb-1.5 flex items-center justify-between">
            <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
              Channels
            </span>
            {me.canModerate ? (
              <button
                type="button"
                onClick={openCreateModal}
                className="w-10 h-10 md:w-6 md:h-6 -my-2 md:my-0 rounded-full hover:bg-[var(--bg-fill)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                aria-label="Create channel or group"
                title="Create channel or group"
              >
                <Plus className="w-4 h-4 md:w-3.5 md:h-3.5" />
              </button>
            ) : null}
          </div>
          <div className="space-y-0.5">
            {groupChannels.map((ch) => {
              const active = ch.id === activeChannelId;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => {
                    setActiveChannelId(ch.id);
                    setMobileShowThread(true);
                  }}
                  className={`w-full min-h-[44px] md:min-h-0 rounded-[12px] md:rounded-[11px] px-3 md:px-2.5 py-2.5 md:py-2 flex items-center justify-between gap-2 text-[15px] md:text-[13.5px] transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)] font-medium'
                  }`}
                >
                  <span className="flex items-center gap-2.5 md:gap-2 min-w-0">
                    <ChannelIcon
                      channel={ch}
                      className={`w-4 h-4 shrink-0 ${active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`}
                    />
                    <span className={`truncate ${ch.muted ? 'opacity-60' : ''}`}>{ch.name}</span>
                    {ch.muted ? <BellOff className="w-3.5 h-3.5 md:w-3 md:h-3 shrink-0 opacity-50" /> : null}
                  </span>
                  {ch.unreadCount > 0 && !active ? (
                    <span className="rounded-full bg-[var(--accent)] text-[var(--accent-fg)] px-2 md:px-1.5 min-w-[22px] md:min-w-[19px] h-[22px] md:h-[19px] text-[12px] md:text-[11px] font-semibold flex items-center justify-center tabular-nums shrink-0">
                      {ch.unreadCount > 99 ? '99+' : ch.unreadCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* Direct Messages */}
        <div>
          <div className="px-2 pb-1.5 flex items-center justify-between">
            <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
              Direct Messages
            </span>
            <button
              type="button"
              onClick={() => {
                setDmFilter('');
                setDmOpen(true);
              }}
              className="w-10 h-10 md:w-6 md:h-6 -my-2 md:my-0 rounded-full hover:bg-[var(--bg-fill)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
              aria-label="New direct message"
              title="New direct message"
            >
              <Plus className="w-4 h-4 md:w-3.5 md:h-3.5" />
            </button>
          </div>
          {dmChannels.length === 0 ? (
            <button
              type="button"
              onClick={() => {
                setDmFilter('');
                setDmOpen(true);
              }}
              className="w-full min-h-[44px] md:min-h-0 rounded-[12px] px-3 md:px-2.5 py-2.5 md:py-2 text-left text-[14px] md:text-[12.5px] text-[var(--text-muted)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              + Message a teammate
            </button>
          ) : (
            <div className="space-y-0.5">
              {dmChannels.map((dm) => {
                const active = dm.id === activeChannelId;
                const peer = dm.peerUser || { name: dm.name, avatarData: '' };
                return (
                  <button
                    key={dm.id}
                    type="button"
                    onClick={() => {
                      setActiveChannelId(dm.id);
                      setMobileShowThread(true);
                    }}
                    className={`w-full min-h-[44px] md:min-h-0 rounded-[12px] md:rounded-[11px] px-3 md:px-2.5 py-2.5 md:py-2 flex items-center justify-between gap-2 text-[15px] md:text-[13.5px] transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)] font-medium'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 md:gap-2 min-w-0">
                      <span className="w-7 h-7 md:w-6 md:h-6 rounded-full bg-[var(--bg-fill-hover)] flex items-center justify-center text-[11px] md:text-[10.5px] font-semibold overflow-hidden shrink-0">
                        {peer.avatarData ? (
                          <img src={peer.avatarData} alt="" className="w-full h-full object-cover" />
                        ) : (
                          initialsOf(peer.name)
                        )}
                      </span>
                      <span className="truncate">{peer.name}</span>
                    </span>
                    {dm.unreadCount > 0 && !active ? (
                      <span className="rounded-full bg-[var(--accent)] text-[var(--accent-fg)] px-2 md:px-1.5 min-w-[22px] md:min-w-[19px] h-[22px] md:h-[19px] text-[12px] md:text-[11px] font-semibold flex items-center justify-center tabular-nums shrink-0">
                        {dm.unreadCount > 99 ? '99+' : dm.unreadCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Footer note */}
      <div className="px-4 py-2.5 border-t border-[var(--divider)] text-[11px] text-[var(--text-muted)] flex items-center justify-between shrink-0">
        <span className="inline-flex items-center gap-1.5">
          <Lock className="w-3 h-3" /> Agency-isolated
        </span>
        <span>{connected ? 'Realtime' : 'Polling'}</span>
      </div>
    </div>
  );

  const renderRightDrawerContent = () => (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-3 py-2.5 border-b border-[var(--divider)] flex items-center gap-1 shrink-0">
        {(['members', 'pins', ...(me.canModerate ? ['modlog'] : [])] as Array<'members' | 'pins' | 'modlog'>).map(
          (t) => (
            <button
              key={t}
              type="button"
              onClick={() => setRightTab(t)}
              className={`flex-1 min-h-[40px] md:min-h-0 rounded-[10px] md:rounded-[9px] px-2 py-2 md:py-1.5 text-[12.5px] md:text-[12px] font-medium transition-colors cursor-pointer ${
                rightTab === t
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t === 'members'
                ? `Members (${channelMembers.length})`
                : t === 'pins'
                ? `Pins (${pinnedMessages.length})`
                : activeBanCount > 0
                ? `Mod (${activeBanCount})`
                : 'Mod Log'}
            </button>
          )
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {rightTab === 'members' ? (
          <>
            {activeChannel && activeChannel.kind !== 'dm' && me.isWorkspaceOwner ? (
              <button
                type="button"
                onClick={() => {
                  setChMemberIds(activeChannel.memberIds);
                  setAddMemberOpen(true);
                }}
                className="w-full glass-btn rounded-[12px] px-3 py-2 text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer mb-2"
              >
                <UserPlus className="w-3.5 h-3.5" /> Manage chat members
              </button>
            ) : null}

            {channelMembers.map((m) => (
              <div
                key={m.id}
                className="rounded-[13px] px-2.5 py-2 hover:bg-[var(--bg-fill)] transition-colors flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-[var(--bg-fill-hover)] flex items-center justify-center text-[11px] font-semibold overflow-hidden shrink-0">
                    {m.avatarData ? (
                      <img src={m.avatarData} alt="" className="w-full h-full object-cover" />
                    ) : (
                      initialsOf(m.name)
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-[13px] font-medium truncate text-[var(--text-primary)]">
                        {m.name}
                      </p>
                      <RoleBadge role={m.role} isOwner={m.isWorkspaceOwner} />
                    </div>
                    {m.isMuted ? (
                      <p className="text-[11px] text-[var(--status-danger)] flex items-center gap-1">
                        <VolumeX className="w-3 h-3" /> Muted
                      </p>
                    ) : (
                      <p className="text-[11px] text-[var(--text-muted)] truncate">{m.email}</p>
                    )}
                  </div>
                </div>
                {m.id !== me.userId ? (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleOpenDm(m)}
                      className="w-7 h-7 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                      title={`Message ${m.name}`}
                      aria-label={`Message ${m.name}`}
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                    </button>
                    {me.canModerate && !m.isWorkspaceOwner ? (
                      m.isMuted ? (
                        <button
                          type="button"
                          onClick={() => void handleUnmute(m)}
                          className="w-7 h-7 rounded-full hover:bg-emerald-500/15 flex items-center justify-center text-emerald-600 dark:text-emerald-400 cursor-pointer"
                          title={`Unmute ${m.name}`}
                          aria-label={`Unmute ${m.name}`}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setMuteTarget(m);
                            setMuteMinutes('60');
                            setMuteReason('');
                          }}
                          className="w-7 h-7 rounded-full hover:bg-amber-500/15 flex items-center justify-center text-amber-600 dark:text-amber-400 cursor-pointer"
                          title={`Mute ${m.name}`}
                          aria-label={`Mute ${m.name}`}
                        >
                          <VolumeX className="w-3.5 h-3.5" />
                        </button>
                      )
                    ) : null}
                    {me.canModerate &&
                    activeChannel?.isPrivate &&
                    activeChannel.kind !== 'dm' &&
                    !m.isWorkspaceOwner ? (
                      <button
                        type="button"
                        onClick={() => void handleRemoveFromGroup(m.id)}
                        className="w-7 h-7 rounded-full hover:bg-rose-500/15 flex items-center justify-center text-[var(--status-danger)] cursor-pointer"
                        title={`Remove ${m.name} from group`}
                        aria-label={`Remove ${m.name} from group`}
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ))}
          </>
        ) : rightTab === 'pins' ? (
          pinnedMessages.length === 0 ? (
            <p className="text-[12.5px] text-[var(--text-muted)] text-center py-8 px-3">
              No pinned messages in this channel yet.
            </p>
          ) : (
            pinnedMessages.map((pm) => (
              <div
                key={pm.id}
                className="rounded-[14px] border border-[var(--divider)] bg-[var(--bg-fill)] p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[var(--text-primary)] truncate">
                    {pm.senderName}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                    {formatTime(pm.createdAt)}
                  </span>
                </div>
                <p className="text-[12.5px] text-[var(--text-secondary)] whitespace-pre-wrap break-words leading-relaxed">
                  {pm.body}
                </p>
                {me.canModerate || activeChannel?.kind === 'dm' ? (
                  <button
                    type="button"
                    onClick={() => void handleTogglePin(pm)}
                    className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Unpin
                  </button>
                ) : null}
              </div>
            ))
          )
        ) : modLog.length === 0 ? (
          <p className="text-[12.5px] text-[var(--text-muted)] text-center py-8 px-3">
            No moderation events recorded yet.
          </p>
        ) : (
          modLog.map((entry) => (
            <div
              key={entry.id}
              className="rounded-[13px] border border-[var(--divider)] bg-[var(--bg-fill)] p-2.5 space-y-0.5 text-[12px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-primary)]">{entry.action}</span>
                <span className="text-[10.5px] text-[var(--text-muted)]">
                  {entry.createdAt ? formatDayLabel(entry.createdAt) : ''}
                </span>
              </div>
              <p className="text-[var(--text-secondary)]">
                By {entry.actorName || 'System'}
                {entry.reason ? ` · ${entry.reason}` : ''}
              </p>
            </div>
          ))
        )}
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="glass-surface rounded-[24px] h-[calc(100dvh-11rem)] flex items-center justify-center">
        <p className="text-[14px] text-[var(--text-muted)]">Loading agency team chat…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="glass-surface rounded-[24px] p-8">
        <EmptyState
          icon={<MessageCircle className="w-8 h-8" />}
          title="Could not open Agency Chat"
          description={error}
          action={
            <button
              type="button"
              onClick={() => void loadBootstrap(true)}
              className="primary-glass-btn rounded-full px-4 py-2 text-[13px] font-semibold cursor-pointer"
            >
              Try again
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className={mobileShowThread ? 'md:space-y-3 md:animate-in' : 'animate-in space-y-3'}>
      {/* Compact Page Title Bar (hidden on mobile inside an active thread for native full-screen focus) */}
      <div className={`${mobileShowThread ? 'hidden md:flex' : 'flex'} flex-wrap items-center justify-between gap-3`}>
        <div>
          <h1 className="type-title-1 flex items-center gap-2.5">
            Agency Chat
            {totalUnread > 0 ? (
              <span className="rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums text-[var(--accent-fg)]">
                {totalUnread}
              </span>
            ) : null}
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
            Private channels, team groups, announcements &amp; direct messages inside your agency.
          </p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => {
              setDmFilter('');
              setDmOpen(true);
            }}
            className="glass-btn flex-1 sm:flex-initial justify-center rounded-full px-4 h-11 md:h-auto md:py-2 text-[13px] md:text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <MessageCircle className="w-4 h-4 md:w-3.5 md:h-3.5" /> New DM
          </button>
          {me.canModerate ? (
            <button
              type="button"
              onClick={openCreateModal}
              className="primary-glass-btn flex-1 sm:flex-initial justify-center rounded-full px-4 h-11 md:h-auto md:py-2 text-[13px] md:text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4 md:w-3.5 md:h-3.5" /> New Channel
            </button>
          ) : null}
        </div>
      </div>

      {/* Main Liquid Glass Multi-Pane Shell — full-screen keyboard-aware on mobile thread */}
      <div
        className={`flex overflow-hidden ${
          mobileShowThread
            ? 'fixed inset-x-0 z-[70] bg-[var(--bg-base)] md:static md:z-auto md:glass-surface md:rounded-[24px] md:h-[calc(100dvh-12.5rem)] md:min-h-[460px]'
            : 'glass-surface rounded-[24px] min-h-[420px] max-h-[calc(100dvh-16rem)] md:max-h-none md:h-[calc(100dvh-12.5rem)] md:min-h-[460px]'
        }`}
        style={
          activeViewportStyle
            ? { top: `${activeViewportStyle.top}px`, height: `${activeViewportStyle.height}px` }
            : mobileShowThread
            ? { top: 0, height: '100dvh' }
            : undefined
        }
      >
        {/* Left Rail — Channels & DMs */}
        <aside
          className={`${
            mobileShowThread ? 'hidden md:flex' : 'flex'
          } w-full md:w-[248px] lg:w-[264px] shrink-0 flex-col border-r border-[var(--divider)] bg-[var(--glass-bg-subtle)]`}
        >
          {renderSidebarContent()}
        </aside>

        {/* Center Pane — Conversation */}
        <section
          className={`${
            mobileShowThread ? 'flex' : 'hidden md:flex'
          } flex-1 min-w-0 flex-col bg-transparent`}
        >
          {!activeChannel ? (
            <div className="flex-1 flex items-center justify-center p-6">
              <EmptyState
                icon={<MessageCircle className="w-8 h-8" />}
                title="Select a channel or teammate"
                description="Pick a channel from the left or start a direct message with someone in your agency."
              />
            </div>
          ) : (
            <>
              {/* Channel Header — spacious & readable on iPhone */}
              <header className="px-2.5 md:px-5 pb-2.5 mobile-chat-header md:py-3 border-b border-[var(--divider)] flex items-center justify-between gap-2 shrink-0 bg-[var(--bg-base)] md:bg-[var(--glass-bg)] md:backdrop-blur-md">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileShowThread(false);
                      setActiveTouchMsgId(null);
                    }}
                    className="md:hidden w-11 h-11 rounded-full hover:bg-[var(--bg-fill)] active:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-primary)] shrink-0 cursor-pointer"
                    aria-label="Back to channels"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <div className="hidden sm:flex w-8 h-8 rounded-[10px] bg-[var(--bg-fill)] items-center justify-center text-[var(--text-secondary)] shrink-0">
                    <ChannelIcon channel={activeChannel} className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <ChannelIcon channel={activeChannel} className="w-4 h-4 text-[var(--text-muted)] sm:hidden shrink-0" />
                      <h2 className="text-[16px] md:text-[14.5px] font-semibold truncate text-[var(--text-primary)]">
                        {activeChannel.kind === 'dm'
                          ? activeChannel.peerUser?.name || activeChannel.name
                          : activeChannel.name}
                      </h2>
                      {activeChannel.isReadonly ? (
                        <span className="hidden sm:inline-flex rounded-full bg-[var(--pill-bg)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)] shrink-0">
                          Read-only
                        </span>
                      ) : null}
                      {activeChannel.isPrivate && activeChannel.kind !== 'dm' ? (
                        <span className="hidden sm:inline-flex rounded-full bg-[var(--pill-bg)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)] shrink-0">
                          Private
                        </span>
                      ) : null}
                    </div>
                    {activeChannel.description || activeChannel.isReadonly ? (
                      <p className="text-[12px] text-[var(--text-muted)] truncate">
                        {activeChannel.isReadonly ? 'Read-only · ' : ''}
                        {activeChannel.description || `${channelMembers.length} members`}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center gap-0.5 md:gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowChannelSearch((v) => !v)}
                    className={`w-11 h-11 md:w-8 md:h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                      showChannelSearch
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'hover:bg-[var(--bg-fill)] text-[var(--text-secondary)]'
                    }`}
                    title="Filter messages"
                    aria-label="Filter messages"
                  >
                    <Search className="w-[18px] h-[18px] md:w-4 md:h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPinnedOnly((v) => !v)}
                    className={`hidden md:flex w-8 h-8 rounded-full items-center justify-center transition-colors cursor-pointer ${
                      pinnedOnly
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'hover:bg-[var(--bg-fill)] text-[var(--text-secondary)]'
                    }`}
                    title="Show pinned messages"
                    aria-label="Show pinned messages"
                  >
                    <Pin className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleMuteChannel()}
                    className={`hidden md:flex w-8 h-8 rounded-full items-center justify-center transition-colors cursor-pointer ${
                      activeChannel.muted
                        ? 'bg-[var(--status-warn-bg)] text-[var(--status-warn)]'
                        : 'hover:bg-[var(--bg-fill)] text-[var(--text-secondary)]'
                    }`}
                    title={activeChannel.muted ? 'Unmute channel' : 'Mute channel'}
                    aria-label={activeChannel.muted ? 'Unmute channel' : 'Mute channel'}
                  >
                    {activeChannel.muted ? <BellOff className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
                  </button>
                  {me.canModerate && activeChannel.kind !== 'dm' ? (
                    <button
                      type="button"
                      onClick={openEditChannel}
                      className="hidden md:flex w-8 h-8 rounded-full hover:bg-[var(--bg-fill)] items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                      title="Channel settings"
                      aria-label="Channel settings"
                    >
                      <Settings2 className="w-4 h-4" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setRightPanelOpen((v) => !v)}
                    className={`w-11 h-11 md:w-8 md:h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                      rightPanelOpen
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'hover:bg-[var(--bg-fill)] text-[var(--text-secondary)]'
                    }`}
                    title="Members, pins & moderation"
                    aria-label="Toggle details panel"
                  >
                    <Info className="w-[18px] h-[18px] md:w-4 md:h-4" />
                  </button>
                </div>
              </header>

              {/* Inline channel search bar */}
              {showChannelSearch ? (
                <div className="px-4 py-2 border-b border-[var(--divider)] flex items-center gap-2 bg-[var(--bg-fill)] shrink-0">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  <input
                    type="text"
                    value={channelSearch}
                    onChange={(e) => setChannelSearch(e.target.value)}
                    placeholder={`Filter messages in #${activeChannel.name}…`}
                    className="flex-1 bg-transparent text-[16px] md:text-[13px] outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    autoFocus
                  />
                  {channelSearch ? (
                    <button
                      type="button"
                      onClick={() => setChannelSearch('')}
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : null}
                </div>
              ) : null}

              {/* Active Ban Banner */}
              {me.activeBan && !me.isWorkspaceOwner ? (
                <div className="px-4 py-2.5 bg-[var(--status-danger-bg)] text-[var(--status-danger)] text-[12.5px] flex items-center gap-2 shrink-0 border-b border-[var(--divider)]">
                  <VolumeX className="w-4 h-4 shrink-0" />
                  <span>
                    You are muted in agency chat
                    {me.activeBan.mutedUntil
                      ? ` until ${new Date(me.activeBan.mutedUntil).toLocaleString()}`
                      : ''}
                    {me.activeBan.reason ? ` — ${me.activeBan.reason}` : '.'}
                  </span>
                </div>
              ) : null}

              {/* Message Feed */}
              <div className="flex-1 overflow-y-auto overscroll-contain px-3 md:px-5 py-3 md:py-4 space-y-1">
                {hasMoreByChannel[activeChannel.id] ? (
                  <div className="text-center pb-3">
                    <button
                      type="button"
                      onClick={() => {
                        const first = rawMessages[0];
                        if (first) void loadMessages(activeChannel.id, first.createdAt);
                      }}
                      className="glass-btn rounded-full px-3 py-1 text-[12px] font-medium cursor-pointer"
                    >
                      Load earlier messages
                    </button>
                  </div>
                ) : null}

                {loadingMsgs ? (
                  <div className="text-center py-12 text-[13px] text-[var(--text-muted)]">
                    Loading messages…
                  </div>
                ) : visibleMessages.length === 0 ? (
                  <div className="py-12">
                    <EmptyState
                      icon={<ChannelIcon channel={activeChannel} className="w-7 h-7" />}
                      title={
                        pinnedOnly
                          ? 'No pinned messages'
                          : channelSearch
                          ? 'No matching messages'
                          : `Welcome to #${activeChannel.name}`
                      }
                      description={
                        pinnedOnly
                          ? 'Pinned highlights from this conversation will show up here.'
                          : channelSearch
                          ? 'Try a different keyword.'
                          : activeChannel.description || 'Start the conversation with your agency team.'
                      }
                    />
                  </div>
                ) : (
                  visibleMessages.map((msg, idx) => {
                    const prev = visibleMessages[idx - 1];
                    const dayChanged =
                      !prev ||
                      formatDayLabel(prev.createdAt) !== formatDayLabel(msg.createdAt);
                    const grouped =
                      !dayChanged &&
                      prev &&
                      prev.senderId === msg.senderId &&
                      !msg.parentId &&
                      new Date(msg.createdAt).getTime() - new Date(prev.createdAt).getTime() <
                        5 * 60_000;
                    const senderProfile = msg.senderId ? memberById.get(msg.senderId) : undefined;
                    const isMine = msg.senderId === me.userId;
                    const canDelete =
                      isMine ||
                      (activeChannel.kind !== 'dm' &&
                        (me.canModerate || activeChannel.memberRole === 'moderator'));
                    const canPin = activeChannel.kind === 'dm' || me.canModerate;
                    const parentMsg = msg.parentId ? messagesById.get(msg.parentId) : undefined;
                    const reactionEntries = Object.entries(msg.reactions || {}).filter(
                      ([, uids]) => Array.isArray(uids) && uids.length > 0
                    );

                    return (
                      <React.Fragment key={msg.id}>
                        {dayChanged ? (
                          <div className="flex items-center gap-3 py-3">
                            <div className="flex-1 h-px bg-[var(--divider)]" />
                            <span className="text-[11px] font-semibold text-[var(--text-muted)] px-2">
                              {formatDayLabel(msg.createdAt)}
                            </span>
                            <div className="flex-1 h-px bg-[var(--divider)]" />
                          </div>
                        ) : null}

                        {msg.messageType === 'deal_card' && msg.card ? (
                          <div className="py-2">
                            <DealCelebrationCard
                              card={msg.card}
                              createdAt={msg.createdAt}
                              reactions={msg.reactions}
                              currentUserId={me.userId}
                              agentAvatarFallback={senderProfile?.avatarData}
                              replies={(repliesByParentId.get(msg.id) || []).map((r) => ({
                                id: r.id,
                                senderName: r.senderName,
                                avatarData: r.senderId
                                  ? memberById.get(r.senderId)?.avatarData
                                  : undefined,
                              }))}
                              isPinned={msg.isPinned}
                              isNew={Boolean(freshDealIds[msg.id])}
                              canPost={canPostHere}
                              canPin={canPin}
                              canDelete={canDelete}
                              styleOverride={chatSettings.celebrationStyle}
                              onToggleReaction={(emoji) => void handleToggleReaction(msg, emoji)}
                              onReply={() => {
                                setEditingMsg(null);
                                setReplyTo(msg);
                                composerRef.current?.focus();
                              }}
                              onTogglePin={() => void handleTogglePin(msg)}
                              onDelete={() => void handleDeleteMessage(msg)}
                            />
                          </div>
                        ) : (
                        <div
                          onClick={() => {
                            if (!isDesktop) {
                              setActiveTouchMsgId((cur) => (cur === msg.id ? null : msg.id));
                            }
                          }}
                          className={`group relative flex items-start gap-2.5 md:gap-3 rounded-[16px] md:rounded-[14px] px-2.5 transition-colors hover:bg-[var(--bg-fill)] ${
                            grouped ? 'py-1 md:py-0.5' : 'pt-2.5 pb-1.5 md:pb-1'
                          } ${msg.isPinned ? 'border-l-2 border-amber-400/70 bg-amber-500/[0.04]' : ''} ${
                            activeTouchMsgId === msg.id ? 'bg-[var(--bg-fill)]' : ''
                          }`}
                        >
                          {/* Avatar or spacer */}
                          {grouped ? (
                            <span className="w-9 text-[10px] text-[var(--text-muted)] opacity-0 group-hover:opacity-100 text-right pt-0.5 tabular-nums shrink-0">
                              {formatTime(msg.createdAt).replace(/ [AP]M/, '')}
                            </span>
                          ) : (
                            <div className="w-9 h-9 rounded-[11px] bg-[var(--bg-fill-hover)] flex items-center justify-center text-[12px] font-semibold text-[var(--text-primary)] overflow-hidden shrink-0 mt-0.5">
                              {senderProfile?.avatarData ? (
                                <img
                                  src={senderProfile.avatarData}
                                  alt=""
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                initialsOf(msg.senderName)
                              )}
                            </div>
                          )}

                          <div className="flex-1 min-w-0">
                            {!grouped ? (
                              <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                                <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                                  {msg.senderName}
                                </span>
                                <RoleBadge role={msg.senderRole} />
                                <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                                  {formatTime(msg.createdAt)}
                                </span>
                                {msg.isPinned ? (
                                  <span className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-amber-600 dark:text-amber-300">
                                    <Pin className="w-2.5 h-2.5" /> Pinned
                                  </span>
                                ) : null}
                              </div>
                            ) : null}

                            {parentMsg ? (
                              <div className="mb-1 flex items-center gap-1.5 rounded-lg border-l-2 border-[var(--accent)] bg-[var(--bg-fill)] px-2.5 py-1 text-[12px] text-[var(--text-muted)] max-w-xl">
                                <Reply className="w-3 h-3 shrink-0" />
                                <span className="font-semibold text-[var(--text-secondary)] shrink-0">
                                  {parentMsg.senderName}:
                                </span>
                                <span className="truncate">
                                  {parentMsg.messageType === 'deal_card' && parentMsg.card
                                    ? `🎉 ${formatDealCurrency(parentMsg.card.annualizedPremium)} AP deal card`
                                    : parentMsg.body}
                                </span>
                              </div>
                            ) : null}

                            <p className="text-[15px] md:text-[14px] text-[var(--text-primary)] whitespace-pre-wrap break-words leading-[1.45]">
                              {renderBodyWithMentions(msg.body)}
                              {msg.editedAt ? (
                                <span className="ml-1.5 text-[11px] text-[var(--text-muted)]">
                                  (edited)
                                </span>
                              ) : null}
                            </p>

                            {/* Reactions row */}
                            {reactionEntries.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                {reactionEntries.map(([emoji, uids]) => {
                                  const reactedByMe = uids.includes(me.userId);
                                  return (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={() => void handleToggleReaction(msg, emoji)}
                                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] transition-colors cursor-pointer ${
                                        reactedByMe
                                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                                          : 'border-[var(--divider)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-fill-hover)]'
                                      }`}
                                    >
                                      <span>{emoji}</span>
                                      <span className="tabular-nums text-[11px]">{uids.length}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            ) : null}
                          </div>

                          {/* Hover (desktop) / Tap (mobile) Action Bar */}
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className={`transition-opacity flex items-center gap-0.5 rounded-full glass-elevated px-1 py-0.5 absolute right-2 -top-3 z-10 ${
                              activeTouchMsgId === msg.id
                                ? 'opacity-100'
                                : 'opacity-0 pointer-events-none md:pointer-events-auto md:group-hover:opacity-100 md:focus-within:opacity-100'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setReactionPickerMsgId((cur) => (cur === msg.id ? null : msg.id))
                              }
                              className="w-10 h-10 md:w-7 md:h-7 rounded-full hover:bg-[var(--bg-fill)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                              title="React"
                              aria-label="Add reaction"
                            >
                              <SmilePlus className="w-4 h-4 md:w-3.5 md:h-3.5" />
                            </button>
                            {canPostHere ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsg(null);
                                  setReplyTo(msg);
                                  setActiveTouchMsgId(null);
                                  composerRef.current?.focus();
                                }}
                                className="w-10 h-10 md:w-7 md:h-7 rounded-full hover:bg-[var(--bg-fill)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                                title="Reply"
                                aria-label="Reply"
                              >
                                <Reply className="w-4 h-4 md:w-3.5 md:h-3.5" />
                              </button>
                            ) : null}
                            {canPin ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTouchMsgId(null);
                                  void handleTogglePin(msg);
                                }}
                                className="w-10 h-10 md:w-7 md:h-7 rounded-full hover:bg-[var(--bg-fill)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                                title={msg.isPinned ? 'Unpin' : 'Pin'}
                                aria-label={msg.isPinned ? 'Unpin' : 'Pin'}
                              >
                                <Pin className="w-4 h-4 md:w-3.5 md:h-3.5" />
                              </button>
                            ) : null}
                            {isMine ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyTo(null);
                                  setEditingMsg(msg);
                                  setDraft(msg.body);
                                  setActiveTouchMsgId(null);
                                  composerRef.current?.focus();
                                }}
                                className="w-10 h-10 md:w-7 md:h-7 rounded-full hover:bg-[var(--bg-fill)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                                title="Edit"
                                aria-label="Edit message"
                              >
                                <Pencil className="w-4 h-4 md:w-3.5 md:h-3.5" />
                              </button>
                            ) : null}
                            {!isMine && activeChannel.kind !== 'dm' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setReportTarget(msg);
                                  setReportReason('');
                                  setActiveTouchMsgId(null);
                                }}
                                className="w-10 h-10 md:w-7 md:h-7 rounded-full hover:bg-amber-500/15 flex items-center justify-center text-[var(--text-secondary)] hover:text-amber-600 cursor-pointer"
                                title="Report message"
                                aria-label="Report message"
                              >
                                <Flag className="w-4 h-4 md:w-3.5 md:h-3.5" />
                              </button>
                            ) : null}
                            {canDelete ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTouchMsgId(null);
                                  void handleDeleteMessage(msg);
                                }}
                                className="w-10 h-10 md:w-7 md:h-7 rounded-full hover:bg-rose-500/15 flex items-center justify-center text-[var(--status-danger)] cursor-pointer"
                                title="Delete"
                                aria-label="Delete message"
                              >
                                <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
                              </button>
                            ) : null}
                          </div>

                          {/* Quick Reaction Picker */}
                          {reactionPickerMsgId === msg.id ? (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-2 top-8 z-20 glass-elevated rounded-full px-2 py-1 flex items-center gap-1"
                            >
                              {CHAT_QUICK_REACTIONS.map((emoji) => (
                                <button
                                  key={emoji}
                                  type="button"
                                  onClick={() => {
                                    setActiveTouchMsgId(null);
                                    void handleToggleReaction(msg, emoji);
                                  }}
                                  className="w-10 h-10 md:w-7 md:h-7 rounded-full hover:bg-[var(--bg-fill)] text-[18px] md:text-[16px] flex items-center justify-center cursor-pointer transition-transform hover:scale-110 active:scale-95"
                                >
                                  {emoji}
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
                <div ref={scrollEndRef} />
              </div>

              {/* Typing indicator */}
              {activeTypers.length > 0 ? (
                <div className="px-5 py-1 text-[11.5px] text-[var(--text-muted)] shrink-0">
                  {activeTypers.map((t) => t.name).join(', ')}{' '}
                  {activeTypers.length === 1 ? 'is' : 'are'} typing…
                </div>
              ) : null}

              {/* Composer — safe-area & iOS keyboard aware */}
              <div
                className={`px-3 pt-2.5 md:p-4 border-t border-[var(--divider)] bg-[var(--glass-bg-elevated)] md:bg-[var(--glass-bg)] backdrop-blur-md shrink-0 relative ${
                  activeViewportStyle?.keyboardOpen
                    ? 'pb-2.5'
                    : 'pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-4'
                }`}
              >
                {/* @mention autocomplete */}
                {mentionSuggestions.length > 0 ? (
                  <div className="absolute left-3 right-3 md:left-4 md:right-4 bottom-full mb-2 glass-elevated rounded-[16px] p-1.5 z-20 max-w-xs">
                    {mentionSuggestions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => insertMention(s.insert)}
                        className="w-full min-h-[44px] md:min-h-0 text-left rounded-[10px] px-3 py-2 md:py-1.5 text-[14px] md:text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-fill)] cursor-pointer flex items-center gap-2"
                      >
                        <span className="text-[var(--accent)] font-semibold">@</span>
                        <span>{s.label}</span>
                      </button>
                    ))}
                  </div>
                ) : null}

                {/* Reply / Edit Banner */}
                {replyTo || editingMsg ? (
                  <div className="mb-2 flex items-center justify-between gap-2 rounded-[12px] bg-[var(--bg-fill)] px-3 py-1.5 text-[12px]">
                    <span className="truncate text-[var(--text-secondary)]">
                      {editingMsg ? (
                        <>
                          <Pencil className="inline w-3 h-3 mr-1" /> Editing message
                        </>
                      ) : (
                        <>
                          <Reply className="inline w-3 h-3 mr-1" /> Replying to{' '}
                          <strong>{replyTo?.senderName}</strong>:{' '}
                          {replyTo?.messageType === 'deal_card' && replyTo.card
                            ? `🎉 ${formatDealCurrency(replyTo.card.annualizedPremium)} AP deal card`
                            : replyTo?.body}
                        </>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setReplyTo(null);
                        setEditingMsg(null);
                        if (editingMsg) setDraft('');
                      }}
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : null}

                {canPostHere ? (
                  <div className="flex items-end gap-2 rounded-[22px] md:rounded-[18px] border border-[var(--divider)] bg-[var(--bg-elevated)] pl-4 pr-1.5 py-1.5 md:px-3 md:py-2 focus-within:border-[var(--accent)] transition-colors">
                    <textarea
                      ref={composerRef}
                      rows={1}
                      value={draft}
                      onChange={(e) => {
                        handleDraftChange(e.target.value);
                        e.target.style.height = 'auto';
                        e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && isDesktop) {
                          e.preventDefault();
                          void handleSend();
                        }
                      }}
                      onFocus={() => scrollToBottom(true)}
                      placeholder={
                        activeChannel.kind === 'dm'
                          ? `Message ${activeChannel.peerUser?.name || activeChannel.name}…`
                          : `Message #${activeChannel.name}…`
                      }
                      className="flex-1 resize-none max-h-[120px] bg-transparent text-[16px] md:text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus-visible:outline-none py-2 md:py-1 leading-snug"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void handleSend();
                        if (composerRef.current) composerRef.current.style.height = 'auto';
                      }}
                      disabled={!draft.trim() || sending}
                      className="w-11 h-11 md:w-9 md:h-9 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 transition-opacity active:scale-95"
                      aria-label={editingMsg ? 'Save edit' : 'Send message'}
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="rounded-[14px] bg-[var(--bg-fill)] px-4 py-2.5 text-[12.5px] text-[var(--text-muted)] text-center">
                    {me.activeBan && !me.isWorkspaceOwner
                      ? 'Messaging is disabled while you are muted.'
                      : 'Only agency owners and moderators can post in this channel.'}
                  </div>
                )}
              </div>
            </>
          )}
        </section>

        {/* Right Info / Members / Pins / Mod Log Panel (desktop xl+) */}
        {rightPanelOpen ? (
          <aside className="hidden lg:flex w-[276px] shrink-0 flex-col border-l border-[var(--divider)] bg-[var(--glass-bg-subtle)]">
            {renderRightDrawerContent()}
          </aside>
        ) : null}
      </div>

      {/* Mobile / Tablet Sheet for Members, Pins & Mod Log (never double-mounts on lg+ desktop) */}
      {!isDesktop ? (
        <Sheet
          open={rightPanelOpen}
          onClose={() => setRightPanelOpen(false)}
          title={activeChannel ? `#${activeChannel.name}` : 'Channel details'}
          subtitle="Quick actions, members, pins & moderation"
        >
          <div className="h-[60dvh] flex flex-col -mx-2 gap-3">
            {activeChannel ? (
              <div className="px-2 flex flex-wrap gap-2 shrink-0 md:hidden">
                <button
                  type="button"
                  onClick={() => {
                    setPinnedOnly((v) => !v);
                    setRightPanelOpen(false);
                  }}
                  className={`min-h-[44px] flex-1 rounded-[12px] px-3 text-[13px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    pinnedOnly
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'glass-btn text-[var(--text-primary)]'
                  }`}
                >
                  <Pin className="w-4 h-4" /> {pinnedOnly ? 'All msgs' : 'Pinned'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleMuteChannel()}
                  className={`min-h-[44px] flex-1 rounded-[12px] px-3 text-[13px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    activeChannel.muted
                      ? 'bg-[var(--status-warn-bg)] text-[var(--status-warn)]'
                      : 'glass-btn text-[var(--text-primary)]'
                  }`}
                >
                  {activeChannel.muted ? <BellOff className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
                  {activeChannel.muted ? 'Unmute' : 'Mute'}
                </button>
                {me.canModerate && activeChannel.kind !== 'dm' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setRightPanelOpen(false);
                      openEditChannel();
                    }}
                    className="min-h-[44px] flex-1 rounded-[12px] px-3 text-[13px] font-medium glass-btn text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Settings2 className="w-4 h-4" /> Settings
                  </button>
                ) : null}
              </div>
            ) : null}
            <div className="flex-1 min-h-0 flex flex-col">{renderRightDrawerContent()}</div>
          </div>
        </Sheet>
      ) : null}

      {/* Create Channel / Group Sheet */}
      <Sheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Channel or Group"
        subtitle="Only visible inside your agency workspace."
      >
        <form onSubmit={(e) => void handleCreateChannel(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">Type</label>
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'channel', label: 'Channel', Icon: Hash },
                { id: 'group', label: 'Group', Icon: Users },
                { id: 'announcement', label: 'Announcements', Icon: Megaphone },
              ] as const).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setChKind(id);
                    if (id === 'announcement') setChReadonly(true);
                  }}
                  className={`rounded-[13px] border px-2 py-2.5 text-[12px] font-medium flex flex-col items-center gap-1 cursor-pointer transition-colors ${
                    chKind === id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--divider)] bg-[var(--bg-fill)] text-[var(--text-secondary)]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">Name</label>
            <input
              type="text"
              required
              maxLength={60}
              value={chName}
              onChange={(e) => setChName(e.target.value)}
              placeholder="e.g. mortgage-protection"
              className="w-full rounded-[12px] border border-[var(--divider)] bg-[var(--bg-fill)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
              Description (optional)
            </label>
            <input
              type="text"
              maxLength={240}
              value={chDesc}
              onChange={(e) => setChDesc(e.target.value)}
              placeholder="What is this room for?"
              className="w-full rounded-[12px] border border-[var(--divider)] bg-[var(--bg-fill)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <label className="flex items-center justify-between gap-3 rounded-[13px] bg-[var(--bg-fill)] px-3.5 py-2.5 cursor-pointer">
            <div>
              <p className="text-[13px] font-medium text-[var(--text-primary)]">Private group</p>
              <p className="text-[11.5px] text-[var(--text-muted)]">
                Only invited teammates can see &amp; message here
              </p>
            </div>
            <input
              type="checkbox"
              checked={chPrivate}
              onChange={(e) => setChPrivate(e.target.checked)}
              className="w-4 h-4 accent-[var(--accent)]"
            />
          </label>

          <label className="flex items-center justify-between gap-3 rounded-[13px] bg-[var(--bg-fill)] px-3.5 py-2.5 cursor-pointer">
            <div>
              <p className="text-[13px] font-medium text-[var(--text-primary)]">Read-only</p>
              <p className="text-[11.5px] text-[var(--text-muted)]">
                Only owners &amp; moderators can post messages
              </p>
            </div>
            <input
              type="checkbox"
              checked={chReadonly}
              onChange={(e) => setChReadonly(e.target.checked)}
              className="w-4 h-4 accent-[var(--accent)]"
            />
          </label>

          {chPrivate ? (
            <div className="space-y-1.5">
              <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                Invite members
              </label>
              <div className="max-h-40 overflow-y-auto space-y-1 rounded-[12px] border border-[var(--divider)] p-2">
                {members
                  .filter((m) => m.id !== me.userId)
                  .map((m) => {
                    const checked = chMemberIds.includes(m.id);
                    return (
                      <label
                        key={m.id}
                        className="flex items-center gap-2.5 rounded-[9px] px-2 py-1.5 hover:bg-[var(--bg-fill)] cursor-pointer text-[13px]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setChMemberIds((prev) =>
                              checked ? prev.filter((id) => id !== m.id) : [...prev, m.id]
                            )
                          }
                          className="accent-[var(--accent)]"
                        />
                        <span className="truncate">{m.name}</span>
                      </label>
                    );
                  })}
              </div>
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="glass-btn rounded-full px-4 py-2 text-[13px] font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="primary-glass-btn rounded-full px-5 py-2 text-[13px] font-semibold cursor-pointer"
            >
              Create
            </button>
          </div>
        </form>
      </Sheet>

      {/* Edit Channel Sheet */}
      <Sheet
        open={editChannelOpen}
        onClose={() => setEditChannelOpen(false)}
        title="Channel Settings"
        subtitle={activeChannel ? `Manage #${activeChannel.name}` : undefined}
      >
        <form onSubmit={(e) => void handleSaveChannel(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">Name</label>
            <input
              type="text"
              required
              maxLength={60}
              value={chName}
              onChange={(e) => setChName(e.target.value)}
              className="w-full rounded-[12px] border border-[var(--divider)] bg-[var(--bg-fill)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
              Description
            </label>
            <input
              type="text"
              maxLength={240}
              value={chDesc}
              onChange={(e) => setChDesc(e.target.value)}
              className="w-full rounded-[12px] border border-[var(--divider)] bg-[var(--bg-fill)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          </div>
          <label className="flex items-center justify-between rounded-[13px] bg-[var(--bg-fill)] px-3.5 py-2.5 cursor-pointer">
            <span className="text-[13px] font-medium">Private group</span>
            <input
              type="checkbox"
              checked={chPrivate}
              onChange={(e) => setChPrivate(e.target.checked)}
              className="accent-[var(--accent)]"
            />
          </label>
          <label className="flex items-center justify-between rounded-[13px] bg-[var(--bg-fill)] px-3.5 py-2.5 cursor-pointer">
            <span className="text-[13px] font-medium">Read-only (mods only)</span>
            <input
              type="checkbox"
              checked={chReadonly}
              onChange={(e) => setChReadonly(e.target.checked)}
              className="accent-[var(--accent)]"
            />
          </label>
          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => void handleArchiveChannel()}
              className="rounded-full px-3.5 py-2 text-[12.5px] font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
            >
              Archive channel
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditChannelOpen(false)}
                className="glass-btn rounded-full px-4 py-2 text-[13px] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="primary-glass-btn rounded-full px-5 py-2 text-[13px] font-semibold cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </form>
      </Sheet>

      {/* New Direct Message Picker */}
      <Sheet
        open={dmOpen}
        onClose={() => setDmOpen(false)}
        title="New Direct Message"
        subtitle="Message anyone inside your agency."
      >
        <div className="space-y-3">
          <input
            type="text"
            value={dmFilter}
            onChange={(e) => setDmFilter(e.target.value)}
            placeholder="Search teammates…"
            className="w-full rounded-[12px] border border-[var(--divider)] bg-[var(--bg-fill)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
          <div className="space-y-1 max-h-72 overflow-y-auto">
            {members
              .filter(
                (m) =>
                  m.id !== me.userId &&
                  (!dmFilter.trim() ||
                    m.name.toLowerCase().includes(dmFilter.toLowerCase()) ||
                    m.email.toLowerCase().includes(dmFilter.toLowerCase()))
              )
              .map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => void handleOpenDm(m)}
                  className="w-full rounded-[13px] px-3 py-2.5 hover:bg-[var(--bg-fill)] flex items-center justify-between gap-3 cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-9 h-9 rounded-full bg-[var(--bg-fill-hover)] flex items-center justify-center text-[12px] font-semibold overflow-hidden shrink-0">
                      {m.avatarData ? (
                        <img src={m.avatarData} alt="" className="w-full h-full object-cover" />
                      ) : (
                        initialsOf(m.name)
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-medium truncate text-[var(--text-primary)]">
                        {m.name}
                      </p>
                      <p className="text-[12px] text-[var(--text-muted)] truncate">{m.email}</p>
                    </div>
                  </div>
                  <RoleBadge role={m.role} isOwner={m.isWorkspaceOwner} />
                </button>
              ))}
            {members.filter((m) => m.id !== me.userId).length === 0 ? (
              <p className="text-[13px] text-[var(--text-muted)] text-center py-6">
                No other teammates in your agency yet. Invite agents from your Settings invite code!
              </p>
            ) : null}
          </div>
        </div>
      </Sheet>

      {/* Add Members to Private Group */}
      <Sheet
        open={addMemberOpen}
        onClose={() => setAddMemberOpen(false)}
        title="Add Members"
        subtitle={activeChannel ? `Add teammates to #${activeChannel.name}` : undefined}
      >
        <div className="space-y-3">
          <div className="max-h-64 overflow-y-auto space-y-1">
            {members
              .filter((m) => activeChannel && !activeChannel.memberIds.includes(m.id))
              .map((m) => {
                const checked = chMemberIds.includes(m.id);
                return (
                  <label
                    key={m.id}
                    className="flex items-center gap-2.5 rounded-[11px] px-3 py-2 hover:bg-[var(--bg-fill)] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setChMemberIds((prev) =>
                          checked ? prev.filter((id) => id !== m.id) : [...prev, m.id]
                        )
                      }
                      className="accent-[var(--accent)]"
                    />
                    <span className="text-[13.5px]">{m.name}</span>
                  </label>
                );
              })}
            {members.filter((m) => activeChannel && !activeChannel.memberIds.includes(m.id))
              .length === 0 ? (
              <p className="text-[13px] text-[var(--text-muted)] text-center py-6">
                Everyone in your agency is already in this group.
              </p>
            ) : null}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddMemberOpen(false)}
              className="glass-btn rounded-full px-4 py-2 text-[13px] font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleAddMembers(chMemberIds.filter((id) => !activeChannel?.memberIds.includes(id)))}
              className="primary-glass-btn rounded-full px-5 py-2 text-[13px] font-semibold cursor-pointer"
            >
              Add selected
            </button>
          </div>
        </div>
      </Sheet>

      {/* Global Search Sheet */}
      <Sheet
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        title="Search Agency Chat"
        subtitle="Searches only channels & DMs you can access."
      >
        <div className="space-y-4">
          <form onSubmit={(e) => void handleRunGlobalSearch(e)} className="flex gap-2">
            <input
              type="text"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="Search messages or teammate names…"
              className="flex-1 rounded-[12px] border border-[var(--divider)] bg-[var(--bg-fill)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              autoFocus
            />
            <button
              type="submit"
              className="primary-glass-btn rounded-full px-4 py-2 text-[13px] font-semibold cursor-pointer"
            >
              {searchingGlobal ? '…' : 'Search'}
            </button>
          </form>
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {globalResults.map((res) => (
              <button
                key={res.id}
                type="button"
                onClick={() => {
                  setActiveChannelId(res.channelId);
                  setMobileShowThread(true);
                  setSearchOpen(false);
                }}
                className="w-full text-left rounded-[13px] border border-[var(--divider)] bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] p-3 space-y-1 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted)]">
                  <span className="font-semibold text-[var(--text-secondary)]">
                    #{res.channelName} · {res.senderName}
                  </span>
                  <span>{formatDayLabel(res.createdAt)}</span>
                </div>
                <p className="text-[13px] text-[var(--text-primary)] line-clamp-2">{res.body}</p>
              </button>
            ))}
            {globalQuery.trim().length >= 2 && !searchingGlobal && globalResults.length === 0 ? (
              <p className="text-[13px] text-[var(--text-muted)] text-center py-6">
                No messages matched “{globalQuery}”.
              </p>
            ) : null}
          </div>
        </div>
      </Sheet>

      {/* Mute Member Sheet */}
      <Sheet
        open={Boolean(muteTarget)}
        onClose={() => setMuteTarget(null)}
        title={muteTarget ? `Mute ${muteTarget.name}` : 'Mute Member'}
        subtitle="Temporarily prevent sending messages in agency chat."
      >
        <form onSubmit={(e) => void handleConfirmMute(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
              Duration
            </label>
            <select
              value={muteMinutes}
              onChange={(e) => setMuteMinutes(e.target.value)}
              className="w-full rounded-[12px] border border-[var(--divider)] bg-[var(--bg-fill)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] outline-none"
            >
              <option value="15">15 minutes</option>
              <option value="60">1 hour</option>
              <option value="1440">24 hours</option>
              <option value="10080">7 days</option>
              <option value="permanent">Until unmuted</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
              Reason (optional)
            </label>
            <input
              type="text"
              maxLength={300}
              value={muteReason}
              onChange={(e) => setMuteReason(e.target.value)}
              placeholder="e.g. Please keep carrier disputes in DMs"
              className="w-full rounded-[12px] border border-[var(--divider)] bg-[var(--bg-fill)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMuteTarget(null)}
              className="glass-btn rounded-full px-4 py-2 text-[13px] font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-full bg-[var(--status-danger)] text-white px-5 py-2 text-[13px] font-semibold cursor-pointer"
            >
              Mute Member
            </button>
          </div>
        </form>
      </Sheet>

      {/* Report Message Sheet */}
      <Sheet
        open={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        title="Report Message"
        subtitle="Flags this message for your agency owner and moderators."
      >
        <form onSubmit={(e) => void handleSubmitReport(e)} className="space-y-4">
          {reportTarget ? (
            <div className="rounded-[12px] bg-[var(--bg-fill)] p-3 text-[12.5px] text-[var(--text-secondary)]">
              <strong>{reportTarget.senderName}:</strong> {reportTarget.body}
            </div>
          ) : null}
          <input
            type="text"
            maxLength={300}
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            placeholder="Why are you reporting this message?"
            className="w-full rounded-[12px] border border-[var(--divider)] bg-[var(--bg-fill)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReportTarget(null)}
              className="glass-btn rounded-full px-4 py-2 text-[13px] font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="primary-glass-btn rounded-full px-5 py-2 text-[13px] font-semibold cursor-pointer"
            >
              Submit Report
            </button>
          </div>
        </form>
      </Sheet>

      {/* Deal Cards & Privacy Settings Sheet */}
      <DealCardSettingsModal
        open={dealSettingsOpen}
        onClose={() => setDealSettingsOpen(false)}
        agencyName={workspace.agencyName}
        agentName={activeUser.name}
        agentAvatar={activeUser.avatarData}
        channels={channels}
        settings={chatSettings}
        canEdit={me.canModerate}
        onSave={async (next) => {
          if (isCloud) {
            try {
              const res = await chatApi.updateSettings(next);
              setChatSettings(res.settings);
              onToast?.(
                'Deal card settings saved',
                res.resolvedChannelName
                  ? `Closed policies post to #${res.resolvedChannelName}`
                  : undefined,
                'success'
              );
            } catch (err) {
              onToast?.(
                'Could not save settings',
                err instanceof Error ? err.message : undefined,
                'danger'
              );
              throw err;
            }
          } else {
            setChatSettings(next);
            onToast?.(
              'Preview updated',
              'Connect your agency account to persist deal card privacy rules.',
              'info'
            );
          }
        }}
      />
    </div>
  );
}
