import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  CalendarCheck,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { APP_URL } from '../utils/appUrl';
import { GlassCard, SegmentedControl } from './GlassUI';

export type PublicLinkKind = 'book' | 'quote';

const RESERVED_SLUGS = new Set(
  'api admin app assets book quote login logout signup register settings dashboard campaigns calendar health robots sitemap support privacy terms www mail oauth auth callback affiliate intake review sw favicon'.split(
    ' '
  )
);

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/;

function validateSlug(slug: string): string | null {
  if (!slug) return null;
  if (!SLUG_RE.test(slug)) {
    return 'Use 3–48 lowercase letters, numbers, or hyphens, without leading or trailing hyphens.';
  }
  if (RESERVED_SLUGS.has(slug)) {
    return 'This link is reserved.';
  }
  return null;
}

function normalizeSlugInput(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 48);
}

function getDisplayHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  }
}

type StatusTone = 'idle' | 'checking' | 'current' | 'available' | 'saved' | 'error';

interface CheckResult {
  key: string;
  available: boolean;
  tone: StatusTone;
  message: string;
}

export function PublicSlugEditor({
  agentId = '',
  initialSlugs,
  onSaved,
  onToast,
  variant = 'card',
}: {
  agentId?: string;
  initialSlugs?: Partial<Record<PublicLinkKind, string>>;
  onSaved?: (entry: { kind: PublicLinkKind; slug: string; url: string }) => void;
  onToast?: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
  variant?: 'card' | 'embedded';
}) {
  const [kind, setKind] = useState<PublicLinkKind>('book');
  const [fetchedSlugs, setFetchedSlugs] = useState<Partial<Record<PublicLinkKind, string>>>({});
  const [draftOverrides, setDraftOverrides] = useState<Partial<Record<PublicLinkKind, string>>>({});
  const [loadingLinks, setLoadingLinks] = useState(true);
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);
  const [savedNotice, setSavedNotice] = useState<{ key: string; url: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [apiUnavailable, setApiUnavailable] = useState(false);

  const origin = APP_URL;
  const host = useMemo(() => getDisplayHost(origin), [origin]);

  // Load saved custom slugs once on mount
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    fetch('/api/public-links', {
      credentials: 'include',
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) {
          if (active && (r.status === 401 || r.status === 503)) {
            setApiUnavailable(true);
          }
          return null;
        }
        const data = await r.json();
        return Array.isArray(data) ? data : null;
      })
      .then((rows) => {
        if (!active || !rows) return;
        const next: Partial<Record<PublicLinkKind, string>> = {};
        for (const row of rows as Array<{ kind?: string; slug?: string }>) {
          if ((row?.kind === 'book' || row?.kind === 'quote') && typeof row?.slug === 'string' && row.slug) {
            next[row.kind] = row.slug;
          }
        }
        setFetchedSlugs(next);
        setApiUnavailable(false);
      })
      .catch(() => {
        // Ignore abort / offline errors
      })
      .finally(() => {
        if (active) setLoadingLinks(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const savedSlugs: Partial<Record<PublicLinkKind, string>> = useMemo(
    () => ({
      book: fetchedSlugs.book ?? initialSlugs?.book,
      quote: fetchedSlugs.quote ?? initialSlugs?.quote,
    }),
    [fetchedSlugs, initialSlugs?.book, initialSlugs?.quote]
  );

  const currentSaved = savedSlugs[kind] || '';
  const draft = draftOverrides[kind] !== undefined ? draftOverrides[kind] || '' : currentSaved;
  const isUnchanged = Boolean(draft) && draft === currentSaved;
  const formatError = validateSlug(draft);
  const checkKey = `${kind}:${draft}`;
  const shouldCheck = !loadingLinks && Boolean(draft) && !isUnchanged && !formatError && !apiUnavailable;

  // Live debounced availability check
  useEffect(() => {
    if (!shouldCheck) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(
        `/api/public-links/availability?kind=${encodeURIComponent(kind)}&slug=${encodeURIComponent(draft)}`,
        {
          credentials: 'include',
          signal: controller.signal,
        }
      )
        .then(async (r) => {
          if (!r.ok) {
            if (r.status === 401 || r.status === 503) {
              setApiUnavailable(true);
              return {
                available: false,
                error: 'Sign in with a live account to customize your link.',
              };
            }
            return { available: false, error: 'Unable to check link availability.' };
          }
          return (await r.json()) as { available?: boolean; isCurrent?: boolean; error?: string };
        })
        .then((data) => {
          if (controller.signal.aborted) return;
          if (data?.isCurrent) {
            setCheckResult({
              key: checkKey,
              available: false,
              tone: 'current',
              message: 'This is your current active link.',
            });
          } else if (data?.available === true) {
            setCheckResult({
              key: checkKey,
              available: true,
              tone: 'available',
              message: 'Available — ready to save.',
            });
          } else {
            setCheckResult({
              key: checkKey,
              available: false,
              tone: 'error',
              message: data?.error || 'This link is already taken.',
            });
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setCheckResult({
              key: checkKey,
              available: false,
              tone: 'error',
              message: 'Unable to check link availability.',
            });
          }
        });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [shouldCheck, kind, draft, checkKey]);

  const activeCheck = checkResult?.key === checkKey ? checkResult : null;
  const activeSavedNotice = savedNotice?.key === checkKey ? savedNotice : null;

  let statusTone: StatusTone = 'idle';
  let statusMessage =
    kind === 'book'
      ? 'Enter a short slug for your booking page.'
      : 'Enter a short slug for your quote funnel.';
  let available = false;

  if (activeSavedNotice) {
    statusTone = 'saved';
    statusMessage = `Saved: ${activeSavedNotice.url}`;
  } else if (draft) {
    if (isUnchanged) {
      statusTone = 'current';
      statusMessage = 'This is your current active link.';
    } else if (formatError) {
      statusTone = 'error';
      statusMessage = formatError;
    } else if (apiUnavailable) {
      statusTone = 'error';
      statusMessage = 'Connect your account to check availability and save custom links.';
    } else if (loadingLinks || !activeCheck) {
      statusTone = 'checking';
      statusMessage = 'Checking availability…';
    } else {
      statusTone = activeCheck.tone;
      statusMessage = activeCheck.message;
      available = activeCheck.available;
    }
  }

  const getActiveUrl = (k: PublicLinkKind): string => {
    const slug = savedSlugs[k];
    if (slug) return `${origin}/${encodeURIComponent(slug)}`;
    if (agentId) return `${origin}/${k}/${encodeURIComponent(agentId)}`;
    return `${origin}/${k}`;
  };

  const activeUrl = getActiveUrl(kind);
  const isCustomActive = Boolean(currentSaved);

  const handleCopy = (key: string, label: string, url: string) => {
    void navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
    onToast?.(`${label} copied`, url, 'success');
  };

  const handleSave = async () => {
    if (!available || saving || isUnchanged || formatError) return;
    setSaving(true);
    try {
      const r = await fetch('/api/public-links', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: draft, kind }),
      });
      const data = (await r.json().catch(() => ({}))) as {
        slug?: string;
        url?: string;
        error?: string;
      };
      if (!r.ok) {
        setCheckResult({
          key: checkKey,
          available: false,
          tone: 'error',
          message: data.error || 'Could not save this link.',
        });
        return;
      }
      const nextSlug = data.slug || draft;
      const nextUrl = data.url || `${origin}/${nextSlug}`;
      setFetchedSlugs((prev) => ({ ...prev, [kind]: nextSlug }));
      setDraftOverrides((prev) => ({ ...prev, [kind]: nextSlug }));
      setCheckResult(null);
      setSavedNotice({ key: `${kind}:${nextSlug}`, url: nextUrl });
      onSaved?.({ kind, slug: nextSlug, url: nextUrl });
      onToast?.('Public link updated', nextUrl, 'success');
    } catch {
      setCheckResult({
        key: checkKey,
        available: false,
        tone: 'error',
        message: 'Unable to save link. Please try again.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setSavedNotice(null);
    setCheckResult(null);
    setDraftOverrides((prev) => ({ ...prev, [kind]: currentSaved }));
  };

  const statusColorClass =
    statusTone === 'available' || statusTone === 'saved'
      ? 'text-[var(--status-ok)]'
      : statusTone === 'error'
        ? 'text-[var(--status-danger)]'
        : 'text-[var(--text-muted)]';

  const content = (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-[12px] bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/20 flex items-center justify-center shrink-0">
            <Link2 className="h-[18px] w-[18px]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
              Customer public link
            </h2>
            <p className="text-[13px] text-[var(--text-secondary)] mt-0.5 leading-snug">
              Claim a clean, shareable URL for your booking page and quote funnel.
            </p>
          </div>
        </div>
        <div className="shrink-0">
          <SegmentedControl<PublicLinkKind>
            size="sm"
            value={kind}
            onChange={(next) => {
              setKind(next);
              setSavedNotice(null);
            }}
            options={[
              { value: 'book', label: 'Booking' },
              { value: 'quote', label: 'Quote' },
            ]}
          />
        </div>
      </div>

      {/* Live active link bar */}
      <div className="rounded-[14px] bg-[var(--bg-fill)] border border-[var(--divider)] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-[var(--text-muted)]">
            Active {kind === 'book' ? 'booking' : 'quote funnel'} link
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              isCustomActive ? 'pill-ok' : 'pill-neutral'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isCustomActive ? 'bg-[var(--status-ok)]' : 'bg-[var(--text-muted)]'
              }`}
            />
            {isCustomActive ? 'Custom slug' : 'Default link'}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="flex-1 min-w-0 rounded-[10px] bg-[var(--bg-elevated)] border border-[var(--divider)] px-3 py-2 font-mono text-[12.5px] text-[var(--text-primary)] overflow-x-auto whitespace-nowrap select-all">
            {activeUrl}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                handleCopy(`active-${kind}`, kind === 'book' ? 'Booking link' : 'Quote link', activeUrl)
              }
              className="glass-btn flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-full h-9 px-3.5 text-[12.5px] font-medium cursor-pointer"
            >
              {copiedKey === `active-${kind}` ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </>
              )}
            </button>
            <a
              href={activeUrl}
              target="_blank"
              rel="noreferrer"
              className="glass-btn flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-full h-9 px-3.5 text-[12.5px] font-medium"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Open
            </a>
          </div>
        </div>
      </div>

      {/* Slug editor */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSave();
        }}
        className="space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={`public-slug-input-${kind}`}
            className="text-[12.5px] font-medium text-[var(--text-secondary)]"
          >
            Customize {kind === 'book' ? 'booking' : 'quote'} slug
          </label>
          <span className="text-[11.5px] text-[var(--text-muted)]">3–48 chars · a–z, 0–9, hyphens</span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="flex flex-1 min-w-0 items-center rounded-[14px] bg-[var(--bg-fill)] border border-[var(--divider)] focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent)]/15 transition-all overflow-hidden">
            <span className="pl-3.5 pr-2 py-2.5 text-[12.5px] sm:text-[13px] font-mono text-[var(--text-muted)] border-r border-[var(--divider)] bg-[var(--bg-fill-hover)]/40 shrink-0 select-none whitespace-nowrap">
              {host}/
            </span>
            <input
              id={`public-slug-input-${kind}`}
              aria-label="Public link slug"
              value={draft}
              maxLength={48}
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              placeholder={kind === 'book' ? 'your-name' : 'your-quote'}
              onChange={(e) => {
                const next = normalizeSlugInput(e.target.value);
                setSavedNotice(null);
                setDraftOverrides((prev) => ({ ...prev, [kind]: next }));
              }}
              className="flex-1 min-w-0 bg-transparent px-3 py-2.5 text-[13.5px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/70 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {draft !== currentSaved && (
              <button
                type="button"
                onClick={handleReset}
                className="glass-btn inline-flex items-center justify-center gap-1.5 rounded-full h-10 px-3.5 text-[13px] font-medium cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset
              </button>
            )}
            <button
              type="submit"
              disabled={!available || saving || isUnchanged || Boolean(formatError)}
              className="primary-glass-btn flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-full h-10 px-5 text-[13px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving…
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" /> Save link
                </>
              )}
            </button>
          </div>
        </div>

        <p role="status" className={`flex items-center gap-1.5 text-[12.5px] font-medium min-h-[18px] ${statusColorClass}`}>
          {statusTone === 'checking' && <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />}
          {(statusTone === 'available' || statusTone === 'saved' || statusTone === 'current') && (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          )}
          {statusTone === 'error' && <AlertCircle className="h-3.5 w-3.5 shrink-0" />}
          <span className="truncate">{statusMessage}</span>
        </p>
      </form>

      {/* Quick overview of both links */}
      <div className="pt-4 border-t border-[var(--divider)] space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {(
            [
              { k: 'book' as const, label: 'Booking link', Icon: CalendarCheck },
              { k: 'quote' as const, label: 'Quote funnel link', Icon: Sparkles },
            ] as const
          ).map(({ k, label, Icon }) => {
            const url = getActiveUrl(k);
            const selected = kind === k;
            const copied = copiedKey === `row-${k}`;
            return (
              <div
                key={k}
                className={`rounded-[12px] border p-3 flex items-center justify-between gap-2.5 transition-colors ${
                  selected
                    ? 'bg-[var(--accent-soft)]/50 border-[var(--accent)]/25'
                    : 'bg-[var(--bg-fill)]/70 border-[var(--divider)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setKind(k);
                    setSavedNotice(null);
                  }}
                  className="min-w-0 flex-1 text-left flex items-center gap-2.5 cursor-pointer"
                >
                  <Icon className="h-4 w-4 text-[var(--text-secondary)] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[12px] font-semibold text-[var(--text-primary)]">{label}</p>
                    <p className="text-[11.5px] font-mono text-[var(--text-muted)] truncate" title={url}>
                      /{savedSlugs[k] || (agentId ? `${k}/${agentId}` : k)}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy(`row-${k}`, label, url)}
                  className="glass-btn w-8 h-8 rounded-full inline-flex items-center justify-center shrink-0 cursor-pointer"
                  aria-label={`Copy ${label}`}
                  title={`Copy ${label}`}
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            );
          })}
        </div>

        <p className="flex items-start gap-2 text-[12px] text-[var(--text-muted)] leading-relaxed">
          <ArrowRightLeft className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          <span>
            Previous custom links automatically redirect (301) to your latest link so shared emails and texts never break.
          </span>
        </p>
      </div>
    </div>
  );

  if (variant === 'embedded') return content;

  return <GlassCard className="p-5 sm:p-6">{content}</GlassCard>;
}
