/**
 * Adapted from DaystackOS / DEV-BOT (Apache License 2.0) — see /NOTICE.
 * Styled to iAgent Quiet Liquid Glass design system.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, ImagePlus, Loader2, Paperclip, Send, Upload, X } from 'lucide-react';
import {
  fileToBase64,
  formatFileSize,
  MAIL_MAX_ATTACHMENT_BYTES,
  MAIL_MAX_ATTACHMENTS,
  MAIL_MAX_TOTAL_ATTACHMENT_BYTES,
} from './mailUtils';

interface DraftAttachment {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentBase64: string;
  previewUrl: string | null;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function RecipientField({
  id,
  label,
  values,
  inputValue,
  onInputChange,
  onCommit,
  onRemove,
  placeholder,
  trailing,
}: {
  id: string;
  label: string;
  values: string[];
  inputValue: string;
  onInputChange: (next: string) => void;
  onCommit: (raw?: string) => void;
  onRemove: (email: string) => void;
  placeholder: string;
  trailing?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-11 items-start gap-3 border-b border-[var(--divider)] px-5 py-2 transition-colors focus-within:bg-[var(--bg-fill)]">
      <label
        htmlFor={id}
        className="mt-1.5 w-12 shrink-0 select-none text-[12px] font-medium text-[var(--text-muted)]"
      >
        {label}
      </label>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {values.map((email) => (
          <span
            key={email}
            className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--divider)] bg-[var(--bg-fill)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--text-primary)]"
          >
            <span className="truncate">{email}</span>
            <button
              type="button"
              aria-label={`Remove ${email}`}
              onClick={() => onRemove(email)}
              className="rounded-full p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          type="text"
          inputMode="email"
          autoComplete="email"
          value={inputValue}
          onChange={(event) => {
            const next = event.target.value;
            if (/[,;]$/.test(next)) {
              onCommit(next.slice(0, -1));
              return;
            }
            onInputChange(next);
          }}
          onBlur={() => {
            if (inputValue.trim()) onCommit();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === 'Tab') {
              if (inputValue.trim()) {
                event.preventDefault();
                onCommit();
              }
            } else if (event.key === 'Backspace' && !inputValue && values.length > 0) {
              onRemove(values[values.length - 1]);
            }
          }}
          placeholder={values.length === 0 ? placeholder : ''}
          className="h-7 min-w-[140px] flex-1 bg-transparent text-[13.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
        />
      </div>
      {trailing ? <div className="mt-1 flex shrink-0 items-center gap-1">{trailing}</div> : null}
    </div>
  );
}

export function ComposeDialog({
  open,
  fromLabel,
  gmailConnected,
  onClose,
  onQueueSend,
  onSaveDraft,
  onOpenConnect,
}: {
  open: boolean;
  fromLabel: string;
  gmailConnected: boolean;
  onClose: () => void;
  onQueueSend: (payload: { to: string[]; cc?: string[]; bcc?: string[]; subject: string; text: string }) => void;
  onSaveDraft: (payload: { to: string[]; cc: string[]; bcc: string[]; subject: string; text: string }) => Promise<void>;
  onOpenConnect: () => void;
}) {
  const [toList, setToList] = useState<string[]>([]);
  const [toInput, setToInput] = useState('');
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [ccList, setCcList] = useState<string[]>([]);
  const [ccInput, setCcInput] = useState('');
  const [bccList, setBccList] = useState<string[]>([]);
  const [bccInput, setBccInput] = useState('');
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [attaching, setAttaching] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [error, setError] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const attachmentsRef = useRef<DraftAttachment[]>([]);

  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  const revokePreviews = (items: DraftAttachment[]) => {
    for (const item of items) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
  };

  useEffect(() => {
    if (!open) return;
    // oxlint-disable-next-line react/set-state-in-effect -- Reset the draft and release attachment object URLs whenever the compose dialog opens.
    setToList([]);
    setToInput('');
    setShowCc(false);
    setShowBcc(false);
    setCcList([]);
    setCcInput('');
    setBccList([]);
    setBccInput('');
    setSubject('');
    setText('');
    setAttachments((prev) => {
      revokePreviews(prev);
      return [];
    });
    setAttaching(false);
    setDragging(false);
    setSavingDraft(false);
    setError('');
    dragDepthRef.current = 0;
  }, [open]);

  useEffect(() => () => revokePreviews(attachmentsRef.current), []);

  const totalAttachmentBytes = useMemo(
    () => attachments.reduce((sum, item) => sum + item.sizeBytes, 0),
    [attachments]
  );

  if (!open) return null;

  function parseAndMerge(raw: string, existing: string[]) {
    const tokens = raw
      .split(/[\s,;]+/)
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
    const next = [...existing];
    for (const token of tokens) {
      if (!EMAIL_PATTERN.test(token)) return { next, invalid: token };
      if (!next.includes(token)) next.push(token);
    }
    return { next, invalid: null };
  }

  function commitField(
    raw: string,
    current: string[],
    setList: (items: string[]) => void,
    setInput: (value: string) => void
  ): string[] {
    if (!raw.trim()) return current;
    const { next, invalid } = parseAndMerge(raw, current);
    setList(next);
    if (invalid) {
      setInput(invalid);
      setError(`Check recipient email: ${invalid}`);
    } else {
      setInput('');
      setError('');
    }
    return next;
  }

  async function addFiles(fileList: FileList | File[]) {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;
    setError('');
    if (attachments.length + incoming.length > MAIL_MAX_ATTACHMENTS) {
      setError(`Attach up to ${MAIL_MAX_ATTACHMENTS} files per message.`);
      return;
    }
    let runningBytes = totalAttachmentBytes;
    const staged: DraftAttachment[] = [];
    setAttaching(true);
    try {
      for (const file of incoming) {
        if (file.size === 0) continue;
        if (file.size > MAIL_MAX_ATTACHMENT_BYTES) {
          setError(`${file.name} exceeds the 10 MB limit.`);
          continue;
        }
        if (runningBytes + file.size > MAIL_MAX_TOTAL_ATTACHMENT_BYTES) {
          setError('Attachments must total 10 MB or less.');
          break;
        }
        const contentBase64 = await fileToBase64(file);
        const mimeType = file.type || 'application/octet-stream';
        const previewUrl =
          mimeType.startsWith('image/') && typeof URL.createObjectURL === 'function'
            ? URL.createObjectURL(file)
            : null;
        staged.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          filename: file.name || 'attachment',
          mimeType,
          sizeBytes: file.size,
          contentBase64,
          previewUrl,
        });
        runningBytes += file.size;
      }
      if (staged.length > 0) setAttachments((prev) => [...prev, ...staged]);
    } catch (err) {
      revokePreviews(staged);
      setError(err instanceof Error ? err.message : 'Could not attach file.');
    } finally {
      setAttaching(false);
    }
  }

  function removeAttachment(id: string) {
    setAttachments((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.id !== id);
    });
  }

  function submitMessage() {
    if (attaching) return;
    const finalTo = commitField(toInput, toList, setToList, setToInput);
    const finalCc = commitField(ccInput, ccList, setCcList, setCcInput);
    const finalBcc = commitField(bccInput, bccList, setBccList, setBccInput);
    if (finalTo.length === 0) {
      setError('Enter at least one recipient.');
      return;
    }
    if (!subject.trim()) {
      setError('Enter a subject.');
      return;
    }
    if (!text.trim()) {
      setError('Write a message before sending.');
      return;
    }
    onQueueSend({
      to: finalTo,
      ...(finalCc.length ? { cc: finalCc } : {}),
      ...(finalBcc.length ? { bcc: finalBcc } : {}),
      subject: subject.trim(),
      text,
    });
    onClose();
  }

  async function handleDraft() {
    if (savingDraft) return;
    setSavingDraft(true);
    try {
      await onSaveDraft({
        to: toInput.trim() && EMAIL_PATTERN.test(toInput.trim()) ? [...toList, toInput.trim()] : toList,
        cc: ccInput.trim() && EMAIL_PATTERN.test(ccInput.trim()) ? [...ccList, ccInput.trim()] : ccList,
        bcc: bccInput.trim() && EMAIL_PATTERN.test(bccInput.trim()) ? [...bccList, bccInput.trim()] : bccList,
        subject: subject.trim(),
        text,
      });
      onClose();
    } finally {
      setSavingDraft(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="New message"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="glass-elevated relative flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[24px] shadow-2xl"
        onDragEnter={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          dragDepthRef.current += 1;
          setDragging(true);
        }}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
        }}
        onDragLeave={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) setDragging(false);
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          dragDepthRef.current = 0;
          setDragging(false);
          if (event.dataTransfer.files?.length) void addFiles(event.dataTransfer.files);
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--divider)] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <h2 className="text-[15.5px] font-semibold tracking-tight text-[var(--text-primary)]">
              New message
            </h2>
            {attachments.length > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-fill)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-muted)]">
                <Paperclip className="h-3 w-3" />
                {attachments.length} · {formatFileSize(totalAttachmentBytes)}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close composer"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!gmailConnected ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-5 py-2.5 text-[12px] text-[var(--status-warn)]">
            <span>Connect Gmail via Google to deliver live emails. You can still save drafts now.</span>
            <button
              type="button"
              onClick={onOpenConnect}
              className="font-semibold underline underline-offset-2 cursor-pointer"
            >
              Setup Gmail
            </button>
          </div>
        ) : null}

        <form
          className="relative flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            submitMessage();
          }}
        >
          {dragging ? (
            <div className="pointer-events-none absolute inset-3 z-20 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[var(--glass-bg-elevated)] backdrop-blur-md">
              <Upload className="h-6 w-6 text-[var(--text-primary)]" />
              <p className="text-sm font-medium">Drop files or photos to attach</p>
              <p className="text-xs text-[var(--text-muted)]">Up to 10 MB total</p>
            </div>
          ) : null}

          <div className="shrink-0">
            <div className="flex min-h-11 items-center gap-3 border-b border-[var(--divider)] px-5">
              <span className="w-12 shrink-0 text-[12px] font-medium text-[var(--text-muted)]">From</span>
              <span className="truncate text-[13px] text-[var(--text-secondary)]">{fromLabel}</span>
            </div>

            <RecipientField
              id="compose-to"
              label="To"
              values={toList}
              inputValue={toInput}
              onInputChange={setToInput}
              onCommit={(raw) => commitField(raw ?? toInput, toList, setToList, setToInput)}
              onRemove={(email) => setToList((p) => p.filter((x) => x !== email))}
              placeholder="name@example.com"
              trailing={
                <>
                  {!showCc && (
                    <button
                      type="button"
                      onClick={() => setShowCc(true)}
                      className="rounded-md px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Cc
                    </button>
                  )}
                  {!showBcc && (
                    <button
                      type="button"
                      onClick={() => setShowBcc(true)}
                      className="rounded-md px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Bcc
                    </button>
                  )}
                </>
              }
            />

            {showCc && (
              <RecipientField
                id="compose-cc"
                label="Cc"
                values={ccList}
                inputValue={ccInput}
                onInputChange={setCcInput}
                onCommit={(raw) => commitField(raw ?? ccInput, ccList, setCcList, setCcInput)}
                onRemove={(email) => setCcList((p) => p.filter((x) => x !== email))}
                placeholder="Add Cc"
              />
            )}

            {showBcc && (
              <RecipientField
                id="compose-bcc"
                label="Bcc"
                values={bccList}
                inputValue={bccInput}
                onInputChange={setBccInput}
                onCommit={(raw) => commitField(raw ?? bccInput, bccList, setBccList, setBccInput)}
                onRemove={(email) => setBccList((p) => p.filter((x) => x !== email))}
                placeholder="Add Bcc"
              />
            )}

            <div className="flex min-h-11 items-center gap-3 border-b border-[var(--divider)] px-5 focus-within:bg-[var(--bg-fill)]">
              <label htmlFor="compose-subject" className="w-12 shrink-0 text-[12px] font-medium text-[var(--text-muted)]">
                Subject
              </label>
              <input
                id="compose-subject"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    submitMessage();
                  }
                }}
                placeholder="Subject"
                className="h-9 min-w-0 flex-1 bg-transparent text-[13.5px] font-medium text-[var(--text-primary)] outline-none placeholder:font-normal placeholder:text-[var(--text-muted)]"
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            <textarea
              aria-label="Message body"
              placeholder="Write your message…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  submitMessage();
                }
              }}
              className="min-h-[220px] w-full resize-none border-0 bg-transparent px-5 py-4 text-[14.5px] leading-relaxed text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
            />

            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 border-t border-[var(--divider)] px-5 py-3">
                {attachments.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-2 rounded-xl border border-[var(--divider)] bg-[var(--bg-fill)] px-2.5 py-1.5 text-xs"
                  >
                    {item.previewUrl ? (
                      <img src={item.previewUrl} alt={item.filename} className="h-7 w-7 rounded object-cover" />
                    ) : (
                      <FileText className="h-4 w-4 text-[var(--text-muted)]" />
                    )}
                    <div className="min-w-0">
                      <p className="max-w-[160px] truncate font-medium">{item.filename}</p>
                      <p className="text-[11px] tabular-nums text-[var(--text-muted)]">{formatFileSize(item.sizeBytes)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeAttachment(item.id)}
                      className="rounded-full p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="border-t border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-5 py-2 text-xs font-medium text-[var(--status-danger)]"
            >
              {error}
            </p>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) void addFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) void addFiles(e.target.files);
              e.target.value = '';
            }}
          />

          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--divider)] bg-[var(--bg-fill)] px-4 py-3">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={attaching}
                aria-label="Attach files"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-fill-hover)] cursor-pointer"
              >
                {attaching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
              </button>
              <button
                type="button"
                disabled={attaching}
                aria-label="Attach photos"
                onClick={() => photoInputRef.current?.click()}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-fill-hover)] cursor-pointer"
              >
                <ImagePlus className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={savingDraft}
                onClick={() => void handleDraft()}
                className="ml-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--bg-fill-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {savingDraft ? 'Saving…' : 'Save draft'}
              </button>
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden text-[11px] text-[var(--text-muted)] sm:inline">⌘↵</span>
              <button
                type="button"
                onClick={onClose}
                className="glass-btn rounded-full px-3.5 py-1.5 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={attaching}
                className="primary-glass-btn inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-45"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
