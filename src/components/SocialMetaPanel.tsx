import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  History,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unplug,
} from 'lucide-react';
import { GlassCard } from './GlassUI';

export type StudioItemRef = {
  id: string;
  kind: string;
  title: string;
  data: Record<string, unknown>;
  scheduled_at: string | null;
  status?: string;
  compliance: Record<string, unknown>;
};

type NetworkProvider = 'facebook_page' | 'instagram_business';

type ConnectedAccount = {
  id: string;
  provider: NetworkProvider;
  externalAccountId: string;
  parentPageId: string | null;
  displayName: string;
  username: string | null;
  profilePictureUrl: string | null;
  status: 'active' | 'expired' | 'revoked' | 'error';
  grantedScopes: string[];
  tokenExpiresAt: string | null;
  hasToken: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
};

type MetaStatus = {
  provider: 'meta';
  graphVersion: string;
  oauthConfigured: boolean;
  encryptionConfigured: boolean;
  hasApprovedScopes: boolean;
  approvedScopes: string[];
  publishingFlagEnabled: boolean;
  publishingEnabled: boolean;
  capabilities: Record<
    NetworkProvider,
    { publish: boolean; insights: boolean; publishScope: string; insightsScope: string }
  >;
  missingConfig: string[];
  requiredEnvVars: string[];
  accounts: ConnectedAccount[];
  jobCounts: { total: number; published: number; rate_limited: number; failed: number };
};

type PostMetrics = {
  source?: string;
  status?: string;
  reach?: number | null;
  impressions?: number | null;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
  saves?: number | null;
  unavailable?: string[];
  insightsScopeMissing?: string;
};

type PublishJob = {
  id: string;
  itemId: string | null;
  accountId: string | null;
  provider: NetworkProvider;
  networkLabel: string;
  status: string;
  caption: string;
  mediaUrl: string | null;
  providerPostId: string | null;
  providerPermalink: string | null;
  attempts: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  publishedAt: string | null;
  lastReconciledAt: string | null;
  metrics: PostMetrics | null;
  metricsSyncedAt: string | null;
  createdAt: string | null;
};

type AuditEvent = {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
};

type PreviewValidation = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  stats: {
    captionLength: number;
    maxCaptionChars?: number;
    hashtagCount: number;
    maxHashtags?: number;
    hasMedia: boolean;
    recommendedAspect?: string;
  };
};

function fmtTime(iso: string | null | undefined) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

function fmtMetric(val: number | null | undefined) {
  return typeof val === 'number' ? val.toLocaleString('en-US') : 'Unavailable';
}

