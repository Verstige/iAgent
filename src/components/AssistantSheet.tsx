import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  ClipboardCopy,
  Lock,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { ASSISTANT_QUICK_PROMPTS } from '../data/insuranceKnowledge';
import { BACK_GESTURE_EVENT } from '../utils/appNavigation';
import type { AppTab, CrmClient, PipelineColumn } from '../types';
import {
  CoachContactCard,
  type CoachContactCardData,
  type CoachContactDraft,
  type CoachContactFlowData,
  type CoachContactFlowOption,
} from './CoachContactCard';
import {
  answerAssistantQuestion,
  type AssistantAction,
  type AssistantContext,
  type AssistantReply,
} from '../utils/assistantEngine';

type SheetAction =
  | AssistantAction
  | {
      label: string;
      type: 'open_permissions' | 'start_focus' | 'create_task' | 'schedule_call' | 'create_goal';
      payload?: Record<string, unknown>;
    };

type SheetAssistantMessage = Omit<AssistantReply, 'actions'> & {
  actions?: SheetAction[];
  /** When true, body text is streaming in with a human-paced reveal */
  streaming?: boolean;
  contactFlow?: CoachContactFlowData | null;
  contactCard?: CoachContactCardData | null;
};

type ChatItem =
  | { id: string; role: 'user'; text: string; timestamp: string }
  | SheetAssistantMessage;

type CoachSnapshotMeta = {
  momentumScore?: number;
  headline?: string;
  enabledCount?: number;
  totalSources?: number;
};

const COACH_QUICK_PROMPTS = [
  {
    group: 'Coaching & Account',
    prompts: [
      'Add a new CRM contact',
      'Give me a daily briefing',
      'Summarize my business & AP',
      'Who is pending underwriting?',
      'What are my overdue tasks?',
    ],
  },
  {
    group: 'Underwriting & Scripts',
    prompts: [
      'What if a client takes Eliquis?',
      'Client says I need to think about it',
      'Explain the Pivot Ladder',
      'Explain chargebacks',
    ],
  },
];

const TYPING_STATUSES = [
  'Thinking…',
  'Reviewing context…',
  'Drafting response…',
];

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function RichText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={i} className="font-semibold text-[var(--text-primary)]">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('*') && part.endsWith('*')) {
          return (
            <em key={i} className="italic opacity-90">
              {part.slice(1, -1)}
            </em>
          );
        }
        return <React.Fragment key={i}>{part}</React.Fragment>;
      })}
    </>
  );
}

function normalizeServerAction(raw: unknown): SheetAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as { type?: string; label?: string; payload?: Record<string, unknown>; clientId?: string; tab?: AppTab; text?: string };
  const label = String(a.label || 'Open').trim();
  const payload = a.payload && typeof a.payload === 'object' ? a.payload : {};
  if (a.type === 'navigate' && (payload.tab || a.tab)) {
    return { label, type: 'navigate', tab: (payload.tab || a.tab) as AppTab };
  }
  if (a.type === 'open_client' && (payload.clientId || a.clientId)) {
    return { label, type: 'open_client', clientId: String(payload.clientId || a.clientId) };
  }
  if (a.type === 'copy_text' && (payload.text || a.text)) {
    return { label, type: 'copy_text', text: String(payload.text || a.text) };
  }
  if (a.type === 'open_permissions') {
    return { label, type: 'open_permissions', payload };
  }
  if (a.type === 'start_focus') {
    return { label, type: 'start_focus', payload };
  }
  if (a.type === 'create_task' || a.type === 'schedule_call' || a.type === 'create_goal') {
    return { label, type: a.type, payload };
  }
  return null;
}

/**
 * Checks ONLY static insurance reference material (meds, conditions, carriers, scripts,
 * objections, Pivot Ladder, chargebacks). Never reads client, task, or team records.
 */
function matchStaticInsuranceReference(question: string, ctx: AssistantContext): AssistantReply | null {
  const ql = question.toLowerCase();
  if (/\b(my business|my ap|total ap|pipeline|commission|override|earnings|sales|stats|analytics|book of business|top producer|leaderboard|downline|team|pending|underwriting|submitted|task|tasks|overdue|reminder|schedule|due today|permission|access|briefing|daily|goal|focus|motivat|slump|burnout)\b/.test(ql)) {
    return null;
  }
  const emptyCtx: AssistantContext = {
    settings: ctx.settings,
    clients: [],
    tasks: [],
    team: [],
    activeUser: ctx.activeUser,
    downlineIds: new Set(),
  };
  const reply = answerAssistantQuestion(question, emptyCtx);
  // Generic fallback title means no static reference match
  if (reply.title === 'I can help with your entire book & insurance questions') {
    return null;
  }
  return reply;
}

