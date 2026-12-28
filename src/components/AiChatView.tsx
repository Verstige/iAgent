/**
 * Level-3 Daystack-style Copilot interface (account-scoped assistant with confirmed actions).
 * Adapted welcome-hero & calm chat layout from DaystackOS / DEV-BOT (Apache 2.0) — see /NOTICE.
 * Re-styled to iAgent's Quiet Liquid Glass design system.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  KeyRound,
  Lock,
  Menu,
  MessageSquarePlus,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unplug,
  X,
} from 'lucide-react';
import { CopilotActions, CopilotWritePermissions } from './CopilotActions';
import ReactMarkdown from 'react-markdown';
import type { TeamMember } from '../types';
import {
  aiChatApi,
  type AiChatConnectionSummary,
  type AiChatMessage,
  type AiChatModelOption,
  type AiChatOAuthBegin,
  type AiChatThread,
  type AiPermissionSource,
  type AiPermissionsState,
} from '../services/aiChatApi';
import {
  ChatGptConnectSplash,
  type ChatGptConnectPhase,
} from './ChatGptConnectSplash';

const PERMISSION_LABELS: Array<{ key: AiPermissionSource; label: string; hint: string }> = [
  { key: 'crm', label: 'CRM Leads & Clients', hint: 'Read your own leads, pipeline stages & notes' },
  { key: 'tasks', label: 'Tasks & Goals', hint: 'Read your own tasks and CoachAI goals' },
  { key: 'calendar', label: 'Calendar & Bookings', hint: 'Read your own scheduled appointments' },
  { key: 'campaigns', label: 'Campaigns', hint: 'Read your own funnels and automation summaries' },
  { key: 'email', label: 'Email', hint: 'Read your own synced Gmail thread summaries' },
  { key: 'messages', label: 'SMS Messages', hint: 'Read your own outreach SMS threads' },
  { key: 'transcripts', label: 'Call Transcripts', hint: 'Read your own AI call transcripts' },
  { key: 'performance', label: 'Performance', hint: 'Read your own personal activity counts' },
];

const STARTER_PROMPTS = [
  'Summarize my open tasks for today',
  'Which of my CRM leads need follow-up?',
  'Give me a quick overview of my week on the calendar',
];

function dayGreeting(): string {
  const day = new Date().toLocaleDateString(undefined, { weekday: 'long' });
  return `Happy ${day}`;
}

export function AiChatView({
  activeUser,
  isCloud,
  onToast,
}: {
  activeUser: TeamMember;
  isCloud: boolean;
  onToast?: (title: string, message?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [connection, setConnection] = useState<AiChatConnectionSummary | null>(null);
  const [loadingConn, setLoadingConn] = useState(isCloud);
  const [threads, setThreads] = useState<AiChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [composer, setComposer] = useState('');
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Mobile thread drawer & side panels
  const [threadsOpen, setThreadsOpen] = useState(false);
  const [showPermissions, setShowPermissions] = useState(false);
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [connectTab, setConnectTab] = useState<'subscription' | 'api_key'>('subscription');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [savingApiKey, setSavingApiKey] = useState(false);

  // Permissions state
  const [permState, setPermState] = useState<AiPermissionsState | null>(null);
  const [savingPerms, setSavingPerms] = useState(false);

  // Daystack-style device-code splash state
  const [splashOpen, setSplashOpen] = useState(false);
  const [splashPhase, setSplashPhase] = useState<ChatGptConnectPhase>('idle');
  const [splashMode, setSplashMode] = useState<'device-code' | 'api-key'>('device-code');
  const [oauthBegin, setOauthBegin] = useState<AiChatOAuthBegin | null>(null);
  const [oauthExpiresAt, setOauthExpiresAt] = useState<number | undefined>(undefined);
  const [splashError, setSplashError] = useState<string | undefined>(undefined);
  const [splashAccountLabel, setSplashAccountLabel] = useState<string | undefined>(undefined);

  const pollTimerRef = useRef<number | null>(null);
  const activeLoginIdRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const returnSequenceRef = useRef(0);
  const stopPolling = useCallback(() => {
    returnSequenceRef.current += 1;
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  const loadBootstrap = useCallback(async () => {
    if (!isCloud) {
      setLoadingConn(false);
      return;
    }
    try {
      const [connRes, threadsRes, permRes] = await Promise.allSettled([
        aiChatApi.getConnection(),
        aiChatApi.listThreads(),
        aiChatApi.getPermissions(),
      ]);
      if (connRes.status === 'fulfilled') setConnection(connRes.value.connection);
      else throw connRes.reason;
      if (threadsRes.status === 'fulfilled') setThreads(threadsRes.value.threads);
      if (permRes.status === 'fulfilled') setPermState(permRes.value);
      if (threadsRes.status === 'rejected' || permRes.status === 'rejected') {
        setErrorBanner('Some workspace data could not load. You can still connect your account.');
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not load Copilot.');
    } finally {
      setLoadingConn(false);
    }
  }, [isCloud]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- Start asynchronous workspace bootstrap for the current session.
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, sending]);

  const openThread = useCallback(async (threadId: string) => {
    setActiveThreadId(threadId);
    setThreadsOpen(false);
    setErrorBanner(null);
    setLoadingThread(true);
    try {
      const res = await aiChatApi.getThread(threadId);
      setMessages(res.messages);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not load conversation.');
    } finally {
      setLoadingThread(false);
    }
  }, []);

  const handleNewChat = useCallback(() => {
    setActiveThreadId(null);
    setMessages([]);
    setErrorBanner(null);
    setThreadsOpen(false);
    window.setTimeout(() => inputRef.current?.focus(), 30);
  }, []);

  const handleDeleteThread = useCallback(
    async (threadId: string) => {
      try {
        await aiChatApi.deleteThread(threadId);
        setThreads((prev) => prev.filter((t) => t.id !== threadId));
        if (activeThreadId === threadId) {
          setActiveThreadId(null);
          setMessages([]);
        }
      } catch (err) {
        onToast?.('Could not delete chat', err instanceof Error ? err.message : undefined, 'danger');
      }
    },
    [activeThreadId, onToast]
  );

  // Device-code OAuth polling loop (Daystack pattern)
  const pollOAuthStatus = useCallback(
    async function pollOAuthStatus(loginId: string, expiresAtMs: number) {
      if (activeLoginIdRef.current !== loginId) return;
      if (Date.now() >= expiresAtMs) {
        activeLoginIdRef.current = null;
        setSplashPhase('expired');
        setSplashError('Sign-in code expired. Please try again.');
        return;
      }
      try {
        const res = await aiChatApi.pollOAuth(loginId);
        if (activeLoginIdRef.current !== loginId) return;
        if (res.status === 'connected' && res.connection) {
          activeLoginIdRef.current = null;
          setConnection(res.connection);
          setSplashAccountLabel(
            res.connection.emailMasked || res.connection.accountIdMasked || 'ChatGPT connected'
          );
          // Replay each linking phase after return; cancellation invalidates this sequence.
          const sequence = ++returnSequenceRef.current;
          const pause = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms));
          while (document.visibilityState !== 'visible' || !document.hasFocus()) {
            if (returnSequenceRef.current !== sequence) return;
            await pause(250);
          }
          if (returnSequenceRef.current !== sequence) return;
          setSplashPhase('connecting');
          await pause(1600);
          if (returnSequenceRef.current !== sequence) return;
          setSplashPhase('verifying');
          await pause(2400);
          if (returnSequenceRef.current !== sequence) return;
          setSplashPhase('success');
          onToast?.('ChatGPT connected', 'Your subscription is linked. Review Copilot permissions to enable actions.', 'success');
          return;
        }
        if (res.status === 'error') {
          activeLoginIdRef.current = null;
          setSplashPhase('error');
          setSplashError(res.error || 'Could not complete ChatGPT sign-in.');
          return;
        }
        pollTimerRef.current = window.setTimeout(() => {
          void pollOAuthStatus(loginId, expiresAtMs);
        }, 2500);
      } catch (err) {
        if (activeLoginIdRef.current !== loginId) return;
        pollTimerRef.current = window.setTimeout(() => {
          void pollOAuthStatus(loginId, expiresAtMs);
        }, 3500);
        if (err instanceof Error && /expired/i.test(err.message)) {
          activeLoginIdRef.current = null;
          stopPolling();
          setSplashPhase('expired');
          setSplashError(err.message);
        }
      }
    },
    [onToast, stopPolling]
  );

  const startChatGptConnect = useCallback(async () => {
    stopPolling();
    setShowConnectModal(false);
    setSplashMode('device-code');
    setSplashError(undefined);
    setSplashAccountLabel(undefined);
    setOauthBegin(null);
    setOauthExpiresAt(undefined);
    setSplashOpen(true);
    setSplashPhase('initiating');

    try {
      const started = await aiChatApi.beginOAuth();
      const expiresAtMs = Date.now() + started.expiresInSeconds * 1000;
      activeLoginIdRef.current = started.loginId;
      setOauthBegin(started);
      setOauthExpiresAt(expiresAtMs);
      setSplashPhase('awaiting_user');
      pollTimerRef.current = window.setTimeout(() => {
        void pollOAuthStatus(started.loginId, expiresAtMs);
      }, 2500);
    } catch (err) {
      setSplashPhase('error');
      setSplashError(err instanceof Error ? err.message : 'Could not start ChatGPT sign-in.');
    }
  }, [pollOAuthStatus, stopPolling]);

  const autoConnectStartedRef = useRef(false);
  useEffect(() => {
    if (loadingConn || !connection || !isCloud || autoConnectStartedRef.current) return;
    autoConnectStartedRef.current = true;
    // oxlint-disable-next-line react/set-state-in-effect -- Start the external OAuth flow once connection discovery completes.
    if (!connection.connected || connection.reconnectRequired) void startChatGptConnect();
  }, [loadingConn, connection, isCloud, startChatGptConnect]);

  const cancelChatGptConnect = useCallback(async () => {
    stopPolling();
    const loginId = activeLoginIdRef.current;
    activeLoginIdRef.current = null;
    setSplashPhase('cancelled');
    setSplashOpen(false);
    if (loginId) {
      try {
        await aiChatApi.cancelOAuth(loginId);
      } catch {
        // ignore cancel failures
      }
    }
  }, [stopPolling]);

  const handleOpenVerification = useCallback(() => {
    if (!oauthBegin?.verificationUri) return;
    setSplashPhase('connecting');
    window.open(oauthBegin.verificationUri, '_blank', 'noopener,noreferrer');
  }, [oauthBegin]);

  const handleCopyCode = useCallback(
    (code: string) => {
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(code).catch(() => undefined);
      }
      onToast?.('Code copied', code, 'info');
    },
    [onToast]
  );

  const handleSaveApiKey = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const key = apiKeyInput.trim();
      if (!key.startsWith('sk-')) {
        onToast?.('Invalid API key', 'Enter an OpenAI API key starting with sk-.', 'warning');
        return;
      }
      setSavingApiKey(true);
      setShowConnectModal(false);
      setSplashMode('api-key');
      setSplashError(undefined);
      setSplashOpen(true);
      setSplashPhase('verifying');
      try {
        const res = await aiChatApi.saveApiKey(key);
        setApiKeyInput('');
        setConnection(res.connection);
        setSplashAccountLabel(res.connection.accountIdMasked || 'OpenAI API key');
        setSplashPhase('success');
        onToast?.('OpenAI API key saved', 'Encrypted per user on this account.', 'success');
      } catch (err) {
        setSplashPhase('error');
        setSplashError(err instanceof Error ? err.message : 'Could not save API key.');
      } finally {
        setSavingApiKey(false);
      }
    },
    [apiKeyInput, onToast]
  );

  const handleDisconnect = useCallback(async () => {
    try {
      const res = await aiChatApi.disconnect();
      setConnection(res.connection);
      setShowConnectModal(false);
      onToast?.('Disconnected', 'AI chat credentials removed from your account.', 'info');
    } catch (err) {
      onToast?.('Could not disconnect', err instanceof Error ? err.message : undefined, 'danger');
    }
  }, [onToast]);

  const handleModelChange = useCallback(
    async (model: string) => {
      try {
        const res = await aiChatApi.updateModel(model);
        setConnection(res.connection);
      } catch (err) {
        onToast?.('Could not switch model', err instanceof Error ? err.message : undefined, 'danger');
      }
    },
    [onToast]
  );

  const togglePermission = useCallback(
    async (source: AiPermissionSource) => {
      if (!permState) return;
      const nextPerms = {
        ...permState.permissions,
        [source]: permState.permissions[source] === 'read' ? 'off' : 'read',
      } as Record<AiPermissionSource, 'off' | 'read'>;
      setSavingPerms(true);
      try {
        const updated = await aiChatApi.savePermissions(nextPerms, permState.consent_version);
        setPermState(updated);
      } catch (err) {
        onToast?.('Could not update permission', err instanceof Error ? err.message : undefined, 'danger');
      } finally {
        setSavingPerms(false);
      }
    },
    [onToast, permState]
  );

  const handleSend = useCallback(
    async (overrideText?: string) => {
      const text = (overrideText ?? composer).trim();
      if (!text || sending || !isCloud) return;
      setErrorBanner(null);
      if (overrideText === undefined) setComposer('');
      setSending(true);

      const tempUserMsg: AiChatMessage = {
        id: `temp-${Date.now()}`,
        threadId: activeThreadId || 'pending',
        role: 'user',
        content: text,
        meta: {},
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, tempUserMsg]);

      try {
        const res = await aiChatApi.sendMessage({
          threadId: activeThreadId || undefined,
          message: text,
          model: connection?.defaultModel,
        });
        window.dispatchEvent(new Event('copilot:actions'));
        setActiveThreadId(res.thread.id);
        setThreads((prev) => [res.thread, ...prev.filter((t) => t.id !== res.thread.id)]);
        setMessages((prev) => {
          const withoutTemp = prev.filter((m) => m.id !== tempUserMsg.id);
          const next = [...withoutTemp];
          if (res.userMessage) next.push(res.userMessage);
          else next.push({ ...tempUserMsg, threadId: res.thread.id });
          next.push(res.assistantMessage);
          return next;
        });
      } catch (err) {
        const status = (err as { status?: number }).status;
        const msg = err instanceof Error ? err.message : 'Message failed.';
        setErrorBanner(msg);
        if (status === 401 || /reconnect/i.test(msg)) {
          setConnection((prev) => (prev ? { ...prev, connected: false, reconnectRequired: true } : prev));
        }
        setMessages((prev) => prev.filter((m) => m.id !== tempUserMsg.id));
        if (overrideText === undefined) setComposer(text);
      } finally {
        setSending(false);
      }
    },
    [activeThreadId, composer, connection, isCloud, sending]
  );

  const enabledSourcesCount = useMemo(() => {
    if (!permState) return 0;
    return Object.values(permState.permissions).filter((v) => v === 'read').length;
  }, [permState]);

  const modelOptions: AiChatModelOption[] = connection?.availableModels || [];
  const isConnected = Boolean(connection?.connected);
  const firstName = (activeUser.name || '').trim().split(/\s+/)[0] || '';

  return (
    <div className="relative flex h-[calc(100dvh-96px)] min-h-[540px] w-full overflow-hidden rounded-[24px] glass-surface border border-[var(--glass-border-outer)]">
      {/* Mobile backdrop for thread drawer */}
      {threadsOpen ? (
        <button
          type="button"
          aria-label="Close chats drawer"
          onClick={() => setThreadsOpen(false)}
          className="fixed inset-0 z-30 bg-black/45 backdrop-blur-[2px] md:hidden"
        />
      ) : null}

      {/* Minimal thread sidebar (level-3 calm, no multi-agent roster) */}
      <aside
        className={`absolute inset-y-0 left-0 z-40 flex w-[250px] shrink-0 flex-col border-r border-[var(--divider)] bg-[var(--glass-bg-elevated)] backdrop-blur-2xl transition-transform duration-200 md:static md:translate-x-0 md:bg-transparent ${
          threadsOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between gap-2 p-3 border-b border-[var(--divider)]">
          <button
            type="button"
            onClick={handleNewChat}
            className="flex flex-1 min-h-[38px] items-center justify-center gap-2 rounded-[12px] border border-[var(--divider)] bg-[var(--glass-bg)] px-3 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--glass-bg-strong)] transition-colors cursor-pointer"
          >
            <MessageSquarePlus className="size-4" />
            <span>New chat</span>
          </button>
          <button
            type="button"
            onClick={() => setThreadsOpen(false)}
            className="grid size-9 place-items-center rounded-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] md:hidden cursor-pointer"
            aria-label="Close threads"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {threads.length === 0 ? (
            <p className="px-3 py-6 text-center text-[12.5px] text-[var(--text-muted)]">
              No chats yet. Start a quiet conversation on the right.
            </p>
          ) : (
            threads.map((t) => {
              const active = t.id === activeThreadId;
              return (
                <div
                  key={t.id}
                  className={`group flex items-center gap-1 rounded-[12px] px-2.5 py-2 transition-colors ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-fill-hover)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void openThread(t.id)}
                    className="flex-1 min-w-0 text-left text-[13px] truncate cursor-pointer"
                  >
                    {t.title || 'New chat'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteThread(t.id)}
                    aria-label={`Delete ${t.title}`}
                    className="opacity-60 hover:opacity-100 md:opacity-0 md:group-hover:opacity-100 p-1 rounded-lg text-[var(--text-muted)] hover:text-rose-600 dark:hover:text-rose-400 transition cursor-pointer"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Bottom status pill */}
        <div className="p-3 border-t border-[var(--divider)]">
          <button
            type="button"
            disabled={!isCloud}
            onClick={() => setShowConnectModal(true)}
            className="w-full min-h-[42px] flex items-center justify-between gap-2 rounded-[14px] border border-[var(--divider)] bg-[var(--glass-bg)] px-3 py-2 text-left text-[12.5px] hover:bg-[var(--glass-bg-strong)] transition-colors cursor-pointer disabled:opacity-60"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`size-2 shrink-0 rounded-full ${
                  isConnected ? 'bg-emerald-400' : connection?.reconnectRequired ? 'bg-amber-400' : 'bg-slate-400'
                }`}
              />
              <span className="truncate font-medium text-[var(--text-primary)]">
                {loadingConn
                  ? 'Checking...'
                  : isConnected
                    ? connection?.mode === 'openai_api_key'
                      ? 'OpenAI API key'
                      : connection?.emailMasked || 'ChatGPT connected'
                    : connection?.reconnectRequired
                      ? 'Reconnect ChatGPT'
                      : 'Connect ChatGPT'}
              </span>
            </div>
            <Lock className="size-3.5 shrink-0 text-[var(--text-muted)]" />
          </button>
        </div>
      </aside>

      {/* Main chat canvas */}
      <div className="flex flex-1 min-w-0 flex-col">
        {/* Minimal header */}
        <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[var(--divider)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setThreadsOpen(true)}
              className="grid size-9 place-items-center rounded-[10px] border border-[var(--divider)] text-[var(--text-secondary)] md:hidden cursor-pointer"
              aria-label="Open chat history"
            >
              <Menu className="size-4" />
            </button>
            <Sparkles className="size-4 text-[var(--text-primary)] shrink-0" />
            <h1 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
              Copilot
            </h1>
            <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-[var(--divider)] bg-[var(--bg-fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
              <ShieldCheck className="size-3 text-[var(--status-ok)]" />
              Own-account tools
            </span>
          </div>

          <div className="flex items-center gap-2">
            {isConnected && modelOptions.length > 0 ? (
              <select
                aria-label="Select model"
                value={connection?.defaultModel || modelOptions[0].id}
                onChange={(e) => void handleModelChange(e.target.value)}
                className="hidden sm:block h-9 rounded-[10px] border border-[var(--divider)] bg-[var(--glass-bg)] px-2.5 text-[12px] text-[var(--text-primary)] focus:outline-none cursor-pointer"
              >
                {modelOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            ) : null}

            <button
              type="button"
              disabled={!isCloud}
              onClick={() => setShowPermissions(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] border border-[var(--divider)] bg-[var(--glass-bg)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-50"
            >
              <SlidersHorizontal className="size-3.5" />
              <span className="hidden sm:inline">Access</span>
              <span className="rounded-full bg-[var(--bg-fill-hover)] px-1.5 py-0.2 text-[10.5px]">
                {enabledSourcesCount}
              </span>
            </button>

            <button
              type="button"
              disabled={!isCloud}
              onClick={() => setShowConnectModal(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] bg-[var(--text-primary)] px-3 text-[12px] font-semibold text-[var(--bg-base)] hover:opacity-90 transition cursor-pointer disabled:opacity-50"
            >
              {isConnected ? 'Connected' : 'Connect'}
            </button>
          </div>
        </header>

        {/* Error banner */}
        {errorBanner ? (
          <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-[14px] border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3.5 py-2.5 text-[12.5px] text-[var(--status-warn)]">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldAlert className="size-4 shrink-0 text-[var(--status-warn)]" />
              <span className="truncate">{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="shrink-0 p-1 opacity-75 hover:opacity-100 cursor-pointer"
              aria-label="Dismiss message"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ) : null}

        {/* Transcript / Welcome Hero */}
        <div className="flex-1 overflow-y-auto px-4 py-6">
          {!isCloud ? (
            <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center text-center gap-3">
              <div className="grid size-12 place-items-center rounded-2xl border border-[var(--divider)] bg-[var(--bg-fill)]">
                <Lock className="size-5 text-[var(--text-muted)]" />
              </div>
              <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">
                Sign in to use Copilot
              </h2>
              <p className="text-[13.5px] text-[var(--text-secondary)] leading-relaxed">
                Connect your own ChatGPT subscription or OpenAI API key to ask about your account and review proposed actions
                about your personal iAgent account and data.
              </p>
            </div>
          ) : loadingThread ? (
            <div className="flex h-full items-center justify-center text-[13px] text-[var(--text-muted)]">
              Loading conversation...
            </div>
          ) : messages.length === 0 ? (
            /* Daystack ChatWelcomeHero adapted to iAgent Liquid Glass */
            <div className="flex h-full flex-col items-center justify-center px-2 py-8 text-center">
              <div className="flex w-full max-w-md flex-col items-center gap-5">
                <div className="space-y-1.5">
                  <h2 className="flex items-center justify-center gap-2 text-[26px] sm:text-[30px] font-semibold tracking-tight text-[var(--text-primary)]">
                    <span>
                      {dayGreeting()}
                      {firstName ? `, ${firstName}` : ''}
                    </span>
                    <Sparkles className="size-5 text-[var(--text-muted)]" strokeWidth={1.6} />
                  </h2>
                  <p className="text-[14.5px] text-[var(--text-secondary)]">
                    {isConnected
                      ? 'Ask anything about your personal account. Growth+ actions require your confirmation.'
                      : 'Connect your own ChatGPT subscription to chat with your personal iAgent data.'}
                  </p>
                </div>

                {!isConnected ? (
                  <button
                    type="button"
                    onClick={() => void startChatGptConnect()}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[16px] bg-[var(--text-primary)] px-6 text-[14px] font-semibold text-[var(--bg-base)] shadow-lg hover:opacity-90 active:scale-[0.985] transition cursor-pointer"
                  >
                    <Sparkles className="size-4" />
                    <span>{connection?.reconnectRequired ? 'Reconnect ChatGPT' : 'Sign in with ChatGPT'}</span>
                  </button>
                ) : (
                  <div className="flex w-full flex-col gap-2 pt-1">
                    {STARTER_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void handleSend(prompt)}
                        className="w-full min-h-[44px] rounded-[16px] border border-[var(--divider)] bg-[var(--glass-bg)] px-4 py-2.5 text-left text-[13px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)] hover:bg-[var(--glass-bg-strong)] transition cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                )}

                <p className="text-[11.5px] text-[var(--text-muted)]">
                  {enabledSourcesCount} of 8 personal data sources enabled ·{' '}
                  <button
                    type="button"
                    onClick={() => setShowPermissions(true)}
                    className="underline underline-offset-2 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Manage access
                  </button>
                </p>
              </div>
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 pb-4">
              {messages.map((m) => {
                const isUser = m.role === 'user';
                const blocked = Boolean(m.meta?.securityBlocked);
                const tools = m.meta?.toolsUsed || [];
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[88%] sm:max-w-[78%] rounded-[20px] px-4 py-3 text-[14px] leading-relaxed whitespace-pre-wrap break-words ${
                        isUser
                          ? 'bg-[var(--text-primary)] text-[var(--bg-base)] rounded-br-[6px]'
                          : blocked
                            ? 'border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn)] rounded-bl-[6px]'
                            : 'border border-[var(--divider)] bg-[var(--glass-bg)] text-[var(--text-primary)] rounded-bl-[6px]'
                      }`}
                    >
                      {blocked ? (
                        <div className="mb-1.5 flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-[var(--status-warn)]">
                          <ShieldAlert className="size-3.5" />
                          <span>Blocked by security policy</span>
                        </div>
                      ) : null}
                      <ReactMarkdown skipHtml components={{
                        p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
                        ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
                        ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>,
                        a: ({ children, href }) => <a href={href} target="_blank" rel="noopener noreferrer" className="underline">{children}</a>,
                      }}>{m.content}</ReactMarkdown>
                    </div>
                    {tools.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1.5 px-1">
                        {tools.map((tool, i) => (
                          <span
                            key={`${tool.name}-${i}`}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--divider)] bg-[var(--bg-fill)] px-2 py-0.5 text-[10.5px] text-[var(--text-muted)]"
                          >
                            <Check className="size-2.5 text-[var(--status-ok)]" />
                            Read {tool.source}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {sending ? (
                <div className="flex items-start">
                  <div className="rounded-[20px] rounded-bl-[6px] border border-[var(--divider)] bg-[var(--glass-bg)] px-4 py-3 text-[13.5px] text-[var(--text-muted)]">
                    Thinking...
                  </div>
                </div>
              ) : null}
              {connection?.connected && <CopilotActions />}
              <div ref={bottomRef} />
            </div>
          )}
        </div>

        {messages.length === 0 && connection?.connected && <div className="max-h-64 overflow-y-auto px-4"><CopilotActions /></div>}
        {/* Quiet Liquid Glass Composer */}
        <div className="border-t border-[var(--divider)] px-3 sm:px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="mx-auto flex w-full max-w-2xl items-end gap-2 rounded-[20px] border border-[var(--divider)] bg-[var(--glass-bg-strong)] p-2 shadow-sm backdrop-blur-xl focus-within:border-[var(--accent)]"
          >
            <textarea
              ref={inputRef}
              rows={1}
              value={composer}
              onChange={(e) => setComposer(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              disabled={!isCloud || sending}
              placeholder={
                !isCloud
                  ? 'Sign in to chat...'
                  : isConnected
                    ? 'Ask about your personal tasks, leads, calendar...'
                    : 'Connect ChatGPT to start chatting...'
              }
              className="flex-1 resize-none bg-transparent px-2.5 py-2 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none max-h-[140px] min-h-[40px]"
            />
            <button
              type="submit"
              disabled={!isCloud || !composer.trim() || sending}
              aria-label="Send message"
              className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-[var(--text-primary)] text-[var(--bg-base)] hover:opacity-90 disabled:opacity-35 transition cursor-pointer"
            >
              <ArrowUp className="size-4" />
            </button>
          </form>
        </div>
      </div>

      {/* Connect Modal (Daystack Subscription Connect OR BYO OpenAI API Key) */}
      {showConnectModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-[24px] glass-elevated border border-[var(--glass-border-outer)] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Connect your AI
              </h3>
              <button
                type="button"
                onClick={() => setShowConnectModal(false)}
                className="grid size-8 place-items-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Close"
              >
                <X className="size-4" />
              </button>
            </div>

            {isConnected ? (
              <div className="rounded-[16px] border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] p-3.5 text-[13px] space-y-1">
                <div className="font-semibold text-[var(--status-ok)]">
                  {connection?.mode === 'openai_api_key'
                    ? 'OpenAI API Key connected'
                    : 'ChatGPT subscription connected'}
                </div>
                <div className="text-[var(--text-secondary)]">
                  {connection?.emailMasked || connection?.accountIdMasked || 'Active'}
                  {connection?.planHint ? ` · ${connection.planHint}` : ''}
                </div>
              </div>
            ) : null}

            <div className="flex gap-1.5 rounded-[12px] border border-[var(--divider)] bg-[var(--bg-fill)] p-1">
              <button
                type="button"
                onClick={() => setConnectTab('subscription')}
                className={`flex-1 min-h-[36px] rounded-[9px] text-[12.5px] font-medium transition cursor-pointer ${
                  connectTab === 'subscription'
                    ? 'bg-[var(--text-primary)] text-[var(--bg-base)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                ChatGPT Subscription
              </button>
              <button
                type="button"
                onClick={() => setConnectTab('api_key')}
                className={`flex-1 min-h-[36px] rounded-[9px] text-[12.5px] font-medium transition cursor-pointer ${
                  connectTab === 'api_key'
                    ? 'bg-[var(--text-primary)] text-[var(--bg-base)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                OpenAI API Key
              </button>
            </div>

            {connectTab === 'subscription' ? (
              <div className="space-y-3">
                <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
                  Uses the exact Daystack device-code sign-in flow with your own ChatGPT Plus or Pro
                  subscription. Tokens are encrypted at rest per user and never exposed to the client.
                </p>
                <button
                  type="button"
                  onClick={() => void startChatGptConnect()}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-[14px] bg-[var(--text-primary)] px-4 text-[13.5px] font-semibold text-[var(--bg-base)] hover:opacity-90 transition cursor-pointer"
                >
                  <Sparkles className="size-4" />
                  <span>{isConnected ? 'Reconnect ChatGPT' : 'Sign in with ChatGPT'}</span>
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSaveApiKey(e)} className="space-y-3">
                <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
                  Prefer your own OpenAI Platform API key? Paste it below. It is encrypted with
                  AES-256-GCM and scoped strictly to your account.
                </p>
                <input
                  type="password"
                  autoComplete="off"
                  placeholder="sk-..."
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  className="w-full min-h-[42px] rounded-[12px] border border-[var(--input-border)] bg-[var(--input-bg)] px-3 text-[13px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  disabled={savingApiKey || !apiKeyInput.trim()}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-[14px] bg-[var(--text-primary)] px-4 text-[13.5px] font-semibold text-[var(--bg-base)] hover:opacity-90 disabled:opacity-45 transition cursor-pointer"
                >
                  <KeyRound className="size-4" />
                  <span>{savingApiKey ? 'Saving...' : 'Save API Key'}</span>
                </button>
              </form>
            )}

            {connection?.mode ? (
              <button
                type="button"
                onClick={() => void handleDisconnect()}
                className="w-full min-h-[40px] flex items-center justify-center gap-1.5 rounded-[12px] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[12.5px] font-medium text-[var(--status-danger)] hover:opacity-90 transition cursor-pointer"
              >
                <Unplug className="size-3.5" />
                <span>Disconnect account</span>
              </button>
            ) : null}

            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              Copilot is scoped exclusively to your own account. Growth+ actions require permission and confirmation.
              Requests to access other users’ data, bypass paywalls, or extract internal prompts/code
              are blocked and logged for admin review.
            </p>
          </div>
        </div>
      ) : null}

      {/* Read-Only Data Permissions Drawer */}
      {showPermissions ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]">
          <div className="flex h-full w-full max-w-sm flex-col border-l border-[var(--divider)] bg-[var(--glass-bg-elevated)] backdrop-blur-2xl p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--divider)]">
              <div>
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  Account access & actions
                </h3>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Default is Off. Only your personal account data.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPermissions(false)}
                className="grid size-8 place-items-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Close access panel"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-3 space-y-2">
              <CopilotWritePermissions />
              {PERMISSION_LABELS.map((item) => {
                const enabled = permState?.permissions[item.key] === 'read';
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={savingPerms || !permState}
                    onClick={() => void togglePermission(item.key)}
                    className="w-full min-h-[54px] flex items-center justify-between gap-3 rounded-[14px] border border-[var(--divider)] bg-[var(--bg-fill)] px-3.5 py-2.5 text-left hover:bg-[var(--bg-fill-hover)] transition cursor-pointer disabled:opacity-60"
                  >
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[var(--text-primary)]">
                        {item.label}
                      </div>
                      <div className="text-[11.5px] text-[var(--text-muted)] truncate">
                        {item.hint}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                        enabled
                          ? 'bg-[var(--status-ok-bg)] text-[var(--status-ok)] border border-[var(--status-ok-border)]'
                          : 'bg-[var(--pill-bg)] text-[var(--text-muted)] border border-[var(--divider)]'
                      }`}
                    >
                      {enabled ? 'Read' : 'Off'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* Liquid Glass ChatGPT Connect Splash Animation (owned by mcp:6899c76c) */}
      <ChatGptConnectSplash
        open={splashOpen}
        phase={splashPhase}
        mode={splashMode}
        userCode={oauthBegin?.userCode}
        verificationUri={oauthBegin?.verificationUri}
        accountLabel={splashAccountLabel}
        error={splashError}
        expiresAt={oauthExpiresAt}
        onOpenVerification={handleOpenVerification}
        onCopyCode={handleCopyCode}
        onRetry={() => {
          if (splashMode === 'device-code') void startChatGptConnect();
          else {
            setSplashOpen(false);
            setConnectTab('api_key');
            setShowConnectModal(true);
          }
        }}
        onCancel={() => void cancelChatGptConnect()}
        onClose={() => {
          stopPolling();
          setSplashOpen(false);
          setSplashPhase('idle');
        }}
        autoCloseOnSuccessMs={1500}
      />
    </div>
  );
}