export function SocialMetaPanel({
  brandName,
  agentName,
  selectedItem,
  onClearSelectedItem,
}: {
  brandName: string;
  agentName: string;
  selectedItem: StudioItemRef | null;
  onClearSelectedItem: () => void;
}) {
  const [status, setStatus] = useState<MetaStatus | null>(null);
  const [posts, setPosts] = useState<PublishJob[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');

  const [previewNetwork, setPreviewNetwork] = useState<NetworkProvider>('facebook_page');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [previewCaption, setPreviewCaption] = useState('');
  const [previewMediaUrl, setPreviewMediaUrl] = useState('');
  const [previewResult, setPreviewResult] = useState<PreviewValidation | null>(null);
  const [confirmOwner, setConfirmOwner] = useState(false);
  const [confirmCompliance, setConfirmCompliance] = useState(false);
  const [postFilter, setPostFilter] = useState('');
  const [revokeConfirmId, setRevokeConfirmId] = useState('');

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [sRes, pRes, aRes] = await Promise.all([
        fetch('/api/social-meta/status', { credentials: 'include' }),
        fetch(
          `/api/social-meta/posts${postFilter ? `?status=${encodeURIComponent(postFilter)}` : ''}`,
          { credentials: 'include' }
        ),
        fetch('/api/social-meta/audit', { credentials: 'include' }),
      ]);
      if (!sRes.ok) throw new Error('Could not load Meta integration status.');
      const sData = (await sRes.json()) as MetaStatus;
      setStatus(sData);
      if (pRes.ok) {
        const pData = await pRes.json();
        setPosts(Array.isArray(pData.posts) ? pData.posts : []);
      }
      if (aRes.ok) {
        const aData = await aRes.json();
        setAuditEvents(Array.isArray(aData.events) ? aData.events : []);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [postFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!selectedItem) return;
    setPreviewCaption(String(selectedItem.data?.body || selectedItem.title || ''));
    setPreviewMediaUrl(String(selectedItem.data?.mediaUrl || ''));
    const net = String(selectedItem.data?.network || '');
    if (net === 'facebook_page' || net === 'instagram_business') {
      setPreviewNetwork(net);
    }
    setPreviewResult(null);
    setConfirmOwner(false);
    setConfirmCompliance(false);
    setNotice(`Loaded “${selectedItem.title || 'Untitled'}” into the network preview.`);
  }, [selectedItem]);

  const matchingAccounts = useMemo(
    () => (status?.accounts || []).filter((a) => a.provider === previewNetwork && a.status === 'active'),
    [status?.accounts, previewNetwork]
  );

  const networkPublishingEnabled = Boolean(status?.capabilities?.[previewNetwork]?.publish);
  const hashtagCount = (previewCaption.match(/#[a-zA-Z0-9_]+/g) || []).length;
  const maxChars = previewNetwork === 'instagram_business' ? 2200 : 63206;

  async function beginOAuth() {
    setError('');
    setNotice('');
    setBusyId('oauth');
    try {
      const r = await fetch('/api/social-meta/oauth/begin', {
        method: 'POST',
        credentials: 'include',
      });
      const d = await r.json();
      if (!r.ok || !d.url) {
        throw new Error(d.error || 'Could not start Meta authorization.');
      }
      window.location.assign(d.url);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId('');
    }
  }

  async function refreshAccount(id: string) {
    setBusyId(id);
    setError('');
    try {
      const r = await fetch(`/api/social-meta/accounts/${encodeURIComponent(id)}/refresh-status`, {
        method: 'POST',
        credentials: 'include',
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not refresh account status.');
      setNotice('Account status refreshed.');
      await loadAll();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId('');
    }
  }

  async function revokeAccount(id: string) {
    setBusyId(id);
    setError('');
    try {
      const r = await fetch(`/api/social-meta/accounts/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
        credentials: 'include',
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not revoke account.');
      setRevokeConfirmId('');
      setNotice('Account token cleared and connection revoked.');
      await loadAll();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId('');
    }
  }

  async function deleteAccount(id: string) {
    setBusyId(id);
    setError('');
    try {
      const r = await fetch(`/api/social-meta/accounts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!r.ok) throw new Error('Could not remove account.');
      setNotice('Account removed.');
      await loadAll();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId('');
    }
  }

  async function runPreviewCheck() {
    setBusyId('preview');
    setError('');
    try {
      const r = await fetch('/api/social-meta/preview', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: previewNetwork,
          itemId: selectedItem?.id || undefined,
          caption: previewCaption,
          mediaUrl: previewMediaUrl,
          compliance: selectedItem?.compliance || { approved: confirmCompliance },
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not validate preview.');
      setPreviewResult(d.validation);
      setNotice(d.validation?.ok ? 'Network check passed.' : 'Review validation issues before publishing.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId('');
    }
  }

  async function submitControlledPublish() {
    if (!networkPublishingEnabled) return;
    setBusyId('publish');
    setError('');
    setNotice('');
    try {
      const r = await fetch('/api/social-meta/publish', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: previewNetwork,
          accountId: selectedAccountId,
          itemId: selectedItem?.id || undefined,
          caption: previewCaption,
          mediaUrl: previewMediaUrl || undefined,
          confirmedByOwner: confirmOwner,
          complianceAcknowledged: confirmCompliance,
          idempotencyKey: `ui-${selectedItem?.id || 'manual'}-${previewNetwork}-${Date.now()}`,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Publish request was rejected.');
      setNotice('Post published and recorded in history.');
      setConfirmOwner(false);
      await loadAll();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId('');
    }
  }

  async function reconcilePost(id: string) {
    setBusyId(id);
    setError('');
    try {
      const r = await fetch(`/api/social-meta/posts/${encodeURIComponent(id)}/reconcile`, {
        method: 'POST',
        credentials: 'include',
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not reconcile post.');
      setNotice(d.reconciled ? 'Post status and available metrics updated.' : `Not reconciled (${d.reason || 'unavailable'}).`);
      await loadAll();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId('');
    }
  }

  return (
    <GlassCard className="p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.14em] text-[var(--accent)] flex items-center gap-1.5">
            <ShieldCheck size={14} />
            Phase 2 · Meta connector
          </p>
          <h2 className="text-lg font-bold mt-1">Facebook Pages &amp; Instagram professional</h2>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Official OAuth with AES-256-GCM encrypted token storage, per-network preview, owner confirmation, rate-limit handling, and honest metrics.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold border ${
              status?.publishingEnabled
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-400'
            }`}
          >
            <Lock size={12} />
            {status?.publishingEnabled ? 'Publishing enabled' : 'Publishing is OFF'}
          </span>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="glass-btn rounded-xl px-3 py-1.5 text-xs flex items-center gap-1.5"
          >
            <RefreshCw size={12} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-400 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-[var(--accent)] rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-3 py-2">
          {notice}
        </p>
      )}

      {/* Connection status */}
      <div className="rounded-2xl border border-[var(--divider)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-sm font-semibold">
              Meta app status:{' '}
              <span className={status?.oauthConfigured ? 'text-emerald-400' : 'text-[var(--text-muted)]'}>
                {loading ? 'Checking…' : status?.oauthConfigured ? 'OAuth configured' : 'Awaiting owner setup'}
              </span>
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Graph API {status?.graphVersion || 'v22.0'} · Encryption:{' '}
              {status?.encryptionConfigured ? 'configured' : 'missing SOCIAL_TOKEN_ENCRYPTION_KEY'} · Approved scopes:{' '}
              {status?.approvedScopes?.length ? status.approvedScopes.join(', ') : 'none yet'}
            </p>
          </div>
          <button
            type="button"
            disabled={!status?.oauthConfigured || !status?.hasApprovedScopes || busyId === 'oauth'}
            onClick={() => void beginOAuth()}
            className="primary-glass-btn rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-40"
          >
            Connect Facebook &amp; Instagram
          </button>
        </div>

        {status && (status.missingConfig.length > 0 || !status.hasApprovedScopes) && (
          <div className="rounded-xl bg-[var(--glass-bg-strong)] border border-[var(--divider)] p-3 text-xs space-y-1">
            <p className="font-semibold flex items-center gap-1.5">
              <AlertTriangle size={13} className="text-amber-400" />
              Owner setup required before connecting live accounts
            </p>
            {status.missingConfig.length > 0 && (
              <p className="text-[var(--text-muted)]">
                Missing server environment variables: <code className="text-[var(--text-secondary)]">{status.missingConfig.join(', ')}</code>
              </p>
            )}
            {!status.hasApprovedScopes && (
              <p className="text-[var(--text-muted)]">
                Set <code className="text-[var(--text-secondary)]">META_APPROVED_SCOPES</code> to only scopes approved in Meta App Review. Unapproved scopes are never requested.
              </p>
            )}
            {!status.publishingFlagEnabled && (
              <p className="text-[var(--text-muted)]">
                Publishing stays off until <code className="text-[var(--text-secondary)]">SOCIAL_META_PUBLISHING_ENABLED=true</code> is explicitly enabled.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Connected accounts */}
      <div className="space-y-2">
        <h3 className="text-sm font-bold">Connected accounts</h3>
        {!status?.accounts?.length ? (
          <p className="text-xs text-[var(--text-muted)] rounded-xl border border-dashed border-[var(--divider)] p-4">
            No Facebook Pages or Instagram professional accounts connected yet. Tokens are encrypted at rest and never exposed in the browser or to other users.
          </p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-3">
            {status.accounts.map((acc) => (
              <div key={acc.id} className="rounded-xl border border-[var(--divider)] p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm truncate">{acc.displayName || acc.externalAccountId}</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {acc.provider === 'instagram_business' ? 'Instagram professional' : 'Facebook Page'}
                      {acc.username ? ` · @${acc.username}` : ''}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${
                      acc.status === 'active'
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : acc.status === 'revoked'
                        ? 'bg-zinc-500/20 text-[var(--text-muted)]'
                        : 'bg-amber-500/15 text-amber-400'
                    }`}
                  >
                    {acc.status}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Scopes: {acc.grantedScopes.length ? acc.grantedScopes.join(', ') : 'none'} · Checked: {fmtTime(acc.lastSyncAt)}
                </p>
                {acc.lastError && <p className="text-[11px] text-amber-400">{acc.lastError}</p>}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busyId === acc.id}
                    onClick={() => void refreshAccount(acc.id)}
                    className="glass-btn rounded-lg px-2.5 py-1 text-xs flex items-center gap-1"
                  >
                    <RefreshCw size={11} />
                    Check status
                  </button>
                  {acc.status !== 'revoked' && (
                    revokeConfirmId === acc.id ? (
                      <>
                        <button
                          type="button"
                          disabled={busyId === acc.id}
                          onClick={() => void revokeAccount(acc.id)}
                          className="rounded-lg px-2.5 py-1 text-xs bg-amber-500/20 text-amber-300 border border-amber-500/40"
                        >
                          Confirm revoke
                        </button>
                        <button
                          type="button"
                          onClick={() => setRevokeConfirmId('')}
                          className="text-xs text-[var(--text-muted)] px-1"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRevokeConfirmId(acc.id)}
                        className="glass-btn rounded-lg px-2.5 py-1 text-xs flex items-center gap-1"
                      >
                        <Unplug size={11} />
                        Revoke
                      </button>
                    )
                  )}
                  <button
                    type="button"
                    disabled={busyId === acc.id}
                    onClick={() => void deleteAccount(acc.id)}
                    className="text-xs text-red-400 hover:underline flex items-center gap-1 ml-auto"
                  >
                    <Trash2 size={11} />
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Per-network preview & controlled publish */}
      <div className="rounded-2xl border border-[var(--divider)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold">Per-network preview &amp; publish check</h3>
            {selectedItem && (
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Linked item: <b>{selectedItem.title || 'Untitled'}</b>{' '}
                <button type="button" onClick={onClearSelectedItem} className="text-[var(--accent)] ml-1 underline">
                  Clear
                </button>
              </p>
            )}
          </div>
          <div className="flex rounded-xl border border-[var(--divider)] overflow-hidden text-xs">
            {(
              [
                ['facebook_page', 'Facebook Page'],
                ['instagram_business', 'Instagram'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={previewNetwork === id}
                onClick={() => {
                  setPreviewNetwork(id);
                  setPreviewResult(null);
                  setSelectedAccountId('');
                }}
                className={`px-3 py-1.5 font-semibold transition-colors ${
                  previewNetwork === id
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
          <div className="space-y-3">
            <label className="block text-xs font-semibold">
              Caption / post copy ({previewCaption.length}/{maxChars.toLocaleString('en-US')} chars · {hashtagCount}/30 hashtags)
              <textarea
                className="glass-input mt-1"
                rows={4}
                value={previewCaption}
                onChange={(e) => {
                  setPreviewCaption(e.target.value);
                  setPreviewResult(null);
                }}
                placeholder="Write or load a saved draft to preview how it renders on this network."
              />
            </label>
            <label className="block text-xs font-semibold">
              HTTPS media URL {previewNetwork === 'instagram_business' ? '(required for Instagram feed)' : '(optional for Facebook Page)'}
              <input
                type="url"
                className="glass-input mt-1"
                value={previewMediaUrl}
                onChange={(e) => {
                  setPreviewMediaUrl(e.target.value);
                  setPreviewResult(null);
                }}
                placeholder="https://example.com/flyer.png"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyId === 'preview'}
                onClick={() => void runPreviewCheck()}
                className="glass-btn rounded-xl px-3 py-1.5 text-xs font-semibold"
              >
                Run network check
              </button>
              <button
                type="button"
                disabled={!previewCaption.trim()}
                onClick={() =>
                  navigator.clipboard
                    .writeText(previewCaption)
                    .then(() => setNotice('Preview caption copied for manual posting.'))
                    .catch(() => setError('Could not access clipboard.'))
                }
                className="glass-btn rounded-xl px-3 py-1.5 text-xs flex items-center gap-1 disabled:opacity-40"
              >
                <Copy size={12} />
                Copy caption
              </button>
            </div>

            {previewResult && (
              <div className="rounded-xl border border-[var(--divider)] p-3 space-y-1.5 text-xs">
                <p className={`font-semibold flex items-center gap-1.5 ${previewResult.ok ? 'text-emerald-400' : 'text-red-400'}`}>
                  {previewResult.ok ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                  {previewResult.ok ? 'Network formatting checks passed' : 'Fix required issues before publishing'}
                </p>
                {previewResult.errors.map((e) => (
                  <p key={e} className="text-red-400">• {e}</p>
                ))}
                {previewResult.warnings.map((w) => (
                  <p key={w} className="text-amber-400">• {w}</p>
                ))}
              </div>
            )}

            {/* Controlled publish gate */}
            <div className="rounded-xl border border-[var(--divider)] p-3 space-y-2.5 bg-[var(--glass-bg-strong)]">
              <p className="text-xs font-bold flex items-center gap-1.5">
                <Lock size={12} />
                Owner publish confirmation
              </p>
              {matchingAccounts.length > 0 && (
                <label className="block text-xs">
                  Target account
                  <select
                    className="glass-input mt-1"
                    value={selectedAccountId}
                    onChange={(e) => setSelectedAccountId(e.target.value)}
                  >
                    <option value="">Select connected account…</option>
                    {matchingAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.displayName} {a.username ? `(@${a.username})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex items-start gap-2 text-xs">
                <input type="checkbox" checked={confirmOwner} onChange={(e) => setConfirmOwner(e.target.checked)} className="mt-0.5" />
                I own this account and explicitly authorize publishing this exact post.
              </label>
              <label className="flex items-start gap-2 text-xs">
                <input type="checkbox" checked={confirmCompliance} onChange={(e) => setConfirmCompliance(e.target.checked)} className="mt-0.5" />
                I completed compliance, state-law, and carrier/IMO pre-approval review.
              </label>
              <button
                type="button"
                disabled={
                  !networkPublishingEnabled ||
                  !selectedAccountId ||
                  !confirmOwner ||
                  !confirmCompliance ||
                  busyId === 'publish'
                }
                onClick={() => void submitControlledPublish()}
                className="primary-glass-btn rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-40"
              >
                {networkPublishingEnabled
                  ? `Publish to ${previewNetwork === 'instagram_business' ? 'Instagram' : 'Facebook Page'}`
                  : 'Publishing disabled (preview only)'}
              </button>
            </div>
          </div>

          {/* Network card mockup */}
          <div className="rounded-2xl border border-[var(--divider)] bg-[var(--glass-bg-strong)] overflow-hidden">
            <div className="px-3 py-2.5 flex items-center gap-2 border-b border-[var(--divider)]">
              <div className="w-8 h-8 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center text-xs font-bold">
                {(brandName || agentName || 'iA').trim().slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">{brandName || agentName}</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {previewNetwork === 'instagram_business' ? 'Instagram preview' : 'Facebook Page preview'}
                </p>
              </div>
            </div>
            {previewMediaUrl && /^https:\/\//i.test(previewMediaUrl) ? (
              <img
                src={previewMediaUrl}
                alt="Post media preview"
                className="w-full aspect-[4/5] object-cover bg-black/20"
              />
            ) : previewNetwork === 'instagram_business' ? (
              <div className="w-full aspect-square flex items-center justify-center text-xs text-[var(--text-muted)] bg-black/15 px-4 text-center">
                Instagram requires an HTTPS image URL (recommended 1080×1350).
              </div>
            ) : null}
            <div className="p-3 space-y-2">
              <p className="text-xs whitespace-pre-wrap break-words text-[var(--text-secondary)]">
                {previewCaption.trim() || 'Your post caption preview appears here.'}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Compliance: {selectedItem?.compliance?.approved || confirmCompliance ? 'Reviewed & acknowledged' : 'Needs review'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Published-post history & metrics */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold">Published-post history &amp; metrics</h3>
          <select
            aria-label="Filter post history by status"
            className="glass-input w-auto text-xs"
            value={postFilter}
            onChange={(e) => setPostFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="published">Published</option>
            <option value="rate_limited">Rate limited</option>
            <option value="failed">Failed</option>
            <option value="publishing">Publishing</option>
          </select>
        </div>
        {!posts.length ? (
          <p className="text-xs text-[var(--text-muted)] rounded-xl border border-dashed border-[var(--divider)] p-4">
            No publish attempts yet. Publishing remains off until Meta app setup and owner enablement are completed.
          </p>
        ) : (
          <div className="space-y-2">
            {posts.map((post) => (
              <div key={post.id} className="rounded-xl border border-[var(--divider)] p-3 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold">
                      {post.networkLabel} · <span className="capitalize">{post.status.replace('_', ' ')}</span>
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] line-clamp-2 mt-0.5">{post.caption || 'No caption'}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {post.providerPermalink && (
                      <a
                        href={post.providerPermalink}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-[var(--accent)] inline-flex items-center gap-1"
                      >
                        View <ExternalLink size={11} />
                      </a>
                    )}
                    <button
                      type="button"
                      disabled={busyId === post.id}
                      onClick={() => void reconcilePost(post.id)}
                      className="glass-btn rounded-lg px-2.5 py-1 text-xs flex items-center gap-1"
                    >
                      <RefreshCw size={11} />
                      Reconcile
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Attempts: {post.attempts}/{post.maxAttempts} · Published: {fmtTime(post.publishedAt)}
                  {post.nextRetryAt ? ` · Next retry: ${fmtTime(post.nextRetryAt)}` : ''}
                  {post.lastReconciledAt ? ` · Reconciled: ${fmtTime(post.lastReconciledAt)}` : ''}
                </p>
                {post.errorMessage && <p className="text-[11px] text-amber-400">{post.errorMessage}</p>}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-1 text-[11px]">
                  {(
                    [
                      ['Reach', post.metrics?.reach],
                      ['Impressions', post.metrics?.impressions],
                      ['Likes', post.metrics?.likes],
                      ['Comments', post.metrics?.comments],
                      ['Shares', post.metrics?.shares],
                      ['Saves', post.metrics?.saves],
                    ] as const
                  ).map(([label, val]) => (
                    <div key={label} className="rounded-lg bg-[var(--glass-bg-strong)] px-2 py-1.5">
                      <p className="text-[var(--text-muted)]">{label}</p>
                      <p className="font-semibold tabular-nums">{fmtMetric(val)}</p>
                    </div>
                  ))}
                </div>
                <p className="text-[10px] text-[var(--text-muted)]">
                  Source: Meta Graph API · Freshness: {post.metricsSyncedAt ? fmtTime(post.metricsSyncedAt) : 'Not synced'}
                  {post.metrics?.insightsScopeMissing ? ` · Needs scope: ${post.metrics.insightsScopeMissing}` : ''}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Audit history */}
      <details className="rounded-xl border border-[var(--divider)] p-3">
        <summary className="cursor-pointer text-xs font-semibold flex items-center gap-1.5">
          <History size={13} />
          Social activity &amp; audit trail ({auditEvents.length})
        </summary>
        {!auditEvents.length ? (
          <p className="text-xs text-[var(--text-muted)] mt-2">No audit events recorded yet.</p>
        ) : (
          <ul className="mt-2 space-y-1.5 text-xs text-[var(--text-secondary)]">
            {auditEvents.map((ev) => (
              <li key={ev.id} className="flex flex-wrap justify-between gap-2 border-b border-[var(--divider)]/60 pb-1">
                <span>
                  <b>{ev.action}</b> · {ev.entity_type}
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">{fmtTime(ev.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </details>
    </GlassCard>
  );
}
