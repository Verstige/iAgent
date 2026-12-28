import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  FileText,
  Sparkles,
  X,
} from 'lucide-react';
import { CALL_SCRIPT } from '../data/callScript';

interface CallScriptDrawerProps {
  open: boolean;
  onClose: () => void;
  clientName?: string;
  stateCode?: string;
  email?: string;
  address?: string;
  agentName?: string;
  licenseNumber?: string;
}

export function CallScriptDrawer({
  open,
  onClose,
  clientName,
  stateCode,
  email,
  address,
  agentName = 'Julylan Johnson',
  licenseNumber = 'your license #',
}: CallScriptDrawerProps) {
  const [index, setIndex] = useState(0);
  const [fontSize, setFontSize] = useState(14);
  const [animKey, setAnimKey] = useState(0);

  const stage = CALL_SCRIPT[index];

  const goTo = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(CALL_SCRIPT.length - 1, nextIdx));
    if (clamped === index) return;
    setIndex(clamped);
    setAnimKey((k) => k + 1);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') goTo(index + 1);
      if (e.key === 'ArrowLeft') goTo(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!open) return null;

  const interpolate = (text: string) =>
    text
      .replace(/\{\{clientName\}\}/g, clientName?.trim() || '[Client Name]')
      .replace(/\{\{state\}\}/g, stateCode?.trim() || '[State]')
      .replace(/\{\{email\}\}/g, email?.trim() || '[Email]')
      .replace(/\{\{address\}\}/g, address?.trim() || '[Address]')
      .replace(/\{\{agentName\}\}/g, agentName)
      .replace(/\{\{license\}\}/g, licenseNumber);

  const pct = Math.round(((index + 1) / CALL_SCRIPT.length) * 100);

  return (
    <aside
      aria-label="Call Script Focus Panel"
      className="fixed right-3 top-3 bottom-3 z-50 flex w-[calc(100vw-24px)] max-w-[440px] flex-col overflow-hidden rounded-[26px] glass-elevated text-[var(--text-primary)] transition-all duration-300"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[var(--divider)] px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--bg-fill)] text-[var(--text-secondary)]">
            <FileText className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-bold tracking-tight">Guided Call Script</div>
            <div className="text-[12px] text-[var(--text-muted)]">
              Step {stage.step} of {CALL_SCRIPT.length} · Split-Screen Mode
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFontSize((s) => Math.max(12, s - 1))}
            className="glass-btn rounded-lg px-2 py-1 text-[12px] font-semibold cursor-pointer"
            title="Smaller text"
          >
            A-
          </button>
          <button
            type="button"
            onClick={() => setFontSize((s) => Math.min(18, s + 1))}
            className="glass-btn rounded-lg px-2 py-1 text-[12px] font-semibold cursor-pointer"
            title="Larger text"
          >
            A+
          </button>
          <button
            type="button"
            onClick={onClose}
            className="ml-1 rounded-full bg-[var(--bg-fill)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-fill-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            title="Close script (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1 w-full bg-[var(--bg-fill)]">
        <div
          className="h-full bg-[var(--accent)] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Stage pills */}
      <div className="flex gap-1.5 overflow-x-auto border-b border-[var(--divider)] px-3 py-2 scrollbar-none">
        {CALL_SCRIPT.map((s, i) => (
          <button
            key={s.id}
            type="button"
            onClick={() => goTo(i)}
            className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold transition cursor-pointer ${
              i === index
                ? 'primary-glass-btn'
                : i < index
                ? 'bg-[var(--status-ok-bg)] text-[var(--status-ok)] border border-[var(--status-ok-border)]'
                : 'bg-[var(--bg-fill)] text-[var(--text-secondary)] hover:bg-[var(--bg-fill-hover)]'
            }`}
          >
            {s.step}. {s.shortTitle}
          </button>
        ))}
      </div>

      {/* Script content with smooth fade-slide transition */}
      <div
        key={animKey}
        className="flex-1 space-y-3 overflow-y-auto px-4 py-4 animate-[fadeSlide_220ms_ease-out]"
        style={{ fontSize: `${fontSize}px`, lineHeight: 1.55 }}
      >
        <h3 className="text-base font-bold text-[var(--text-primary)]">{stage.title}</h3>

        {stage.mindset && (
          <div className="flex items-start gap-2 rounded-xl border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2 text-xs text-[var(--status-warn)]">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-warn)]" />
            <span>
              <strong>Mindset:</strong> {stage.mindset}
            </span>
          </div>
        )}

        {stage.actions && stage.actions.length > 0 && (
          <div className="space-y-1 rounded-xl border border-[var(--glass-border-outer)] bg-[var(--bg-fill)] px-3 py-2.5 text-xs text-[var(--text-secondary)]">
            <div className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
              Agent Action Cues (Do Not Read)
            </div>
            {stage.actions.map((a) => (
              <div key={a} className="flex items-start gap-1.5">
                <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[var(--accent)]" />
                <span>{a}</span>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2.5">
          {stage.lines.map((line, i) => (
            <div
              key={i}
              className="rounded-2xl border border-[var(--divider)] bg-[var(--glass-bg)] px-3.5 py-3 text-[var(--text-primary)] whitespace-pre-line"
            >
              {line.label && (
                <div className="mb-1 text-[12px] font-bold uppercase tracking-wider text-[var(--status-ok)]">
                  {line.label}
                </div>
              )}
              {interpolate(line.text)}
            </div>
          ))}
        </div>

        {stage.checklist && (
          <div className="rounded-2xl border border-[var(--divider)] bg-[var(--bg-fill)] p-3">
            <div className="mb-2 text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Quick Conditions Checklist
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              {stage.checklist.map((item) => (
                <div key={item} className="rounded-lg bg-[var(--glass-bg)] px-2 py-1 text-[var(--text-secondary)]">
                  • {item}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Footer nav */}
      <div className="flex items-center justify-between border-t border-[var(--divider)] bg-[var(--glass-bg-subtle)] px-4 py-3">
        <button
          type="button"
          onClick={() => goTo(index - 1)}
          disabled={index === 0}
          className="glass-btn inline-flex items-center gap-1 rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-40 cursor-pointer"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Back
        </button>
        <span className="text-[12px] text-[var(--text-muted)]">Use ← / → keys</span>
        <button
          type="button"
          onClick={() => goTo(index + 1)}
          disabled={index === CALL_SCRIPT.length - 1}
          className="primary-glass-btn inline-flex items-center gap-1 rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-40 cursor-pointer"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </aside>
  );
}
