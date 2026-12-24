import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  ClipboardCopy,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import { ASSISTANT_QUICK_PROMPTS } from '../data/insuranceKnowledge';
import type { AppTab } from '../types';
import {
  answerAssistantQuestion,
  type AssistantAction,
  type AssistantContext,
  type AssistantReply,
} from '../utils/assistantEngine';

type ChatItem =
  | { id: string; role: 'user'; text: string; timestamp: string }
  | AssistantReply;

function RichText({ text }: { text: string }) {
  // Lightweight inline bold & italic renderer (safe, no dangerouslySetInnerHTML)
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

export function AssistantSheet({
  context,
  onNavigate,
  onOpenClient,
  onToast,
}: {
  context: AssistantContext;
  onNavigate: (tab: AppTab) => void;
  onOpenClient: (clientId: string) => void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatItem[]>(() => [
    {
      id: 'welcome',
      role: 'assistant',
      title: `Hey ${context.activeUser.name.split(' ')[0]} — I’m iAgent AI`,
      badge: '100% Local · No API',
      body: 'Ask me **anything** about insurance, objections, scripts, medications, carriers—or ask directly about **your clients, overdue tasks, AP, commissions, and team sales**.',
      followUps: [
        'Summarize my business & AP',
        'Who is pending underwriting?',
        'What if a client takes Eliquis?',
        'Client says I need to think about it',
      ],
      timestamp: new Date().toISOString(),
    },
  ]);

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open]);

  const ask = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const userMsg: ChatItem = {
      id: `usr-${Date.now().toString(36)}`,
      role: 'user',
      text: clean,
      timestamp: new Date().toISOString(),
    };
    const reply = answerAssistantQuestion(clean, context);
    setMessages((prev) => [...prev, userMsg, reply]);
    setInput('');
  };

  const handleAction = async (action: AssistantAction) => {
    if (action.type === 'navigate' && action.tab) {
      onNavigate(action.tab);
      setOpen(false);
    } else if (action.type === 'open_client' && action.clientId) {
      onOpenClient(action.clientId);
      setOpen(false);
    } else if (action.type === 'copy_text' && action.text) {
      try {
        await navigator.clipboard.writeText(action.text);
        onToast('Copied to clipboard', 'Ready to paste into SMS or call notes.', 'success');
      } catch {
        onToast('Copy unavailable', 'Please select and copy manually.', 'warning');
      }
    }
  };

  const resetChat = () => {
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        role: 'assistant',
        title: `Fresh chat — ${context.activeUser.name.split(' ')[0]}`,
        badge: '100% Local',
        body: 'Ask about your book of business, any team member, a medication, or any insurance question.',
        followUps: [
          'Summarize my business & AP',
          'Who is my top producer?',
          'Explain chargebacks',
        ],
        timestamp: new Date().toISOString(),
      },
    ]);
  };

  return (
    <>
      {/* Persistent Floating Liquid Glass AI Orb — tucked beside Menu pill on mobile so it never covers Continue/form actions */}
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-[max(1.1rem,env(safe-area-inset-bottom))] right-4 md:bottom-6 md:right-6 z-[60] primary-glass-btn rounded-full w-11 h-11 md:w-auto md:h-auto md:pl-3.5 md:pr-4 md:py-3 flex items-center justify-center md:gap-2 cursor-pointer group shadow-lg"
          aria-label="Open Agent Assistant"
          title="Agent Assistant"
        >
          <Bot className="w-5 h-5 md:w-4 md:h-4 transition-transform group-hover:scale-110" />
          <span className="hidden md:inline text-[13px] font-bold">Agent</span>
        </button>
      ) : null}

      {/* Slide-Over Chat Sheet */}
      {open ? (
        <div className="fixed inset-0 z-[80] flex justify-end">
          <div
            className="absolute inset-0 bg-slate-950/40 backdrop-blur-[5px]"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-[460px] h-full glass-elevated border-l border-[var(--glass-border)] flex flex-col overflow-hidden animate-in">
            {/* Header */}
            <div className="px-4 py-3.5 border-b border-[var(--divider)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-2xl primary-glass-btn flex items-center justify-center shrink-0">
                  <Bot className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[14.5px] font-bold leading-none">iAgent AI Assistant</p>
                  <p className="text-[11px] text-[var(--text-muted)] mt-1 truncate">
                    Local engine · Reads your CRM, tasks &amp; team ({context.clients.length} clients)
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={resetChat}
                  className="glass-btn rounded-full p-2 cursor-pointer"
                  title="New chat"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="glass-btn rounded-full p-2 cursor-pointer"
                  aria-label="Close AI Assistant"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 flex flex-col gap-3.5">
              {messages.map((msg) => {
                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="primary-glass-btn rounded-2xl rounded-br-md px-3.5 py-2.5 max-w-[85%] text-[13px] leading-snug">
                        {msg.text}
                      </div>
                    </div>
                  );
                }
                return (
                  <div key={msg.id} className="flex flex-col gap-2 max-w-[95%]">
                    <div className="glass-subtle rounded-2xl rounded-bl-md p-3.5 flex flex-col gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-[13.5px] font-bold">{msg.title}</h4>
                        {msg.badge ? (
                          <span className="text-[9.5px] font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                            {msg.badge}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed whitespace-pre-line">
                        <RichText text={msg.body} />
                      </p>
                      {msg.bullets && msg.bullets.length > 0 ? (
                        <ul className="space-y-1 text-[12px] text-[var(--text-secondary)] leading-snug">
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
                      {msg.script ? (
                        <div className="rounded-xl p-3 bg-[var(--accent-soft)]/70 border border-[var(--accent)]/20 text-[12px] italic leading-relaxed text-[var(--text-primary)]">
                          “{msg.script}”
                        </div>
                      ) : null}
                      {msg.actions && msg.actions.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {msg.actions.map((act) => (
                            <button
                              key={act.label}
                              type="button"
                              onClick={() => handleAction(act)}
                              className="glass-btn rounded-full px-3 py-1 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              {act.type === 'copy_text' ? (
                                <ClipboardCopy className="w-3 h-3" />
                              ) : (
                                <ArrowRight className="w-3 h-3" />
                              )}
                              {act.label}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    {msg.followUps && msg.followUps.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {msg.followUps.map((fp) => (
                          <button
                            key={fp}
                            type="button"
                            onClick={() => ask(fp)}
                            className="rounded-full px-2.5 py-1 text-[11px] font-medium glass-subtle hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                          >
                            {fp}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}

              {/* Prompt Suggestions Library on fresh chat */}
              {messages.length === 1 ? (
                <div className="flex flex-col gap-3 pt-2">
                  {ASSISTANT_QUICK_PROMPTS.map((grp) => (
                    <div key={grp.group} className="space-y-1.5">
                      <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)] px-1">
                        {grp.group}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {grp.prompts.map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => ask(p)}
                            className="glass-btn rounded-full px-3 py-1.5 text-[11.5px] font-semibold cursor-pointer"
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
                ask(input);
              }}
              className="p-3 border-t border-[var(--divider)] flex items-center gap-2 safe-pb"
            >
              <input
                className="glass-input flex-1 !rounded-full"
                placeholder="Ask about insurance, meds, clients, AP, team..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
              <button
                type="submit"
                disabled={!input.trim()}
                className="primary-glass-btn rounded-full w-10 h-10 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40"
                aria-label="Send question"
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