function buildWelcomeMessage(firstName: string, isCoach: boolean, snap: CoachSnapshotMeta | null): SheetAssistantMessage {
  if (isCoach) {
    const permLine =
      snap && typeof snap.enabledCount === 'number'
        ? snap.enabledCount === 0
          ? 'All account sources are currently **off** for privacy — enable any you want in **AI Permissions**.'
          : `Connected to **${snap.enabledCount}/${snap.totalSources ?? 8}** permission-scoped sources${typeof snap.momentumScore === 'number' ? ` · Momentum **${snap.momentumScore}/100**` : ''}.`
        : 'I read only the account data you allow in **AI Permissions**.';
    return {
      id: `welcome-${Date.now()}`,
      role: 'assistant',
      title: `Hey ${firstName} — I’m Copilot`,
      badge: 'Growth Coach',
      body: `${permLine} Ask me for daily briefings, pipeline coaching, follow-up drafts, objections, medications, carriers, or focus sprints.`,
      actions:
        snap?.enabledCount === 0
          ? [{ label: 'Manage AI Permissions', type: 'open_permissions' }]
          : undefined,
      followUps: [
        'Add a new CRM contact',
        'Give me a daily briefing',
        'Summarize my business & AP',
        'What if a client takes Eliquis?',
      ],
      timestamp: new Date().toISOString(),
    };
  }
  return {
    id: `welcome-${Date.now()}`,
    role: 'assistant',
    title: `Hey ${firstName} — I’m iAgent Assistant`,
    badge: 'iAgent AI',
    body: 'Ask me **anything** about insurance, objections, scripts, medications, carriers—or check your **clients, overdue tasks, AP, commissions, and team sales**.',
    followUps: [
      'Summarize my business & AP',
      'Who is pending underwriting?',
      'What if a client takes Eliquis?',
      'Client says I need to think about it',
    ],
    timestamp: new Date().toISOString(),
  };
}

