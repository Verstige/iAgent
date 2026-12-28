/**
 * Adapted from DaystackOS / DEV-BOT (Apache License 2.0) — see /NOTICE.
 * Superhuman-style Unified Inbox (Gmail via Google + SMS + AI Calls)
 * styled to iAgent's Quiet Liquid Glass design system.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useScrollResetOnChange } from '../hooks/useScrollReset';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Ban,
  Check,
  Clock,
  FileText,
  Filter,
  Inbox,
  Keyboard,
  Link2,
  Mail,
  MailOpen,
  Menu,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  Paperclip,
  PenSquare,
  Phone,
  RefreshCw,
  Reply,
  Search,
  Send,
  Sparkles,
  Star,
  Tag,
  Trash2,
  VolumeX,
  X,
} from 'lucide-react';
import type { TeamMember } from '../types';
import { ComposeDialog } from './inbox/ComposeDialog';
import { EmailBody } from './inbox/EmailBody';
import { GmailConnectModal, RulesDialog, ShortcutsDialog } from './inbox/MailOverlays';
import {
  buildDemoInboxData,
  buildDemoMailStatus,
  formatFullMailDate,
  formatMailTime,
  PRESET_LABELS,
  senderInitial,
  senderLabel,
  snoozePresets,
  type MailChannel,
  type MailFolder,
  type MailReadFilter,
  type MailRule,
  type MailSplit,
  type MailStatus,
  type UnifiedMessage,
  type UnifiedThread,
} from './inbox/mailUtils';

const UNDO_SEND_MS = 5_000;

const FOLDERS: Array<{ id: MailFolder; label: string; Icon: typeof Inbox }> = [
  { id: 'inbox', label: 'Inbox', Icon: Inbox },
  { id: 'starred', label: 'Starred', Icon: Star },
  { id: 'snoozed', label: 'Snoozed', Icon: Clock },
  { id: 'drafts', label: 'Drafts', Icon: FileText },
  { id: 'sent', label: 'Sent', Icon: Send },
  { id: 'archived', label: 'Archive', Icon: Archive },
  { id: 'trash', label: 'Trash', Icon: Trash2 },
];

const SPLITS: Array<{ id: MailSplit; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'important', label: 'Important' },
  { id: 'newsletters', label: 'Newsletters' },
  { id: 'other', label: 'Other' },
];

const CHANNELS: Array<{ id: MailChannel; label: string; Icon: typeof Inbox }> = [
  { id: 'all', label: 'All channels', Icon: Inbox },
  { id: 'gmail', label: 'Gmail', Icon: Mail },
  { id: 'sms', label: 'SMS', Icon: MessageSquare },
  { id: 'call', label: 'AI Calls', Icon: Phone },
];

type PendingSend = {
  timer: ReturnType<typeof setTimeout>;
  cancel: () => void;
};

function ChannelBadge({ channel }: { channel: UnifiedThread['channel'] }) {
  if (channel === 'sms') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--status-ok)]">
        <MessageSquare className="h-2.5 w-2.5" /> SMS
      </span>
    );
  }
  if (channel === 'call') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--status-warn)]">
        <Phone className="h-2.5 w-2.5" /> Call
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--divider)] bg-[var(--bg-fill)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
      <Mail className="h-2.5 w-2.5" /> Gmail
    </span>
  );
}

export function InboxView({
  activeUser,
  isCloud,
  canAccessChat = false,
  chatUnreadCount = 0,
  onOpenChat,
  onToast,
}: {
  activeUser: TeamMember;
  isCloud: boolean;
  canAccessChat?: boolean;
  chatUnreadCount?: number;
  onOpenChat?: () => void;
  onToast?: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [status, setStatus] = useState<MailStatus | null>(() => (isCloud ? null : buildDemoMailStatus()));
  const [demoStore] = useState(() => buildDemoInboxData());
  const [threads, setThreads] = useState<UnifiedThread[]>(() => (isCloud ? [] : demoStore.threads));
  const [demoMessages, setDemoMessages] = useState<Record<string, UnifiedMessage[]>>(() =>
    isCloud ? {} : demoStore.messages
  );
  const [rules, setRules] = useState<MailRule[]>([]);

  const [folder, setFolder] = useState<MailFolder>('inbox');
  useScrollResetOnChange(folder);
  const [channel, setChannel] = useState<MailChannel>('all');
  const [split, setSplit] = useState<MailSplit>('all');
  const [readFilter, setReadFilter] = useState<MailReadFilter>('all');
  const [activeLabel, setActiveLabel] = useState<string>('');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [threadMessages, setThreadMessages] = useState<UnifiedMessage[]>([]);
  const [loadingList, setLoadingList] = useState(isCloud);
  const [loadingThread, setLoadingThread] = useState(false);
  const [error, setError] = useState('');
  const [gmailWarning, setGmailWarning] = useState('');

  const [focusMode, setFocusMode] = useState(false);
  const [focusIndex, setFocusIndex] = useState(0);
  const [focusDragX, setFocusDragX] = useState(0);
  const [focusDragging, setFocusDragging] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(0);

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [testingGmail, setTestingGmail] = useState(false);
  const [nowTs, setNowTs] = useState(() => Date.now());
  const [labelMenuOpen, setLabelMenuOpen] = useState(false);
  const [snoozeMenuOpen, setSnoozeMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [customLabelInput, setCustomLabelInput] = useState('');

  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyCc, setReplyCc] = useState('');
  const [showReplyCc, setShowReplyCc] = useState(false);
  const [showHtml, setShowHtml] = useState(true);

  const searchRef = useRef<HTMLInputElement | null>(null);
  const replyRef = useRef<HTMLTextAreaElement | null>(null);
  const focusDragStartX = useRef<number | null>(null);
  const pendingSends = useRef<Set<PendingSend>>(new Set());

  // Surface OAuth callback feedback once
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const gmailParam = params.get('gmail');
    if (gmailParam === 'connected') {
      onToast?.('Gmail connected', 'Your mailbox is now linked via Google.', 'success');
    } else if (gmailParam === 'denied') {
      onToast?.('Gmail connection cancelled', 'You can connect anytime from Setup Gmail.', 'warning');
    } else if (gmailParam === 'error' || gmailParam === 'unavailable') {
      onToast?.('Could not connect Gmail', 'Verify Composio configuration and try again.', 'danger');
    }
    if (gmailParam) {
      params.delete('gmail');
      const next = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', next);
    }
  }, [onToast]);

  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(searchInput.trim().toLowerCase()), 180);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    const pending = pendingSends.current;
    return () => {
      for (const entry of pending) entry.cancel();
    };
  }, []);

  const loadStatus = useCallback(async () => {
    if (!isCloud) {
      setStatus(buildDemoMailStatus());
      return;
    }
    try {
      const r = await fetch('/api/mail/status', { credentials: 'include' });
      const data = await r.json();
      if (r.ok) setStatus(data);
    } catch {
      setError("Could not load Gmail connection status. Please retry.");
    }
  }, [isCloud]);

  const loadThreads = useCallback(async () => {
    if (!isCloud) {
      setLoadingList(false);
      return;
    }
    setLoadingList(true);
    setError('');
    try {
      const params = new URLSearchParams({ folder, channel, split, readFilter });
      if (activeLabel) params.set('label', activeLabel);
      if (searchQuery) params.set('q', searchQuery);
      const r = await fetch(`/api/mail/threads?${params.toString()}`, { credentials: 'include' });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Could not load inbox.');
      setThreads(Array.isArray(data.threads) ? data.threads : []);
      setGmailWarning(data.gmailWarning || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load inbox.');
    } finally {
      setLoadingList(false);
    }
  }, [isCloud, folder, channel, split, readFilter, activeLabel, searchQuery]);

  const loadRules = useCallback(async () => {
    if (!isCloud) return;
    try {
      const r = await fetch('/api/mail/rules', { credentials: 'include' });
      const d = await r.json();
      if (r.ok && Array.isArray(d.rules)) setRules(d.rules);
    } catch {
      // ignore
    }
  }, [isCloud]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- Fetch external mailbox connection status.
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- Fetch server threads when mailbox filters change.
    void loadThreads();
  }, [loadThreads]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- Fetch persisted rules when the rules panel opens.
    if (rulesOpen) void loadRules();
  }, [rulesOpen, loadRules]);

  // Load thread detail when selected
  useEffect(() => {
    if (!selectedThreadId) {
      // oxlint-disable-next-line react/set-state-in-effect -- Synchronize selected thread details from the mailbox or demo source.
      setThreadMessages([]);
      return;
    }
    if (!isCloud) {
      setThreadMessages(demoMessages[selectedThreadId] || []);
      return;
    }
    let active = true;
    setLoadingThread(true);
    fetch(`/api/mail/threads/${encodeURIComponent(selectedThreadId)}`, { credentials: 'include' })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Could not load conversation.');
        if (active) setThreadMessages(Array.isArray(d.messages) ? d.messages : []);
      })
      .catch((err) => {
        if (active) onToast?.('Could not open thread', err instanceof Error ? err.message : undefined, 'warning');
      })
      .finally(() => {
        if (active) setLoadingThread(false);
      });
    return () => {
      active = false;
    };
  }, [selectedThreadId, isCloud, demoMessages, onToast]);

  useEffect(() => {
    const id = window.setInterval(() => setNowTs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Wake-up clock for local filtering in demo mode + unified counts
  const counts = useMemo(() => {
    const c = {
      inbox: 0,
      starred: 0,
      snoozed: 0,
      drafts: 0,
      sent: 0,
      archived: 0,
      trash: 0,
      unread: 0,
      important: 0,
      newsletters: 0,
      other: 0,
      gmail: 0,
      sms: 0,
      call: 0,
    };
    for (const t of threads) {
      if (t.isTrashed) {
        c.trash += 1;
        continue;
      }
      if (t.hasDraft) c.drafts += 1;
      if (t.isSent) c.sent += 1;
      if (t.isStarred) c.starred += 1;
      if (t.snoozedUntil && Date.parse(t.snoozedUntil) > nowTs) c.snoozed += 1;
      if (t.isArchived) {
        c.archived += 1;
        continue;
      }
      if (!t.hasDraft && !(t.snoozedUntil && Date.parse(t.snoozedUntil) > nowTs)) {
        c.inbox += 1;
        if (t.unreadCount > 0) c.unread += 1;
        c[t.category] += 1;
        c[t.channel] += 1;
      }
    }
    return c;
  }, [threads, nowTs]);

  // Apply client-side filter for demo mode (and consistent instant search in cloud mode)
  const visibleThreads = useMemo(() => {
    return threads
      .filter((t) => {
        const snoozedActive = Boolean(t.snoozedUntil && Date.parse(t.snoozedUntil) > nowTs);
        if (folder === 'trash') {
          if (!t.isTrashed) return false;
        } else {
          if (t.isTrashed) return false;
          if (folder === 'drafts' && !t.hasDraft) return false;
          if (folder === 'sent' && !t.isSent) return false;
          if (folder === 'starred' && !t.isStarred) return false;
          if (folder === 'snoozed' && !snoozedActive) return false;
          if (folder === 'archived' && !t.isArchived) return false;
          if (folder === 'inbox' && (t.isArchived || t.hasDraft || snoozedActive)) return false;
        }
        if (channel !== 'all' && t.channel !== channel) return false;
        if (folder === 'inbox' && split !== 'all' && t.category !== split) return false;
        if (readFilter === 'unread' && t.unreadCount === 0) return false;
        if (readFilter === 'read' && t.unreadCount > 0) return false;
        if (activeLabel && !t.labels.some((l) => l.toLowerCase() === activeLabel.toLowerCase())) return false;
        if (searchQuery) {
          const hay = `${t.senderName} ${t.senderAddr} ${t.subject} ${t.snippet} ${t.labels.join(' ')}`.toLowerCase();
          if (!hay.includes(searchQuery)) return false;
        }
        return true;
      })
      .sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt));
  }, [threads, folder, channel, split, readFilter, activeLabel, searchQuery, nowTs]);

  const focusRows = useMemo(() => {
    const rank = (r: UnifiedThread) => {
      let score = r.category === 'important' ? 3 : r.category === 'other' ? 2 : 1;
      if (r.isStarred) score += 2;
      if (r.channel === 'sms' || r.channel === 'call') score += 1;
      return score;
    };
    return threads
      .filter((t) => !t.isTrashed && !t.isArchived && !t.hasDraft && t.unreadCount > 0 && !(t.snoozedUntil && Date.parse(t.snoozedUntil) > nowTs))
      .sort((a, b) => rank(b) - rank(a) || Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt));
  }, [threads, nowTs]);

  const safeFocusIndex = focusRows.length ? Math.min(focusIndex, focusRows.length - 1) : 0;
  const focusThread = focusRows[safeFocusIndex] ?? null;
  const currentThread = useMemo(
    () => threads.find((t) => t.id === selectedThreadId) ?? null,
    [threads, selectedThreadId]
  );

  const allLabels = useMemo(() => {
    const s = new Set<string>(PRESET_LABELS);
    for (const t of threads) {
      for (const l of t.labels || []) s.add(l);
    }
    return Array.from(s);
  }, [threads]);

  const updateThread = useCallback(
    async (
      threadId: string,
      patch: {
        isRead?: boolean;
        isStarred?: boolean;
        isArchived?: boolean;
        isTrashed?: boolean;
        isMuted?: boolean;
        snoozedUntil?: string | null;
        category?: 'important' | 'newsletters' | 'other';
        labels?: string[];
      },
      undoLabel?: string
    ) => {
      const prevThread = threads.find((t) => t.id === threadId);
      setThreads((prev) =>
        prev.map((t) => {
          if (t.id !== threadId) return t;
          const next = { ...t };
          if (patch.isRead !== undefined) next.unreadCount = patch.isRead ? 0 : 1;
          if (patch.isStarred !== undefined) next.isStarred = patch.isStarred;
          if (patch.isArchived !== undefined) {
            next.isArchived = patch.isArchived;
            if (patch.isArchived) next.snoozedUntil = null;
          }
          if (patch.isTrashed !== undefined) {
            next.isTrashed = patch.isTrashed;
            if (patch.isTrashed) next.snoozedUntil = null;
          }
          if (patch.isMuted !== undefined) next.isMuted = patch.isMuted;
          if (patch.snoozedUntil !== undefined) {
            next.snoozedUntil = patch.snoozedUntil;
            if (patch.snoozedUntil) next.isArchived = false;
          }
          if (patch.category !== undefined) next.category = patch.category;
          if (patch.labels !== undefined) next.labels = patch.labels;
          return next;
        })
      );

      if ((patch.isArchived || patch.isTrashed || patch.snoozedUntil) && selectedThreadId === threadId) {
        setSelectedThreadId(null);
      }

      if (undoLabel && prevThread) {
        onToast?.(undoLabel, 'Updated in Unified Inbox.', 'success');
      }

      if (!isCloud) return;
      try {
        await fetch(`/api/mail/threads/${encodeURIComponent(threadId)}/state`, {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
      } catch {
        void loadThreads();
      }
    },
    [threads, selectedThreadId, isCloud, loadThreads, onToast]
  );

  const toggleLabelOnThread = useCallback(
    (thread: UnifiedThread, label: string) => {
      const clean = label.trim().slice(0, 32);
      if (!clean) return;
      const has = thread.labels.includes(clean);
      const nextLabels = has ? thread.labels.filter((l) => l !== clean) : [...thread.labels, clean];
      void updateThread(thread.id, { labels: nextLabels });
    },
    [updateThread]
  );

  const queueSendEmail = useCallback(
    (payload: { threadId?: string; to: string[]; cc?: string[]; bcc?: string[]; subject: string; text: string }) => {
      let undone = false;
      const entry: PendingSend = {
        timer: setTimeout(() => {
          pendingSends.current.delete(entry);
          if (undone) return;
          if (!isCloud || !status?.connected) {
            const newId = `local-${Date.now()}`;
            const nowIso = new Date().toISOString();
            const targetId = payload.threadId || `sent:${newId}`;
            const msg: UnifiedMessage = {
              id: newId,
              channel: 'gmail',
              direction: 'out',
              fromName: activeUser.name || 'You',
              fromAddr: activeUser.email || 'you@vithenafinancial.com',
              toAddrs: payload.to,
              ccAddrs: payload.cc,
              subject: payload.subject,
              snippet: payload.text.slice(0, 180),
              bodyText: payload.text,
              bodyHtml: null,
              sentAt: nowIso,
            };
            setDemoMessages((prev) => ({ ...prev, [targetId]: [...(prev[targetId] || []), msg] }));
            if (!payload.threadId) {
              setThreads((prev) => [
                {
                  id: targetId,
                  externalId: newId,
                  channel: 'gmail',
                  senderName: payload.to[0] || 'Recipient',
                  senderAddr: payload.to.join(', '),
                  phone: '',
                  mailboxAddress: activeUser.email || 'Draft / Local',
                  subject: payload.subject,
                  snippet: payload.text.slice(0, 180),
                  lastMessageAt: nowIso,
                  unreadCount: 0,
                  isStarred: false,
                  isArchived: false,
                  isTrashed: false,
                  isMuted: false,
                  snoozedUntil: null,
                  category: 'important',
                  messageCount: 1,
                  hasAttachments: false,
                  hasDraft: false,
                  isSent: true,
                  labels: [],
                },
                ...prev,
              ]);
            }
            if (!status?.connected) {
              onToast?.('Saved locally (connect Gmail to deliver)', 'Open Setup Gmail to enable live sending via Composio.', 'warning');
            }
            return;
          }
          void fetch('/api/mail/send', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
            .then(async (r) => {
              const d = await r.json();
              if (!r.ok) throw new Error(d.error || 'Could not send email.');
              void loadThreads();
            })
            .catch((err) => {
              onToast?.('Send failed', err instanceof Error ? err.message : undefined, 'danger');
            });
        }, UNDO_SEND_MS),
        cancel: () => {
          undone = true;
          clearTimeout(entry.timer);
          pendingSends.current.delete(entry);
        },
      };
      pendingSends.current.add(entry);
      onToast?.('Sending in 5s…', `To: ${payload.to.join(', ')}`, 'info');
    },
    [isCloud, status?.connected, activeUser.name, activeUser.email, loadThreads, onToast]
  );

  const handleSendInlineReply = useCallback(async () => {
    if (!currentThread || !replyText.trim()) return;
    if (currentThread.channel === 'sms' || currentThread.channel === 'call') {
      const nowIso = new Date().toISOString();
      const body = replyText.trim();
      setReplyText('');
      setReplyOpen(false);
      if (!isCloud) {
        setDemoMessages((prev) => ({
          ...prev,
          [currentThread.id]: [
            ...(prev[currentThread.id] || []),
            {
              id: `sms-${Date.now()}`,
              channel: 'sms',
              direction: 'out',
              fromName: 'You',
              fromAddr: 'iAgent SMS',
              toAddrs: [currentThread.phone],
              snippet: body.slice(0, 180),
              bodyText: body,
              bodyHtml: null,
              sentAt: nowIso,
            },
          ],
        }));
        onToast?.('SMS reply queued (demo)', `To ${currentThread.senderName || currentThread.phone}`, 'success');
        return;
      }
      try {
        const r = await fetch('/api/ai-outreach/messages/send', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientName: currentThread.senderName,
            clientPhone: currentThread.phone,
            body,
          }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Could not send SMS.');
        onToast?.('SMS sent', `Delivered to ${currentThread.phone}`, 'success');
        void loadThreads();
      } catch (err) {
        onToast?.('SMS failed', err instanceof Error ? err.message : undefined, 'danger');
      }
      return;
    }

    // Gmail reply
    const cc = replyCc
      .split(/[\s,;]+/)
      .map((x) => x.trim().toLowerCase())
      .filter((x) => x.includes('@'));
    queueSendEmail({
      threadId: currentThread.id,
      to: [currentThread.senderAddr],
      ...(cc.length ? { cc } : {}),
      subject: currentThread.subject.startsWith('Re:') ? currentThread.subject : `Re: ${currentThread.subject}`,
      text: replyText.trim(),
    });
    setReplyText('');
    setReplyCc('');
    setShowReplyCc(false);
    setReplyOpen(false);
  }, [currentThread, replyText, replyCc, isCloud, loadThreads, onToast, queueSendEmail]);

  const handleConnectGmail = async () => {
    if (!isCloud || connecting) return;
    setConnecting(true);
    try {
      const r = await fetch('/api/mail/gmail/connect', {
        method: 'POST',
        credentials: 'include',
      });
      const d = await r.json();
      if (!r.ok || !d.url) throw new Error(d.error || 'Could not start Gmail OAuth.');
      const url = new URL(d.url);
      if (url.protocol !== 'https:') throw new Error('Invalid authorization link returned.');
      window.location.assign(url.href);
    } catch (err) {
      onToast?.('Gmail connect unavailable', err instanceof Error ? err.message : undefined, 'warning');
      setConnecting(false);
    }
  };

  const handleDisconnectGmail = async () => {
    if (!isCloud) return;
    try {
      await fetch('/api/mail/gmail/connection', { method: 'DELETE', credentials: 'include' });
      onToast?.('Gmail disconnected', 'OAuth connection removed and revoked at Composio.', 'info');
      await loadStatus();
      await loadThreads();
    } catch {
      onToast?.('Disconnect failed', 'Please try again.', 'danger');
    }
  };

  const handleSendTestEmail = async () => {
    if (!isCloud || testingGmail) return;
    setTestingGmail(true);
    try {
      const r = await fetch('/api/mail/gmail/test-send', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || 'Self-test failed.');
      onToast?.('Own-inbox self-test sent', `Verified ${d.accountEmail} for live campaigns.`, 'success');
      await loadStatus();
    } catch (err) {
      onToast?.('Self-test failed', err instanceof Error ? err.message : undefined, 'warning');
    } finally {
      setTestingGmail(false);
    }
  };

  // Superhuman keyboard shortcut engine
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const inField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (event.key === 'Escape') {
        if (labelMenuOpen || snoozeMenuOpen || moreMenuOpen) {
          setLabelMenuOpen(false);
          setSnoozeMenuOpen(false);
          setMoreMenuOpen(false);
          return;
        }
        if (replyOpen && !replyText.trim()) {
          setReplyOpen(false);
          return;
        }
        if (inField) {
          target.blur();
          return;
        }
        setSelectedThreadId(null);
        return;
      }

      if (inField || event.metaKey || event.ctrlKey || event.altKey) return;
      if (composeOpen || connectOpen || rulesOpen || shortcutsOpen || mobileDrawerOpen) return;

      const row = focusMode ? focusThread : visibleThreads[focusedIndex];
      if (event.key === '/') {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key === '?') {
        event.preventDefault();
        setShortcutsOpen(true);
      } else if (event.key === 'c') {
        event.preventDefault();
        setComposeOpen(true);
      } else if (event.key === 'f') {
        event.preventDefault();
        setFocusMode((v) => !v);
        setFocusIndex(0);
      } else if (focusMode && !selectedThreadId && event.key === 'ArrowRight') {
        event.preventDefault();
        setFocusIndex((i) => Math.min(Math.max(0, focusRows.length - 1), i + 1));
      } else if (focusMode && !selectedThreadId && event.key === 'ArrowLeft') {
        event.preventDefault();
        setFocusIndex((i) => Math.max(0, i - 1));
      } else if (event.key === 'j') {
        event.preventDefault();
        const next = Math.min(Math.max(0, visibleThreads.length - 1), focusedIndex + 1);
        setFocusedIndex(next);
        if (visibleThreads[next]) setSelectedThreadId(visibleThreads[next].id);
      } else if (event.key === 'k') {
        event.preventDefault();
        const prev = Math.max(0, focusedIndex - 1);
        setFocusedIndex(prev);
        if (visibleThreads[prev]) setSelectedThreadId(visibleThreads[prev].id);
      } else if (event.key === 'Enter' && row && !selectedThreadId) {
        event.preventDefault();
        setSelectedThreadId(row.id);
      } else if (event.key === 'e' && (currentThread || row)) {
        event.preventDefault();
        const targetThread = currentThread ?? row!;
        void updateThread(
          targetThread.id,
          { isArchived: !targetThread.isArchived },
          targetThread.isArchived ? 'Moved to Inbox' : 'Archived'
        );
      } else if (event.key === 's' && (currentThread || row)) {
        event.preventDefault();
        const targetThread = currentThread ?? row!;
        void updateThread(targetThread.id, { isStarred: !targetThread.isStarred });
      } else if (event.key === 'u' && (currentThread || row)) {
        event.preventDefault();
        const targetThread = currentThread ?? row!;
        void updateThread(targetThread.id, { isRead: targetThread.unreadCount > 0 });
      } else if (event.key === 'h' && (currentThread || row)) {
        event.preventDefault();
        const targetThread = currentThread ?? row!;
        void updateThread(targetThread.id, { snoozedUntil: snoozePresets()[0].iso }, 'Snoozed 3h');
      } else if (event.key === 'r' && currentThread) {
        event.preventDefault();
        setReplyOpen(true);
        setTimeout(() => replyRef.current?.focus(), 0);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    composeOpen,
    connectOpen,
    currentThread,
    focusMode,
    focusRows.length,
    focusThread,
    focusedIndex,
    labelMenuOpen,
    mobileDrawerOpen,
    moreMenuOpen,
    replyOpen,
    replyText,
    rulesOpen,
    selectedThreadId,
    shortcutsOpen,
    snoozeMenuOpen,
    updateThread,
    visibleThreads,
  ]);

  function renderSidebar(inDrawer: boolean) {
    const pickFolder = (f: MailFolder) => {
      setFocusMode(false);
      setFolder(f);
      setSelectedThreadId(null);
      if (inDrawer) setMobileDrawerOpen(false);
    };
    const pickChannel = (ch: MailChannel) => {
      setChannel(ch);
      setSelectedThreadId(null);
      if (inDrawer) setMobileDrawerOpen(false);
    };

    return (
      <div className="flex h-full flex-col gap-4">
        <button
          type="button"
          onClick={() => {
            setComposeOpen(true);
            if (inDrawer) setMobileDrawerOpen(false);
          }}
          className="primary-glass-btn flex h-10 w-full items-center justify-center gap-2 rounded-xl px-4 text-[13.5px] font-semibold cursor-pointer"
        >
          <PenSquare className="h-4 w-4" />
          Compose
        </button>

        {/* Folders */}
        <nav className="space-y-0.5" aria-label="Mail folders">
          {FOLDERS.map(({ id, label, Icon }) => {
            const count =
              id === 'inbox'
                ? counts.inbox
                : id === 'starred'
                  ? counts.starred
                  : id === 'snoozed'
                    ? counts.snoozed
                    : id === 'drafts'
                      ? counts.drafts
                      : 0;
            const active = folder === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => pickFolder(id)}
                className={`flex min-h-9 w-full items-center justify-between rounded-xl px-3 text-[13px] transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-fill-hover)] font-semibold text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 opacity-85" />
                  {label}
                </span>
                {count > 0 && <span className="text-[11.5px] tabular-nums opacity-75">{count}</span>}
              </button>
            );
          })}
        </nav>

        {/* Unified Channels */}
        <div className="space-y-1 border-t border-[var(--divider)] pt-3">
          <p className="px-3 text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Channels
          </p>
          {CHANNELS.map(({ id, label, Icon }) => {
            const active = channel === id;
            const cnt = id === 'all' ? counts.inbox : counts[id];
            return (
              <button
                key={id}
                type="button"
                onClick={() => pickChannel(id)}
                className={`flex min-h-8.5 w-full items-center justify-between rounded-xl px-3 text-[12.5px] transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-fill-hover)] font-semibold text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-3.5 w-3.5 opacity-80" />
                  {label}
                </span>
                {cnt > 0 && <span className="text-[11px] tabular-nums opacity-70">{cnt}</span>}
              </button>
            );
          })}
        </div>

        {/* Labels */}
        <div className="space-y-1 border-t border-[var(--divider)] pt-3">
          <p className="px-3 text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Labels
          </p>
          <div className="flex flex-wrap gap-1.5 px-2 pt-1">
            {allLabels.map((lbl) => {
              const active = activeLabel === lbl;
              return (
                <button
                  key={lbl}
                  type="button"
                  onClick={() => {
                    setActiveLabel(active ? '' : lbl);
                    if (inDrawer) setMobileDrawerOpen(false);
                  }}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                    active
                      ? 'border-transparent bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'border-[var(--divider)] bg-[var(--bg-fill)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {lbl}
                </button>
              );
            })}
          </div>
        </div>

        {/* Utilities */}
        <div className="mt-auto space-y-1 border-t border-[var(--divider)] pt-3">
          <button
            type="button"
            onClick={() => {
              setConnectOpen(true);
              if (inDrawer) setMobileDrawerOpen(false);
            }}
            className="flex min-h-9 w-full items-center justify-between rounded-xl px-3 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Link2 className="h-3.5 w-3.5" />
              Gmail Setup
            </span>
            <span
              className={`h-2 w-2 rounded-full ${
                status?.connected ? 'bg-[var(--status-ok)]' : 'bg-[var(--status-warn)]'
              }`}
            />
          </button>
          <button
            type="button"
            onClick={() => {
              setRulesOpen(true);
              if (inDrawer) setMobileDrawerOpen(false);
            }}
            className="flex min-h-8 w-full items-center gap-2 rounded-xl px-3 text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Filter className="h-3.5 w-3.5" />
            Triage rules
          </button>
          <button
            type="button"
            onClick={() => {
              setShortcutsOpen(true);
              if (inDrawer) setMobileDrawerOpen(false);
            }}
            className="hidden min-h-8 w-full items-center gap-2 rounded-xl px-3 text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)] cursor-pointer lg:flex"
          >
            <Keyboard className="h-3.5 w-3.5" />
            Shortcuts (?)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-in space-y-3">
      {/* Top compact header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="type-title-1 flex items-center gap-2.5">
            Inbox
            {counts.unread > 0 && (
              <span className="rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums text-[var(--accent-fg)]">
                {counts.unread}
              </span>
            )}
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
            Unified Gmail, SMS &amp; AI Calls · Press <kbd className="rounded border border-[var(--divider)] bg-[var(--bg-fill)] px-1 font-mono text-[11px]">?</kbd> for shortcuts
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {canAccessChat && onOpenChat ? (
            <button
              type="button"
              onClick={onOpenChat}
              className="glass-btn inline-flex items-center justify-center gap-2 rounded-full px-4 min-h-[44px] sm:min-h-0 sm:px-3.5 sm:py-2 text-[13px] sm:text-[12.5px] font-medium cursor-pointer"
            >
              <MessageCircle className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-[var(--accent)]" />
              <span>Team Chat</span>
              {chatUnreadCount > 0 ? (
                <span className="rounded-full bg-[var(--accent)] px-1.5 min-w-[18px] h-[18px] text-[10.5px] font-semibold tabular-nums text-[var(--accent-fg)] flex items-center justify-center">
                  {chatUnreadCount > 99 ? '99+' : chatUnreadCount}
                </span>
              ) : null}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setConnectOpen(true)}
            className={`glass-btn inline-flex items-center justify-center gap-2 rounded-full px-4 min-h-[44px] sm:min-h-0 sm:px-3.5 sm:py-2 text-[13px] sm:text-[12.5px] font-medium cursor-pointer ${
              status?.connected ? 'border-[var(--status-ok-border)] text-[var(--status-ok)]' : ''
            }`}
          >
            <Mail className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />
            <span className="truncate max-w-[180px] sm:max-w-none">
              {status?.connected
                ? status.accountEmail || 'Gmail connected'
                : 'Connect Gmail'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setComposeOpen(true)}
            className="primary-glass-btn inline-flex items-center justify-center gap-1.5 rounded-full px-4 min-h-[44px] sm:min-h-0 sm:py-2 text-[13px] sm:text-[12.5px] font-semibold cursor-pointer lg:hidden flex-1 sm:flex-initial"
          >
            <PenSquare className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            Compose
          </button>
        </div>
      </div>

      {/* Gmail setup / preview banner when not yet connected */}
      {!status?.connected && (
        <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--divider)] px-4 py-3 text-[12.5px]">
          <div className="flex items-center gap-2.5 text-[var(--text-secondary)]">
            <Sparkles className="h-4 w-4 shrink-0 text-[var(--text-primary)]" />
            <span>
              {isCloud
                ? 'Connect your Gmail account via Google to read, triage, compose, and reply inline alongside SMS & AI Calls.'
                : 'Previewing Superhuman-style Unified Inbox with sample Gmail, SMS & AI Call threads.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setConnectOpen(true)}
            className="font-semibold text-[var(--text-primary)] underline underline-offset-4 hover:opacity-80 cursor-pointer"
          >
            How to connect Gmail →
          </button>
        </div>
      )}

      {gmailWarning && (
        <div className="rounded-xl border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-4 py-2.5 text-[12.5px] text-[var(--status-warn)]">
          Gmail sync notice: {gmailWarning}
        </div>
      )}

      {/* Three-Pane Liquid Glass Workspace */}
      <div className="flex min-h-[68vh] gap-3 overflow-hidden">
        {/* Left Rail (desktop) */}
        <aside className="glass-card hidden w-56 shrink-0 flex-col rounded-[22px] p-3 lg:flex">
          {renderSidebar(false)}
        </aside>

        {/* Thread List / Focus Deck */}
        <section
          aria-label="Conversations"
          className={`${
            selectedThreadId ? 'hidden lg:flex' : 'flex'
          } glass-card min-w-0 flex-1 flex-col overflow-hidden rounded-[22px] lg:max-w-[410px]`}
        >
          {/* Mobile header */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--divider)] px-2.5 py-2 lg:hidden">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Open folders"
                onClick={() => setMobileDrawerOpen(true)}
                className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--bg-fill)] cursor-pointer"
              >
                <Menu className="h-5 w-5" />
              </button>
              <span className="text-[16px] font-semibold capitalize">{folder}</span>
            </div>
            <button
              type="button"
              aria-label="Refresh inbox"
              onClick={() => void loadThreads()}
              className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--bg-fill)] cursor-pointer"
            >
              <RefreshCw className={`h-[18px] w-[18px] ${loadingList ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Search + Inbox/Focus + Split tabs */}
          <div className="space-y-2.5 border-b border-[var(--divider)] p-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  ref={searchRef}
                  aria-label="Search inbox"
                  placeholder="Search mail, SMS, labels…  (/)"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="glass-input h-11 lg:h-9 rounded-xl pl-9 pr-9 text-[16px] lg:text-[13px]"
                />
                {searchInput && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchInput('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                aria-label="Refresh inbox"
                onClick={() => void loadThreads()}
                className="glass-btn hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl lg:flex cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {folder === 'inbox' && (
              <>
                {/* Inbox vs Focus segmented switch */}
                <div className="flex items-center gap-1 rounded-xl border border-[var(--divider)] bg-[var(--bg-fill)] p-1" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!focusMode}
                    onClick={() => setFocusMode(false)}
                    className={`flex-1 rounded-lg px-3 py-1.5 text-[12px] font-medium transition cursor-pointer ${
                      !focusMode
                        ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    List
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={focusMode}
                    onClick={() => {
                      setFocusMode(true);
                      setFocusIndex(0);
                      setSelectedThreadId(null);
                    }}
                    className={`flex-1 rounded-lg px-3 py-1.5 text-[12px] font-medium transition cursor-pointer ${
                      focusMode
                        ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Sparkles className="mr-1 inline h-3 w-3" />
                    Focus
                    {focusRows.length > 0 && (
                      <span className="ml-1.5 tabular-nums opacity-70">{focusRows.length}</span>
                    )}
                  </button>
                </div>

                {!focusMode && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1 overflow-x-auto" role="tablist">
                      {SPLITS.map(({ id, label }) => {
                        const active = split === id;
                        const cnt = id === 'all' ? counts.inbox : counts[id];
                        return (
                          <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setSplit(id)}
                            className={`shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition cursor-pointer ${
                              active
                                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                : 'text-[var(--text-muted)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {label}
                            {cnt > 0 && <span className="ml-1 tabular-nums opacity-75">{cnt}</span>}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-1">
                      {(['all', 'unread'] as const).map((rf) => (
                        <button
                          key={rf}
                          type="button"
                          onClick={() => setReadFilter(rf)}
                          className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium capitalize transition cursor-pointer ${
                            readFilter === rf
                              ? 'border-[var(--accent)] bg-[var(--bg-fill-hover)] text-[var(--text-primary)]'
                              : 'border-[var(--divider)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {rf}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* List or Focus Deck Body */}
          <div className="min-h-0 flex-1 divide-y divide-[var(--divider)] overflow-y-auto">
            {focusMode ? (
              <div className="flex h-full min-h-[380px] flex-col justify-center gap-4 p-4">
                <div className="flex items-center justify-between text-[12px] text-[var(--text-muted)]">
                  <span className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-[var(--status-ok)]" />
                    Focus triage stack
                  </span>
                  <span className="tabular-nums">
                    {focusRows.length ? `${safeFocusIndex + 1} / ${focusRows.length}` : '0 / 0'}
                  </span>
                </div>

                {focusThread ? (
                  <div className="relative">
                    {focusRows.length > 1 && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-3 -bottom-2 h-8 rounded-3xl border border-[var(--divider)] bg-[var(--bg-fill)]"
                      />
                    )}
                    <div
                      key={focusThread.id}
                      onPointerDown={(e) => {
                        if ((e.target as HTMLElement).closest('button, a')) return;
                        focusDragStartX.current = e.clientX;
                        setFocusDragging(true);
                        e.currentTarget.setPointerCapture(e.pointerId);
                      }}
                      onPointerMove={(e) => {
                        if (focusDragStartX.current === null) return;
                        setFocusDragX(e.clientX - focusDragStartX.current);
                      }}
                      onPointerUp={() => {
                        if (focusDragStartX.current === null) return;
                        const delta = focusDragX;
                        focusDragStartX.current = null;
                        setFocusDragging(false);
                        setFocusDragX(0);
                        if (Math.abs(delta) > 65) {
                          setFocusIndex((idx) =>
                            Math.max(0, Math.min(focusRows.length - 1, idx + (delta < 0 ? 1 : -1)))
                          );
                        }
                      }}
                      style={{
                        transform: focusDragX
                          ? `translateX(${focusDragX}px) rotate(${focusDragX * 0.02}deg)`
                          : undefined,
                        transition: focusDragging ? 'none' : 'transform 200ms ease-out',
                      }}
                      className="mail-focus-card glass-elevated relative flex min-h-[300px] touch-pan-y select-none flex-col justify-between overflow-hidden rounded-[24px] p-5"
                    >
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                          <ChannelBadge channel={focusThread.channel} />
                          {focusThread.isStarred && (
                            <span className="rounded-full border border-[var(--divider)] px-2 py-0.5 font-medium text-[var(--text-primary)]">
                              Priority
                            </span>
                          )}
                          <span className="ml-auto tabular-nums">{formatMailTime(focusThread.lastMessageAt)}</span>
                        </div>
                        <div>
                          <p className="text-[16px] font-semibold text-[var(--text-primary)]">
                            {senderLabel(focusThread.senderName, focusThread.senderAddr)}
                          </p>
                          <p className="mt-0.5 text-[13.5px] font-medium text-[var(--text-secondary)]">
                            {focusThread.subject}
                          </p>
                        </div>
                        <p className="line-clamp-5 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                          {focusThread.snippet}
                        </p>
                        {focusThread.labels.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {focusThread.labels.map((l) => (
                              <span key={l} className="rounded-full bg-[var(--bg-fill)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                                {l}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="mt-5 space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedThreadId(focusThread.id)}
                            className="primary-glass-btn inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
                          >
                            <MailOpen className="h-3.5 w-3.5" /> Open
                          </button>
                          <div className="ml-auto flex items-center gap-1">
                            <button
                              type="button"
                              aria-label="Star"
                              onClick={() => void updateThread(focusThread.id, { isStarred: !focusThread.isStarred })}
                              className="glass-btn flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
                            >
                              <Star className={`h-3.5 w-3.5 ${focusThread.isStarred ? 'fill-current' : ''}`} />
                            </button>
                            <button
                              type="button"
                              aria-label="Snooze 3h"
                              onClick={() => void updateThread(focusThread.id, { snoozedUntil: snoozePresets()[0].iso }, 'Snoozed 3h')}
                              className="glass-btn flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
                            >
                              <Clock className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Archive"
                              onClick={() => void updateThread(focusThread.id, { isArchived: true }, 'Archived')}
                              className="glass-btn flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="flex items-center justify-between border-t border-[var(--divider)] pt-2.5">
                          <button
                            type="button"
                            disabled={safeFocusIndex === 0}
                            onClick={() => setFocusIndex((i) => Math.max(0, i - 1))}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowLeft className="h-3.5 w-3.5" /> Previous
                          </button>
                          <button
                            type="button"
                            disabled={safeFocusIndex >= focusRows.length - 1}
                            onClick={() => setFocusIndex((i) => Math.min(focusRows.length - 1, i + 1))}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] disabled:opacity-35 cursor-pointer"
                          >
                            Next <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                    <Sparkles className="h-7 w-7 text-[var(--text-muted)] opacity-50" />
                    <p className="text-[14px] font-semibold">Inbox Zero in Focus!</p>
                    <p className="text-[12px] text-[var(--text-muted)]">All unread priority conversations are triaged.</p>
                  </div>
                )}
              </div>
            ) : error ? (
              <p className="p-5 text-[13px] text-[var(--status-danger)]" role="alert">
                {error}
              </p>
            ) : visibleThreads.length === 0 ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 p-8 text-center">
                <Mail className="h-7 w-7 text-[var(--text-muted)] opacity-45" />
                <p className="text-[14px] font-medium text-[var(--text-primary)]">You&apos;re all caught up</p>
                <p className="text-[12px] text-[var(--text-muted)]">
                  No conversations match this folder or filter.
                </p>
              </div>
            ) : (
              visibleThreads.map((row, idx) => {
                const selected = selectedThreadId === row.id;
                const focused = focusedIndex === idx && !selectedThreadId;
                return (
                  <div
                    key={row.id}
                    className={`mail-row-enter group relative transition-colors ${
                      selected
                        ? 'bg-[var(--bg-fill-hover)]'
                        : focused
                          ? 'bg-[var(--bg-fill)]'
                          : 'hover:bg-[var(--bg-fill)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setFocusedIndex(idx);
                        setSelectedThreadId(row.id);
                        setReplyOpen(false);
                      }}
                      className="flex w-full items-start gap-3 px-4 py-3.5 text-left cursor-pointer"
                    >
                      <div className="relative mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--bg-fill-hover)] text-[12px] font-semibold text-[var(--text-primary)]">
                        {senderInitial(senderLabel(row.senderName, row.senderAddr))}
                        {row.unreadCount > 0 && (
                          <span
                            aria-hidden="true"
                            className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--bg-elevated)] bg-[var(--accent)]"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`truncate text-[13.5px] ${
                              row.unreadCount > 0
                                ? 'font-semibold text-[var(--text-primary)]'
                                : 'font-medium text-[var(--text-secondary)]'
                            }`}
                          >
                            {senderLabel(row.senderName, row.senderAddr)}
                          </span>
                          <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted)] lg:group-hover:invisible">
                            {formatMailTime(row.lastMessageAt)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <span
                            className={`truncate text-[13px] ${
                              row.unreadCount > 0
                                ? 'font-medium text-[var(--text-primary)]'
                                : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            {row.subject}
                          </span>
                          {row.messageCount > 1 && (
                            <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]">
                              {row.messageCount}
                            </span>
                          )}
                          {row.hasAttachments && <Paperclip className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />}
                        </div>
                        <p className="mt-0.5 line-clamp-1 text-[12px] text-[var(--text-muted)]">{row.snippet}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <ChannelBadge channel={row.channel} />
                          {row.isStarred && <Star className="h-3 w-3 fill-[var(--status-warn)] text-[var(--status-warn)]" />}
                          {row.labels.slice(0, 2).map((lbl) => (
                            <span
                              key={lbl}
                              className="rounded-full bg-[var(--bg-fill)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)]"
                            >
                              {lbl}
                            </span>
                          ))}
                        </div>
                      </div>
                    </button>

                    {/* Superhuman hover triage actions */}
                    <div className="absolute right-2.5 top-2.5 hidden items-center gap-0.5 rounded-lg border border-[var(--divider)] bg-[var(--bg-elevated)] p-0.5 shadow-sm lg:group-hover:flex">
                      <button
                        type="button"
                        title={row.unreadCount > 0 ? 'Mark read (u)' : 'Mark unread (u)'}
                        onClick={() => void updateThread(row.id, { isRead: row.unreadCount > 0 })}
                        className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] cursor-pointer"
                      >
                        {row.unreadCount > 0 ? <MailOpen className="h-3.5 w-3.5" /> : <Mail className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        title="Snooze 3h (h)"
                        onClick={() => void updateThread(row.id, { snoozedUntil: snoozePresets()[0].iso }, 'Snoozed 3h')}
                        className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] cursor-pointer"
                      >
                        <Clock className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title={row.isArchived ? 'Move to Inbox (e)' : 'Archive (e)'}
                        onClick={() =>
                          void updateThread(
                            row.id,
                            { isArchived: !row.isArchived },
                            row.isArchived ? 'Moved to Inbox' : 'Archived'
                          )
                        }
                        className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] cursor-pointer"
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title={row.isStarred ? 'Unstar (s)' : 'Star (s)'}
                        onClick={() => void updateThread(row.id, { isStarred: !row.isStarred })}
                        className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] cursor-pointer"
                      >
                        <Star className={`h-3.5 w-3.5 ${row.isStarred ? 'fill-current' : ''}`} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Reading Pane */}
        <section
          aria-label="Conversation detail"
          className={`${
            selectedThreadId ? 'mail-pane-enter flex' : 'hidden lg:flex'
          } glass-card min-w-0 flex-1 flex-col overflow-hidden rounded-[22px]`}
        >
          {!currentThread ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-[var(--text-muted)]">
              <MailOpen className="h-8 w-8 opacity-35" />
              <p className="text-[14px] font-medium text-[var(--text-secondary)]">Select a conversation</p>
              <p className="text-[12px]">
                Use <kbd className="rounded border border-[var(--divider)] bg-[var(--bg-fill)] px-1 font-mono text-[11px]">j</kbd> /{' '}
                <kbd className="rounded border border-[var(--divider)] bg-[var(--bg-fill)] px-1 font-mono text-[11px]">k</kbd> to navigate ·{' '}
                <kbd className="rounded border border-[var(--divider)] bg-[var(--bg-fill)] px-1 font-mono text-[11px]">e</kbd> archive ·{' '}
                <kbd className="rounded border border-[var(--divider)] bg-[var(--bg-fill)] px-1 font-mono text-[11px]">h</kbd> snooze ·{' '}
                <kbd className="rounded border border-[var(--divider)] bg-[var(--bg-fill)] px-1 font-mono text-[11px]">c</kbd> compose
              </p>
            </div>
          ) : (
            <>
              {/* Thread header & toolbar */}
              <header className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--divider)] px-4 py-3.5 sm:px-5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Back to list"
                      onClick={() => setSelectedThreadId(null)}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-[var(--bg-fill)] lg:hidden cursor-pointer"
                    >
                      <ArrowLeft className="h-5 w-5" />
                    </button>
                    <h2 className="truncate text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
                      {currentThread.subject}
                    </h2>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-muted)]">
                    <ChannelBadge channel={currentThread.channel} />
                    <span>{currentThread.senderAddr}</span>
                    {currentThread.labels.map((lbl) => (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() => toggleLabelOnThread(currentThread, lbl)}
                        title="Click to remove label"
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--divider)] bg-[var(--bg-fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        {lbl} <X className="h-2.5 w-2.5" />
                      </button>
                    ))}
                  </div>
                </div>

                {/* Action icons */}
                <div className="relative flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    title={currentThread.unreadCount > 0 ? 'Mark read' : 'Mark unread'}
                    onClick={() => void updateThread(currentThread.id, { isRead: currentThread.unreadCount > 0 })}
                    className="glass-btn flex h-11 w-11 sm:h-8 sm:w-8 items-center justify-center rounded-full cursor-pointer"
                  >
                    {currentThread.unreadCount > 0 ? <MailOpen className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    title={currentThread.isStarred ? 'Unstar' : 'Star'}
                    onClick={() => void updateThread(currentThread.id, { isStarred: !currentThread.isStarred })}
                    className="glass-btn flex h-11 w-11 sm:h-8 sm:w-8 items-center justify-center rounded-full cursor-pointer"
                  >
                    <Star className={`h-4 w-4 ${currentThread.isStarred ? 'fill-[var(--status-warn)] text-[var(--status-warn)]' : ''}`} />
                  </button>

                  {/* Labels dropdown */}
                  <div className="relative">
                    <button
                      type="button"
                      title="Labels"
                      onClick={() => {
                        setLabelMenuOpen((v) => !v);
                        setSnoozeMenuOpen(false);
                        setMoreMenuOpen(false);
                      }}
                      className="glass-btn flex h-11 w-11 sm:h-8 sm:w-8 items-center justify-center rounded-full cursor-pointer"
                    >
                      <Tag className="h-4 w-4" />
                    </button>
                    {labelMenuOpen && (
                      <div className="glass-elevated absolute right-0 top-10 z-30 w-52 rounded-2xl p-2 shadow-xl">
                        <p className="px-2 pb-1 text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                          Apply label
                        </p>
                        {allLabels.map((lbl) => {
                          const has = currentThread.labels.includes(lbl);
                          return (
                            <button
                              key={lbl}
                              type="button"
                              onClick={() => toggleLabelOnThread(currentThread, lbl)}
                              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-fill)] cursor-pointer"
                            >
                              <span>{lbl}</span>
                              {has && <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />}
                            </button>
                          );
                        })}
                        <form
                          className="mt-1.5 flex gap-1 border-t border-[var(--divider)] pt-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!customLabelInput.trim()) return;
                            toggleLabelOnThread(currentThread, customLabelInput);
                            setCustomLabelInput('');
                          }}
                        >
                          <input
                            value={customLabelInput}
                            onChange={(e) => setCustomLabelInput(e.target.value)}
                            placeholder="New label…"
                            className="glass-input h-7 flex-1 rounded-lg px-2 text-[11.5px]"
                          />
                          <button type="submit" className="glass-btn rounded-lg px-2 text-[11px] font-semibold cursor-pointer">
                            Add
                          </button>
                        </form>
                      </div>
                    )}
                  </div>

                  {/* Snooze dropdown */}
                  <div className="relative">
                    <button
                      type="button"
                      title="Snooze"
                      onClick={() => {
                        setSnoozeMenuOpen((v) => !v);
                        setLabelMenuOpen(false);
                        setMoreMenuOpen(false);
                      }}
                      className="glass-btn flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
                    >
                      <Clock className="h-4 w-4" />
                    </button>
                    {snoozeMenuOpen && (
                      <div className="glass-elevated absolute right-0 top-10 z-30 w-52 rounded-2xl p-1.5 shadow-xl">
                        {snoozePresets().map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              setSnoozeMenuOpen(false);
                              void updateThread(currentThread.id, { snoozedUntil: preset.iso }, `Snoozed: ${preset.label}`);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[12.5px] hover:bg-[var(--bg-fill)] cursor-pointer"
                          >
                            <Clock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    title={currentThread.isArchived ? 'Move to Inbox' : 'Archive'}
                    onClick={() =>
                      void updateThread(
                        currentThread.id,
                        { isArchived: !currentThread.isArchived },
                        currentThread.isArchived ? 'Moved to Inbox' : 'Archived'
                      )
                    }
                    className="glass-btn flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
                  >
                    <Archive className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    title={currentThread.isTrashed ? 'Restore' : 'Move to Trash'}
                    onClick={() =>
                      void updateThread(
                        currentThread.id,
                        { isTrashed: !currentThread.isTrashed },
                        currentThread.isTrashed ? 'Restored' : 'Moved to Trash'
                      )
                    }
                    className="glass-btn flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>

                  {/* More actions */}
                  <div className="relative">
                    <button
                      type="button"
                      title="More actions"
                      onClick={() => {
                        setMoreMenuOpen((v) => !v);
                        setLabelMenuOpen(false);
                        setSnoozeMenuOpen(false);
                      }}
                      className="glass-btn flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                    {moreMenuOpen && (
                      <div className="glass-elevated absolute right-0 top-10 z-30 w-48 rounded-2xl p-1.5 shadow-xl">
                        <button
                          type="button"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setShowHtml((v) => !v);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[12.5px] hover:bg-[var(--bg-fill)] cursor-pointer"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          {showHtml ? 'View plain text' : 'View formatted'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            void updateThread(currentThread.id, { isMuted: !currentThread.isMuted }, currentThread.isMuted ? 'Unmuted' : 'Thread muted');
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[12.5px] hover:bg-[var(--bg-fill)] cursor-pointer"
                        >
                          <VolumeX className="h-3.5 w-3.5" />
                          {currentThread.isMuted ? 'Unmute thread' : 'Mute thread'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            void updateThread(currentThread.id, { isArchived: true }, 'Sender archived');
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[12.5px] text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Block &amp; archive
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </header>

              {/* Messages Timeline */}
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
                {loadingThread ? (
                  <div className="space-y-2 rounded-2xl border border-[var(--divider)] bg-[var(--bg-fill)] p-4 animate-pulse">
                    <div className="h-4 w-40 rounded bg-[var(--bg-fill-hover)]" />
                    <div className="h-3 w-full rounded bg-[var(--bg-fill-hover)]" />
                    <div className="h-3 w-2/3 rounded bg-[var(--bg-fill-hover)]" />
                  </div>
                ) : threadMessages.length === 0 ? (
                  <article className="rounded-2xl border border-[var(--divider)] bg-[var(--bg-fill)] p-4">
                    <p className="text-[13.5px] leading-relaxed text-[var(--text-primary)]">{currentThread.snippet}</p>
                  </article>
                ) : (
                  threadMessages.map((msg) => (
                    <article
                      key={msg.id}
                      className={`rounded-2xl border p-4 ${
                        msg.direction === 'out'
                          ? 'border-[var(--divider)] bg-[var(--bg-fill)]'
                          : 'border-[var(--glass-border)] bg-[var(--glass-bg-strong)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-fill-hover)] text-[11.5px] font-semibold">
                            {senderInitial(senderLabel(msg.fromName, msg.fromAddr))}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                              {senderLabel(msg.fromName, msg.fromAddr)}
                            </p>
                            <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                              {msg.fromAddr}
                              {msg.toAddrs?.length ? ` → ${msg.toAddrs.join(', ')}` : ''}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]">
                          {formatFullMailDate(msg.sentAt)}
                        </span>
                      </div>
                      <div className="mt-3">
                        <EmailBody
                          bodyHtml={msg.bodyHtml}
                          bodyText={msg.bodyText}
                          snippet={msg.snippet}
                          preferHtml={showHtml}
                        />
                      </div>
                    </article>
                  ))
                )}

                {/* Inline Reply Composer */}
                {replyOpen ? (
                  <div className="mail-row-enter space-y-2.5 rounded-2xl border border-[var(--divider)] bg-[var(--glass-bg-elevated)] p-3.5">
                    <div className="flex items-center justify-between text-[12px] text-[var(--text-muted)]">
                      <span>
                        {currentThread.channel === 'gmail'
                          ? `Reply via Gmail to ${currentThread.senderAddr}`
                          : `Reply via SMS to ${currentThread.phone}`}
                      </span>
                      {currentThread.channel === 'gmail' && !showReplyCc && (
                        <button
                          type="button"
                          onClick={() => setShowReplyCc(true)}
                          className="font-medium hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Cc
                        </button>
                      )}
                    </div>
                    {showReplyCc && (
                      <input
                        placeholder="Cc addresses"
                        value={replyCc}
                        onChange={(e) => setReplyCc(e.target.value)}
                        className="glass-input h-8 text-[12px]"
                      />
                    )}
                    <textarea
                      ref={replyRef}
                      rows={4}
                      placeholder={
                        currentThread.channel === 'gmail'
                          ? 'Write your reply… (⌘↵ to send)'
                          : 'Write your text reply… (⌘↵ to send)'
                      }
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          e.preventDefault();
                          void handleSendInlineReply();
                        }
                      }}
                      className="glass-input resize-none text-[14px]"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setReplyOpen(false)}
                        className="glass-btn rounded-full px-3.5 py-1.5 text-xs font-medium cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={!replyText.trim()}
                        onClick={() => void handleSendInlineReply()}
                        className="primary-glass-btn inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-45 cursor-pointer"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {currentThread.channel === 'gmail' ? 'Send Reply' : 'Send SMS'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setReplyOpen(true);
                      setTimeout(() => replyRef.current?.focus(), 0);
                    }}
                    className="glass-btn inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium cursor-pointer"
                  >
                    <Reply className="h-4 w-4" />
                    {currentThread.channel === 'gmail' ? 'Reply (r)' : 'Reply via SMS (r)'}
                  </button>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Mobile Drawer */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-black/50 backdrop-blur-sm lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileDrawerOpen(false);
          }}
        >
          <div className="glass-elevated flex h-full w-72 max-w-[82vw] flex-col p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[16px] font-semibold">Inbox</span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--bg-fill)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">{renderSidebar(true)}</div>
          </div>
        </div>
      )}

      {/* Overlays */}
      <ComposeDialog
        open={composeOpen}
        fromLabel={
          status?.connected && status.accountEmail
            ? status.accountEmail
            : activeUser.email || 'you@vithenafinancial.com'
        }
        gmailConnected={Boolean(status?.connected)}
        onClose={() => setComposeOpen(false)}
        onQueueSend={(payload) => queueSendEmail(payload)}
        onOpenConnect={() => {
          setComposeOpen(false);
          setConnectOpen(true);
        }}
        onSaveDraft={async (payload) => {
          if (isCloud) {
            const response = await fetch('/api/mail/drafts', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            if (!response.ok) throw new Error('Could not save draft. Please retry.');
            await loadThreads();
          } else {
            const id = `draft:${Date.now()}`;
            setThreads((prev) => [
              {
                id,
                externalId: id,
                channel: 'gmail',
                senderName: payload.to[0] || 'Draft',
                senderAddr: payload.to.join(', ') || '(No recipient)',
                phone: '',
                mailboxAddress: 'Draft',
                subject: payload.subject || '(Untitled draft)',
                snippet: payload.text.slice(0, 180),
                lastMessageAt: new Date().toISOString(),
                unreadCount: 0,
                isStarred: false,
                isArchived: false,
                isTrashed: false,
                isMuted: false,
                snoozedUntil: null,
                category: 'other',
                messageCount: 1,
                hasAttachments: false,
                hasDraft: true,
                isSent: false,
                labels: [],
              },
              ...prev,
            ]);
          }
          onToast?.('Draft saved', 'Find it under Drafts anytime.', 'success');
        }}
      />

      <GmailConnectModal
        open={connectOpen}
        status={status}
        isCloud={isCloud}
        connecting={connecting}
        testing={testingGmail}
        onClose={() => setConnectOpen(false)}
        onConnect={() => void handleConnectGmail()}
        onDisconnect={() => void handleDisconnectGmail()}
        onSendTest={() => void handleSendTestEmail()}
      />

      <RulesDialog
        open={rulesOpen}
        rules={rules}
        onClose={() => setRulesOpen(false)}
        onCreate={async (input) => {
          if (isCloud) {
            await fetch('/api/mail/rules', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(input),
            });
            await loadRules();
          } else {
            setRules((prev) => [
              {
                id: `rule-${Date.now()}`,
                match_type: input.matchType,
                match_value: input.matchValue,
                action: input.action,
              },
              ...prev,
            ]);
          }
          onToast?.('Rule added', `${input.matchValue} → ${input.action}`, 'success');
        }}
        onRemove={async (id) => {
          if (isCloud) {
            await fetch(`/api/mail/rules/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'include' });
            await loadRules();
          } else {
            setRules((prev) => prev.filter((r) => r.id !== id));
          }
        }}
      />

      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