export function AssistantSheet({
  context,
  hasCoachAccess = false,
  isCloud = false,
  hideLauncher = false,
  pipelineColumns = [],
  onClientUpsert,
  onClientRemove,
  onNavigate,
  onOpenClient,
  onOpenSettings,
  onToast,
}: {
  context: AssistantContext;
  hasCoachAccess?: boolean;
  isCloud?: boolean;
  hideLauncher?: boolean;
  pipelineColumns?: PipelineColumn[];
  onClientUpsert?: (client: CrmClient) => void;
  onClientRemove?: (clientId: string) => void;
  onNavigate: (tab: AppTab) => void;
  onOpenClient: (clientId: string) => void;
  onOpenSettings?: () => void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const firstName = context.activeUser.name.split(' ')[0] || 'Agent';
  const isCoach = Boolean(hasCoachAccess);
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [cardBusyId, setCardBusyId] = useState<string | null>(null);
  const [coachSnap, setCoachSnap] = useState<CoachSnapshotMeta | null>(null);
  const [messages, setMessages] = useState<ChatItem[]>(() => [
    buildWelcomeMessage(firstName, isCoach, null),
  ]);
  const [isTyping, setIsTyping] = useState(false);
  const [typingStatusIdx, setTypingStatusIdx] = useState(0);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [streamedText, setStreamedText] = useState('');

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const timersRef = useRef<number[]>([]);
  const reqIdRef = useRef(0);
  const autoFollowRef = useRef(true);
  const historyLoadedRef = useRef(false);

  // The back gesture closes the sheet instead of leaving the page behind it.
  useEffect(() => {
    const onBack = () => setOpen(false);
    window.addEventListener(BACK_GESTURE_EVENT, onBack);
    return () => window.removeEventListener(BACK_GESTURE_EVENT, onBack);
  }, []);

  const clearTimers = useCallback(() => {
    for (const t of timersRef.current) {
      window.clearTimeout(t);
    }
    timersRef.current = [];
  }, []);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((x) => x !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  // Allow other screens (like LiveCoach or Home) to open the unified sheet
  useEffect(() => {
    const onOpen = (event: Event) => {
      if ((event as CustomEvent).detail?.full) { onNavigate('ai_chat'); return; }
      setOpen(true);
    };
    window.addEventListener('open-assistant', onOpen);
    return () => window.removeEventListener('open-assistant', onOpen);
  }, [onNavigate]);

  // Re-initialize welcome card if plan tier switches (e.g., billing loaded)
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- Refresh the initial welcome card when the externally loaded plan changes.
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].id.startsWith('welcome')) {
        return [buildWelcomeMessage(firstName, isCoach, coachSnap)];
      }
      return prev;
    });
  }, [isCoach, firstName, coachSnap]);

  // Load Copilot snapshot & chat history for Growth+ users in cloud mode
  useEffect(() => {
    if (!open || !isCoach || !isCloud) return;
    let active = true;

    fetch('/api/coach/snapshot', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d) return;
        const enabled = Array.isArray(d.context?.permissions?.enabledSources)
          ? d.context.permissions.enabledSources.length
          : undefined;
        const disabled = Array.isArray(d.context?.permissions?.disabledSources)
          ? d.context.permissions.disabledSources.length
          : undefined;
        setCoachSnap({
          momentumScore: typeof d.snapshot?.momentumScore === 'number' ? d.snapshot.momentumScore : undefined,
          headline: typeof d.snapshot?.headline === 'string' ? d.snapshot.headline : undefined,
          enabledCount: enabled,
          totalSources: enabled !== undefined && disabled !== undefined ? enabled + disabled : 8,
        });
      })
      .catch(() => {});

    if (!historyLoadedRef.current) {
      historyLoadedRef.current = true;
      fetch('/api/coach/messages?sessionId=coach_sheet', { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!active || !Array.isArray(d?.messages) || d.messages.length === 0) return;
          const hydrated: ChatItem[] = d.messages.slice(-20).map((m: {
            id: string;
            role: string;
            content: string;
            meta?: {
              title?: string;
              badge?: string;
              bullets?: string[];
              script?: string | null;
              actions?: unknown[];
              followUps?: string[];
              contactFlow?: CoachContactFlowData | null;
              contactCard?: CoachContactCardData | null;
            };
            createdAt?: string;
          }) => {
            if (m.role === 'user') {
              return {
                id: m.id,
                role: 'user' as const,
                text: m.content,
                timestamp: m.createdAt || new Date().toISOString(),
              };
            }
            const parsedActions = Array.isArray(m.meta?.actions)
              ? m.meta!.actions.map(normalizeServerAction).filter((x): x is SheetAction => Boolean(x))
              : undefined;
            return {
              id: m.id,
              role: 'assistant' as const,
              title: m.meta?.title || 'Copilot',
              badge: m.meta?.badge || 'Copilot',
              body: m.content,
              bullets: Array.isArray(m.meta?.bullets) && m.meta!.bullets.length > 0 ? m.meta!.bullets : undefined,
              script: m.meta?.script || undefined,
              actions: parsedActions && parsedActions.length > 0 ? parsedActions : undefined,
              followUps: Array.isArray(m.meta?.followUps) && m.meta!.followUps.length > 0 ? m.meta!.followUps : undefined,
              contactFlow: m.meta?.contactFlow || null,
              contactCard: m.meta?.contactCard || null,
              timestamp: m.createdAt || new Date().toISOString(),
            };
          });
          setMessages((prev) => {
            // Only replace welcome message if user hasn't started chatting yet
            if (prev.length === 1 && prev[0].id.startsWith('welcome')) {
              return [prev[0], ...hydrated];
            }
            return prev;
          });
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [open, isCoach, isCloud]);

  // Smart scroll following
  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    autoFollowRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
  };

  useEffect(() => {
    if (open && autoFollowRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open, isTyping, streamedText]);

  // Cycle gentle status text while typing bubble stays visible
  useEffect(() => {
    if (!isTyping) {
      // oxlint-disable-next-line react/set-state-in-effect -- Reset the timer-driven status cycle when streaming ends.
      setTypingStatusIdx(0);
      return;
    }
    const id = window.setInterval(() => {
      setTypingStatusIdx((i) => (i + 1) % TYPING_STATUSES.length);
    }, 1500);
    return () => window.clearInterval(id);
  }, [isTyping]);

  // Focus input on open
  useEffect(() => {
    if (open && window.innerWidth >= 768) {
      const t = window.setTimeout(() => inputRef.current?.focus(), 180);
      return () => window.clearTimeout(t);
    }
  }, [open]);

  const finishStreamingImmediately = useCallback((msgId: string) => {
    clearTimers();
    setStreamingMsgId(null);
    setStreamedText('');
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId && m.role === 'assistant' ? { ...m, streaming: false } : m))
    );
  }, [clearTimers]);

  const streamAssistantReply = useCallback(
    (reply: SheetAssistantMessage, myReqId: number) => {
      if (myReqId !== reqIdRef.current) return;
      setIsTyping(false);

      if (prefersReducedMotion() || !reply.body) {
        setMessages((prev) => [...prev, { ...reply, streaming: false }]);
        return;
      }

      const fullText = reply.body;
      const tokens = fullText.match(/\S+\s*|\n+/g) || [fullText];
      setMessages((prev) => [...prev, { ...reply, streaming: true }]);
      setStreamingMsgId(reply.id);
      setStreamedText('');

      let idx = 0;
      const step = () => {
        if (myReqId !== reqIdRef.current) return;
        // Larger responses stream slightly faster so pacing stays comfortable
        const chunkSize = tokens.length > 60 ? 2 : 1;
        const nextIdx = Math.min(tokens.length, idx + chunkSize);
        const chunk = tokens.slice(idx, nextIdx).join('');
        idx = nextIdx;
        setStreamedText(tokens.slice(0, idx).join(''));

        if (idx >= tokens.length) {
          schedule(() => {
            if (myReqId !== reqIdRef.current) return;
            setStreamingMsgId(null);
            setStreamedText('');
            setMessages((prev) =>
              prev.map((m) =>
                m.id === reply.id && m.role === 'assistant' ? { ...m, streaming: false } : m
              )
            );
          }, 120);
          return;
        }

        // Natural human pacing: pause briefly on sentence boundaries and line breaks
        let delay = 22 + Math.floor(Math.random() * 18);
        if (/\n/.test(chunk)) delay += 70;
        else if (/[.!?]\s*$/.test(chunk)) delay += 85;
        else if (/[,;:]\s*$/.test(chunk)) delay += 35;
        schedule(step, delay);
      };

      schedule(step, 55);
    },
    [schedule]
  );

  const ask = async (
    text: string,
    options?: { contactAction?: Record<string, unknown>; silentUserBubble?: boolean }
  ) => {
    const clean = text.trim();
    if (!clean && !options?.contactAction) return;

    // Cancel any in-progress reveal cleanly so messages stay ordered
    if (streamingMsgId) {
      finishStreamingImmediately(streamingMsgId);
    } else {
      clearTimers();
    }

    const myReqId = ++reqIdRef.current;
    autoFollowRef.current = true;
    if (clean && !options?.silentUserBubble) {
      const userMsg: ChatItem = {
        id: `usr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        role: 'user',
        text: clean,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMsg]);
    }
    setInput('');

    const reduced = prefersReducedMotion();
    const isInteractiveFlow = Boolean(options?.contactAction);
    const minPauseMs = reduced || isInteractiveFlow ? 0 : 680 + Math.floor(Math.random() * 340);
    const startTs = Date.now();

    // Natural beat before typing bubble appears
    if (reduced || isInteractiveFlow) {
      setIsTyping(true);
    } else {
      schedule(() => {
        if (myReqId === reqIdRef.current) setIsTyping(true);
      }, 160);
    }

    let finalReply: SheetAssistantMessage | null = null;

    if (isCoach && isCloud) {
      try {
        const res = await fetch('/api/coach/chat', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: clean,
            sessionId: 'coach_sheet',
            ...(options?.contactAction ? { contactAction: options.contactAction } : {}),
          }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.message) {
          const m = data.message;
          const serverActions = Array.isArray(m.meta?.actions)
            ? m.meta.actions.map(normalizeServerAction).filter((x: SheetAction | null): x is SheetAction => Boolean(x))
            : [];
          finalReply = {
            id: m.id || `coach-${Date.now().toString(36)}`,
            role: 'assistant',
            title: m.meta?.title || 'Copilot',
            badge: m.meta?.badge || 'Copilot',
            body: String(m.content || ''),
            bullets: Array.isArray(m.meta?.bullets) && m.meta.bullets.length > 0 ? m.meta.bullets : undefined,
            script: m.meta?.script || undefined,
            actions: serverActions.length > 0 ? serverActions : undefined,
            followUps: Array.isArray(m.meta?.followUps) && m.meta.followUps.length > 0 ? m.meta.followUps : undefined,
            contactFlow: m.meta?.contactFlow || null,
            contactCard: m.meta?.contactCard || null,
            timestamp: m.createdAt || new Date().toISOString(),
          };
          if (data.savedClient) {
            onClientUpsert?.(data.savedClient as CrmClient);
            const savedCard = m.meta?.contactCard as CoachContactCardData | undefined;
            onToast(
              `Contact saved: ${data.savedClient.name}`,
              savedCard?.stageMeta?.label
                ? `Column: ${savedCard.stageMeta.label}${savedCard.enrollment ? ` · Drip: ${savedCard.enrollment.campaignName}` : ''}`
                : 'Added to your CRM pipeline.',
              'success'
            );
          }
          // If server gave generic greeting & user asked a pure static insurance question (no account data!), enrich with static guide
          if (finalReply.title === 'Copilot is ready') {
            const ref = matchStaticInsuranceReference(clean, context);
            if (ref) {
              finalReply = {
                ...ref,
                id: finalReply.id,
                badge: ref.badge || 'Copilot Guide',
              };
            }
          }
        } else if (res.status === 403) {
          finalReply = {
            id: `upgrade-${Date.now().toString(36)}`,
            role: 'assistant',
            title: 'Upgrade to Copilot',
            badge: 'Growth · $99/mo',
            body: 'Full Copilot account & profile coaching is included with **Growth ($99/mo)** and above.',
            actions: [{ label: 'Compare Plans in Billing', type: 'navigate', tab: 'billing' }],
            timestamp: new Date().toISOString(),
          };
        }
      } catch {
        // Fallback below only uses static insurance reference (never bypasses account permissions!)
      }

      if (!finalReply) {
        const ref = matchStaticInsuranceReference(clean, context);
        finalReply = ref
          ? { ...ref, badge: ref.badge || 'Copilot Guide' }
          : {
              id: `fallback-${Date.now().toString(36)}`,
              role: 'assistant',
              title: 'Copilot couldn’t reach your account right now',
              badge: 'Connection',
              body: 'Check your connection and try again in a moment. You can still ask me about medications, conditions, carriers, scripts, or objections.',
              followUps: ['What if a client takes Eliquis?', 'Explain the Pivot Ladder', 'Client says I need to think about it'],
              timestamp: new Date().toISOString(),
            };
      }
    } else if (isCoach) {
      // Demo / non-cloud Growth preview: uses workspace data + coaching framing
      const basic = answerAssistantQuestion(clean, context);
      finalReply = {
        ...basic,
        badge: basic.badge === 'iAgent AI' ? 'Copilot' : basic.badge,
      };
    } else {
      // Below Growth: basic assistant
      finalReply = answerAssistantQuestion(clean, context);
    }

    if (myReqId !== reqIdRef.current) return;
    if (options?.contactAction) {
      setIsTyping(false);
      setMessages((prev) => [...prev, { ...finalReply!, streaming: false }]);
      return;
    }
    const elapsed = Date.now() - startTs;
    const remaining = Math.max(0, minPauseMs - elapsed);
    const replyToShow = finalReply;

    if (remaining === 0) {
      streamAssistantReply(replyToShow, myReqId);
    } else {
      schedule(() => streamAssistantReply(replyToShow, myReqId), remaining);
    }
  };

  const handleFlowOption = (opt: CoachContactFlowOption) => {
    if (opt.kind === 'stage' && opt.id) {
      void ask(opt.label, {
        contactAction: { type: 'select_stage', stage: opt.id, displayText: opt.label },
      });
    } else if (opt.kind === 'drip' && opt.id) {
      void ask(`Add to ${opt.label}`, {
        contactAction: { type: 'select_drip', dripCampaignId: opt.id, displayText: `Add to ${opt.label}` },
      });
    } else if (opt.kind === 'skip_drip') {
      void ask('No, skip drip campaign', {
        contactAction: { type: 'select_drip', dripCampaignId: null, displayText: 'No, skip drip campaign' },
      });
    } else if (opt.kind === 'skip_contact') {
      void ask('Skip contact info for now', {
        contactAction: { type: 'skip_contact_info', displayText: 'Skip contact info for now' },
      });
    }
  };

  const handleConfirmContact = async (msgId: string, draft: CoachContactDraft) => {
    setCardBusyId(msgId);
    try {
      const res = await fetch('/api/coach/contacts/confirm', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draft, sessionId: 'coach_sheet', messageId: msgId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.client) {
        onToast('Could not save contact', data.error || 'Please check the details and try again.', 'danger');
        return;
      }
      onClientUpsert?.(data.client as CrmClient);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.role === 'assistant'
            ? {
                ...m,
                title: `Saved: ${data.client.name}`,
                badge: 'Saved',
                body: `**${data.client.name}** is now in your CRM under **${data.contactCard?.stageMeta?.label || 'Pipeline'}**${data.enrollment ? ` — ${String(data.enrollmentNote || '').replace(/\.$/, '')}` : ' (no drip campaign)'}.`,
                followUps: ['Add a new CRM contact'],
                contactCard: data.contactCard,
              }
            : m
        )
      );
      onToast(
        `Contact saved: ${data.client.name}`,
        [
          data.contactCard?.stageMeta?.label ? `Column: ${data.contactCard.stageMeta.label}` : '',
          data.enrollment ? `Drip: ${data.enrollment.campaignName}` : 'No drip',
        ]
          .filter(Boolean)
          .join(' · '),
        'success'
      );
    } catch {
      onToast('Connection issue', 'Could not save contact right now.', 'danger');
    } finally {
      setCardBusyId(null);
    }
  };

  const handleEditContactCard = async (
    msgId: string,
    card: CoachContactCardData,
    patch: CoachContactDraft
  ) => {
    if (card.status === 'saved' && card.clientId) {
      setCardBusyId(msgId);
      try {
        const res = await fetch(`/api/coach/contacts/${encodeURIComponent(card.clientId)}`, {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ patch, messageId: msgId }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.client) {
          onToast('Could not update contact', data.error || 'Please try again.', 'danger');
          return;
        }
        onClientUpsert?.(data.client as CrmClient);
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== msgId || m.role !== 'assistant' || !m.contactCard) return m;
            const enrollment = data.enrollment !== undefined && 'dripCampaignId' in patch
              ? data.enrollment
              : m.contactCard.enrollment;
            return {
              ...m,
              title: `Saved: ${data.client.name}`,
              contactCard: {
                ...m.contactCard,
                draft: {
                  ...m.contactCard.draft,
                  ...patch,
                  name: data.client.name,
                  stage: data.client.stage,
                  stageLabel: data.stageMeta?.label || m.contactCard.draft.stageLabel,
                  dripCampaignId: enrollment?.campaignId || null,
                  dripCampaignName: enrollment?.campaignName || '',
                  dripDecision: enrollment ? 'enroll' : 'skip',
                },
                stageMeta: data.stageMeta || m.contactCard.stageMeta,
                enrollment,
                enrollmentNote: data.enrollmentNote ?? m.contactCard.enrollmentNote,
              },
            };
          })
        );
        onToast(`Updated: ${data.client.name}`, 'Changes synced to CRM.', 'success');
      } catch {
        onToast('Connection issue', 'Could not update contact right now.', 'danger');
      } finally {
        setCardBusyId(null);
      }
      return;
    }

    // Pre-save edit: update card immediately and sync draft to server
    setCardBusyId(msgId);
    try {
      const res = await fetch('/api/coach/chat', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: '',
          sessionId: 'coach_sheet',
          contactAction: { type: 'edit_draft', patch },
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.message?.meta?.contactCard) {
        const nextCard = data.message.meta.contactCard as CoachContactCardData;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId && m.role === 'assistant'
              ? { ...m, contactCard: nextCard }
              : m
          )
        );
        onToast('Card updated', 'Review and tap Confirm & Save when ready.', 'info');
      } else {
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== msgId || m.role !== 'assistant' || !m.contactCard) return m;
            const col = (m.contactCard.columns || pipelineColumns).find((c) => c.id === patch.stage);
            return {
              ...m,
              contactCard: {
                ...m.contactCard,
                draft: { ...m.contactCard.draft, ...patch },
                stageMeta: col
                  ? { id: col.id, label: col.label, color: col.color, bg: col.bg }
                  : m.contactCard.stageMeta,
              },
            };
          })
        );
      }
    } catch {
      onToast('Could not sync draft edit', 'Try again in a moment.', 'warning');
    } finally {
      setCardBusyId(null);
    }
  };

  const handleUndoContact = async (msgId: string, clientId: string) => {
    setCardBusyId(msgId);
    try {
      const res = await fetch(`/api/coach/contacts/${encodeURIComponent(clientId)}/undo`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId: msgId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast('Could not undo', data.error || 'Contact may already be removed.', 'danger');
        return;
      }
      onClientRemove?.(clientId);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.role === 'assistant' && m.contactCard
            ? {
                ...m,
                title: `Undone: ${data.clientName || m.contactCard.draft.name}`,
                badge: 'Undone',
                body: `**${data.clientName || m.contactCard.draft.name}** was removed from your CRM${data.cancelledEnrollments > 0 ? ` and ${data.cancelledEnrollments} drip enrollment${data.cancelledEnrollments === 1 ? ' was' : 's were'} cancelled` : ''}.`,
                followUps: ['Add a new CRM contact'],
                contactCard: {
                  ...m.contactCard,
                  status: 'undone',
                  undoAvailable: false,
                },
              }
            : m
        )
      );
      onToast(
        `Contact undone: ${data.clientName || 'Removed'}`,
        data.cancelledEnrollments > 0
          ? `Removed from CRM & cancelled ${data.cancelledEnrollments} drip enrollment.`
          : 'Removed from CRM.',
        'info'
      );
    } catch {
      onToast('Connection issue', 'Could not undo contact right now.', 'danger');
    } finally {
      setCardBusyId(null);
    }
  };

  const handleCancelDraft = async (msgId: string) => {
    setCardBusyId(msgId);
    try {
      await fetch('/api/coach/contacts/draft/cancel', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 'coach_sheet' }),
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.role === 'assistant' && m.contactCard
            ? {
                ...m,
                title: 'Contact Draft Cancelled',
                badge: 'Cancelled',
                body: 'No problem — that draft was discarded and nothing was saved to your CRM.',
                followUps: ['Add a new CRM contact'],
                contactCard: { ...m.contactCard, status: 'cancelled' },
              }
            : m
        )
      );
      onToast('Draft discarded', 'Nothing was saved to your CRM.', 'info');
    } catch {
      onToast('Could not discard draft', 'Try again in a moment.', 'warning');
    } finally {
      setCardBusyId(null);
    }
  };

  const handleAction = async (action: SheetAction) => {
    if (action.type === 'navigate' && 'tab' in action && action.tab) {
      onNavigate(action.tab);
      setOpen(false);
    } else if (action.type === 'open_client' && 'clientId' in action && action.clientId) {
      onOpenClient(action.clientId);
      setOpen(false);
    } else if (action.type === 'open_permissions') {
      setOpen(false);
      if (onOpenSettings) {
        onOpenSettings();
      } else {
        onToast('Open Settings → AI Permissions', 'Choose which sources Copilot may read.', 'info');
      }
    } else if (action.type === 'start_focus') {
      onNavigate('home');
      setOpen(false);
      onToast('Ready for your focus sprint', 'Start the 25-minute Focus block on Home.', 'info');
    } else if (action.type === 'create_task' || action.type === 'schedule_call') {
      onNavigate('tasks');
      setOpen(false);
      onToast('Opening Tasks', 'Add your follow-up reminder or call block here.', 'info');
    } else if (action.type === 'create_goal') {
      onNavigate('home');
      setOpen(false);
      onToast('Opening Goals', 'Track your target in Live Coach on Home.', 'info');
    } else if (action.type === 'copy_text' && 'text' in action && action.text) {
      try {
        await navigator.clipboard.writeText(action.text);
        onToast('Copied to clipboard', 'Ready to paste into SMS or call notes.', 'success');
      } catch {
        onToast('Copy unavailable', 'Please select and copy manually.', 'warning');
      }
    }
  };

  const resetChat = () => {
    reqIdRef.current += 1;
    clearTimers();
    setIsTyping(false);
    setStreamingMsgId(null);
    setStreamedText('');
    setMessages([buildWelcomeMessage(firstName, isCoach, coachSnap)]);
    if (isCoach && isCloud) {
      fetch('/api/coach/contacts/draft/cancel', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 'coach_sheet' }),
      }).catch(() => {});
    }
  };

  const promptLibrary = useMemo(
    () => (isCoach ? COACH_QUICK_PROMPTS : ASSISTANT_QUICK_PROMPTS),
    [isCoach]
  );

  const headerSubtitle = isCoach
    ? coachSnap && typeof coachSnap.enabledCount === 'number'
      ? `Your account & sales coach · ${coachSnap.enabledCount}/${coachSnap.totalSources ?? 8} sources`
      : 'Your account & sales coach'
    : 'Your insurance & CRM helper';

  return (
    <>
      {/* Persistent Floating Liquid Glass Orb */}
      {!open && !hideLauncher ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`fixed bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+68px)] right-4 md:bottom-6 md:right-6 z-[60] primary-glass-btn rounded-full w-12 h-12 md:w-auto md:h-auto md:pl-3.5 md:pr-4 md:py-2.5 flex items-center justify-center md:gap-2 cursor-pointer group ${isCoach ? 'coach-orb-glow' : 'shadow-[var(--shadow-md)]'}`}
          aria-label={isCoach ? 'Open Copilot' : 'Open Assistant'}
          title={isCoach ? 'Copilot' : 'iAgent Assistant'}
        >
          {isCoach ? (
            <Sparkles className="w-5 h-5 md:w-4 md:h-4" />
          ) : (
            <Bot className="w-5 h-5 md:w-4 md:h-4" />
          )}
          <span className="hidden md:inline text-[13px] font-medium">
            {isCoach ? 'Copilot' : 'Assistant'}
          </span>
        </button>
      ) : null}

      {/* Liquid Glass Slide-Over Chat Sheet */}
      {open ? (
        <div className="fixed inset-0 z-[80] flex justify-end">
          <div
            className="absolute inset-0 bg-black/35 dark:bg-black/55 backdrop-blur-[6px]"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={isCoach ? 'Copilot' : 'iAgent Assistant'}
            className="relative z-10 w-full max-w-[448px] h-[100dvh] coach-sheet-glass border-l border-[var(--glass-border-outer)] flex flex-col overflow-hidden animate-sheet"
          >
            {/* Header */}
            <div className="px-5 py-3.5 border-b border-[var(--divider)] flex items-center justify-between gap-2 mobile-panel-header">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 ${
                    isCoach
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/25'
                      : 'bg-[var(--bg-fill)] text-[var(--text-primary)]'
                  }`}
                >
                  {isCoach ? <Sparkles className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-[15px] font-semibold leading-tight">
                      {isCoach ? 'Copilot' : 'iAgent Assistant'}
                    </p>
                    {isCoach ? (
                      <span className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                        Growth
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[12px] text-[var(--text-muted)] mt-0.5 truncate">
                    {headerSubtitle}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                {isCoach ? (
                  <button
                    type="button"
                    onClick={() => handleAction({ label: 'Manage AI Permissions', type: 'open_permissions' })}
                    className="glass-btn rounded-full p-2 cursor-pointer"
                    title="AI Permissions"
                    aria-label="Manage AI Permissions"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => { setOpen(false); onNavigate('ai_chat'); }}
                  className="glass-btn rounded-full px-3 py-2 text-xs cursor-pointer"
                  aria-label="Expand Copilot"
                >Expand</button>
                <button type="button"
                  onClick={resetChat}
                  className="glass-btn rounded-full p-2 cursor-pointer"
                  title="New chat"
                  aria-label="New chat"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="glass-btn rounded-full p-2 cursor-pointer"
                  aria-label={isCoach ? 'Close Copilot' : 'Close Assistant'}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Subtle Growth Upsell Banner for Below-Growth Users */}
            {!isCoach ? (
              <div className="px-4 pt-3">
                <div className="coach-assistant-bubble rounded-2xl p-3 flex items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0 mt-0.5">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-semibold text-[var(--text-primary)] leading-tight flex items-center gap-1.5">
                        Unlock Copilot
                        <Lock className="w-3 h-3 text-[var(--text-muted)]" />
                      </p>
                      <p className="text-[11.5px] text-[var(--text-secondary)] leading-snug mt-0.5">
                        Upgrade to Growth ($99/mo) for permission-scoped account coaching, daily briefings, live call cues &amp; goals.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate('billing');
                      setOpen(false);
                    }}
                    className="primary-glass-btn rounded-full px-3 py-1.5 text-[11.5px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Upgrade
                  </button>
                </div>
              </div>
            ) : null}

            {/* Messages */}
            <div
              ref={scrollRef}
              onScroll={handleScroll}
              className="flex-1 overflow-y-auto p-4 flex flex-col gap-3.5"
            >
              {messages.map((msg, msgIndex) => {
                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex justify-end coach-bubble-in">
                      <div className="primary-glass-btn rounded-2xl rounded-br-md px-3.5 py-2.5 max-w-[85%] text-[13px] leading-snug">
                        {msg.text}
                      </div>
                    </div>
                  );
                }

                const isCurrentlyStreaming = msg.streaming && msg.id === streamingMsgId;
                const visibleBody = isCurrentlyStreaming ? streamedText : msg.body;
                const showExtras = !isCurrentlyStreaming;
                const hasLaterContactMsg = messages
                  .slice(msgIndex + 1)
                  .some((m) => m.role === 'assistant' && (m.contactCard || m.contactFlow));
                const isLatestAssistant = !messages
                  .slice(msgIndex + 1)
                  .some((m) => m.role === 'assistant');

                return (
                  <div key={msg.id} className="flex flex-col gap-2 max-w-[95%] coach-bubble-in">
                    <div
                      className="coach-assistant-bubble rounded-2xl rounded-bl-md p-3.5 flex flex-col gap-2"
                      onClick={() => {
                        if (isCurrentlyStreaming) finishStreamingImmediately(msg.id);
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-[13.5px] font-bold">{msg.title}</h4>
                        {msg.badge ? (
                          <span className="text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                            {msg.badge}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed whitespace-pre-line">
                        <RichText text={visibleBody} />
                        {isCurrentlyStreaming ? <span className="coach-caret" aria-hidden="true" /> : null}
                      </p>

                      {showExtras && msg.bullets && msg.bullets.length > 0 ? (
                        <ul className="space-y-1 text-[12px] text-[var(--text-secondary)] leading-snug coach-details-in">
                          {msg.bullets.map((b, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <span className="text-[var(--accent)] mt-0.5">•</span>
                              <span>
                                <RichText text={b} />
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : null}

                      {showExtras && msg.script ? (
                        <div className="rounded-xl p-3 bg-[var(--accent-soft)]/70 border border-[var(--accent)]/20 text-[12px] italic leading-relaxed text-[var(--text-primary)] coach-details-in">
                          “{msg.script}”
                        </div>
                      ) : null}

                      {showExtras && msg.actions && msg.actions.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 pt-1 coach-details-in">
                          {msg.actions.map((act) => (
                            <button
                              key={act.label}
                              type="button"
                              onClick={() => handleAction(act)}
                              className="glass-btn rounded-full px-3 py-1 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              {act.type === 'copy_text' ? (
                                <ClipboardCopy className="w-3 h-3" />
                              ) : act.type === 'open_permissions' ? (
                                <ShieldCheck className="w-3 h-3" />
                              ) : (
                                <ArrowRight className="w-3 h-3" />
                              )}
                              {act.label}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    {/* Interactive Kanban Column & Saved Drip Campaign Picker Buttons */}
                    {showExtras && msg.contactFlow && msg.contactFlow.options.length > 0 && isLatestAssistant ? (
                      <div className="flex flex-wrap gap-1.5 coach-details-in">
                        {msg.contactFlow.options.map((opt) => (
                          <button
                            key={`${opt.kind}-${opt.id || opt.label}`}
                            type="button"
                            onClick={() => handleFlowOption(opt)}
                            className={`rounded-full px-3.5 min-h-[42px] md:min-h-[34px] text-[12.5px] font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                              opt.kind === 'skip_drip' || opt.kind === 'skip_contact'
                                ? 'glass-subtle text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                : 'glass-btn hover:border-[var(--accent)]'
                            }`}
                          >
                            {opt.kind === 'stage' && opt.color ? (
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ background: opt.color }}
                              />
                            ) : opt.kind === 'drip' ? (
                              <Sparkles className="w-3 h-3 text-[var(--accent)] shrink-0" />
                            ) : null}
                            <span>{opt.label}</span>
                            {opt.kind === 'drip' && typeof opt.stepCount === 'number' ? (
                              <span className="text-[10.5px] text-[var(--text-muted)] font-medium">
                                {opt.stepCount} step{opt.stepCount === 1 ? '' : 's'}
                              </span>
                            ) : null}
                          </button>
                        ))}
                        {msg.contactFlow.allowCancel ? (
                          <button
                            type="button"
                            onClick={() => void ask('Cancel', { contactAction: { type: 'cancel', displayText: 'Cancel' } })}
                            className="rounded-full px-3 min-h-[42px] md:min-h-[34px] text-[12px] font-medium glass-subtle text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                          >
                            Cancel
                          </button>
                        ) : null}
                      </div>
                    ) : null}

                    {/* CRM Contact Confirm / Saved / Undone Card */}
                    {showExtras && msg.contactCard ? (
                      <CoachContactCard
                        card={msg.contactCard}
                        fallbackColumns={pipelineColumns}
                        busy={cardBusyId === msg.id}
                        superseded={msg.contactCard.status === 'pending_confirm' && hasLaterContactMsg}
                        onConfirm={(draft) => void handleConfirmContact(msg.id, draft)}
                        onSaveEdit={(patch) => void handleEditContactCard(msg.id, msg.contactCard!, patch)}
                        onCancelDraft={() => void handleCancelDraft(msg.id)}
                        onUndo={(clientId) => void handleUndoContact(msg.id, clientId)}
                        onOpenClient={(clientId) => {
                          onOpenClient(clientId);
                          setOpen(false);
                        }}
                        onStartNew={() =>
                          void ask('Add a new CRM contact', {
                            contactAction: { type: 'start', displayText: 'Add a new CRM contact' },
                          })
                        }
                      />
                    ) : null}

                    {showExtras && msg.followUps && msg.followUps.length > 0 && isLatestAssistant ? (
                      <div className="flex flex-wrap gap-1.5 coach-details-in">
                        {msg.followUps.map((fp) => (
                          <button
                            key={fp}
                            type="button"
                            onClick={() => void ask(fp)}
                            className="rounded-full px-3 min-h-[38px] md:min-h-0 md:py-1 text-[12px] font-medium glass-subtle hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                          >
                            {fp}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}

              {/* Natural Liquid Glass Typing Bubble */}
              {isTyping ? (
                <div
                  className="flex flex-col gap-1.5 max-w-[78%] coach-bubble-in"
                  role="status"
                  aria-live="polite"
                  aria-label={isCoach ? 'Copilot is typing' : 'Assistant is typing'}
                >
                  <div className="coach-assistant-bubble rounded-2xl rounded-bl-md px-4 py-3 inline-flex items-center gap-2.5 w-fit">
                    <div className="flex items-center gap-1.5" aria-hidden="true">
                      <span
                        className="w-2 h-2 rounded-full bg-[var(--accent)] coach-typing-dot"
                        style={{ animationDelay: '0ms' }}
                      />
                      <span
                        className="w-2 h-2 rounded-full bg-[var(--accent)] coach-typing-dot"
                        style={{ animationDelay: '160ms' }}
                      />
                      <span
                        className="w-2 h-2 rounded-full bg-[var(--accent)] coach-typing-dot"
                        style={{ animationDelay: '320ms' }}
                      />
                    </div>
                    <span className="text-[12px] font-medium text-[var(--text-muted)]">
                      {TYPING_STATUSES[typingStatusIdx]}
                    </span>
                  </div>
                </div>
              ) : null}

              {/* Prompt Suggestions Library on fresh chat */}
              {messages.length === 1 && !isTyping ? (
                <div className="flex flex-col gap-3 pt-1">
                  {promptLibrary.map((grp) => (
                    <div key={grp.group} className="space-y-1.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] px-1">
                        {grp.group}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {grp.prompts.map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => void ask(p)}
                            className="glass-btn rounded-full px-3 py-1.5 text-[12px] font-semibold cursor-pointer"
                          >
                            {p}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void ask(input);
              }}
              className="p-3 border-t border-[var(--divider)] flex items-center gap-2 safe-pb"
            >
              <input
                ref={inputRef}
                className="glass-input flex-1 !rounded-full !text-[16px] md:!text-[13.5px]"
                placeholder={
                  isCoach
                    ? 'Ask Copilot or add a CRM contact…'
                    : 'Ask about insurance, meds, clients, AP, team…'
                }
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
              <button
                type="submit"
                disabled={!input.trim()}
                className="primary-glass-btn rounded-full w-11 h-11 md:w-10 md:h-10 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
