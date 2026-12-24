import React, { useRef, useState } from 'react';
import {
  Award,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Crown,
  Download,
  Edit3,
  Globe,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { US_STATES } from '../data/carriers';
import { getBonusProgress, getCurrentRank, getNextRank } from '../data/compensationData';
import { CARRIER_DIRECTORY } from '../data/portals';
import { CARRIER_APPROVAL_TIMELINES } from '../data/onboardingSteps';
import type { TeamMember } from '../types';
import { formatCurrency } from '../utils/storage';
import { downloadAgentPassportImage } from '../utils/passportImage';
import { GlassCard } from './GlassUI';

function resizeImageToDataUrl(file: File, maxSize = 280): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas unavailable'));
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function AgentPassportCard({
  user,
  writingAP,
  issuedPaidAP,
  writtenCount,
  issuedCount,
  onSavePassport,
  onOpenRankings,
  onOpenPayments,
  onOpenCarriers,
  onToast,
}: {
  user: TeamMember;
  writingAP: number;
  issuedPaidAP: number;
  writtenCount: number;
  issuedCount: number;
  onSavePassport: (payload: {
    npn?: string;
    licenseState?: string;
    writingNumbers?: Record<string, string>;
    avatarData?: string;
  }) => Promise<void> | void;
  onOpenRankings?: () => void;
  onOpenPayments?: () => void;
  onOpenCarriers?: () => void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [editing, setEditing] = useState(false);
  const [showNumbers, setShowNumbers] = useState(false);
  const [npn, setNpn] = useState(user.npn || '');
  const [licenseState, setLicenseState] = useState(user.licenseState || 'MD');
  const [writingNumbers, setWritingNumbers] = useState<Record<string, string>>(user.writingNumbers || {});
  const [avatarDraft, setAvatarDraft] = useState(user.avatarData || '');
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [downloadingCard, setDownloadingCard] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleDownloadCard = async () => {
    setDownloadingCard(true);
    try {
      await downloadAgentPassportImage(user);
      onToast('Card Downloaded', 'Customer-safe passport image saved as PNG.', 'success');
    } catch (err) {
      onToast('Download Failed', err instanceof Error ? err.message : 'Unable to generate image.', 'danger');
    } finally {
      setDownloadingCard(false);
    }
  };

  const initials = (user.name || 'AG')
    .trim()
    .split(/\s+/)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('')
    .slice(0, 2);

  const copyText = async (key: string, label: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1400);
      onToast(`Copied ${label}`, value, 'success');
    } catch {
      onToast('Copy unavailable', value, 'warning');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file, 280);
      if (editing) {
        setAvatarDraft(dataUrl);
      } else {
        await onSavePassport({ avatarData: dataUrl });
        onToast('Photo Updated', 'Saved to your Agent Passport.', 'success');
      }
    } catch (err) {
      onToast('Upload Failed', err instanceof Error ? err.message : 'Choose a valid JPG/PNG image.', 'danger');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const openEdit = () => {
    setNpn(user.npn || '');
    setLicenseState(user.licenseState || 'MD');
    setWritingNumbers(user.writingNumbers || {});
    setAvatarDraft(user.avatarData || '');
    setEditing(true);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSavePassport({
        npn: npn.trim(),
        licenseState,
        writingNumbers,
        avatarData: avatarDraft,
      });
      setEditing(false);
      onToast('Passport Saved', 'Your NIPR & carrier agent numbers are updated.', 'success');
    } finally {
      setSaving(false);
    }
  };

  // Only show carriers marked Approved inside the user's Passport profile!
  const approvedNums = CARRIER_DIRECTORY.filter((c) => Boolean(user.carrierConfig?.[c.key]?.approved)).map((c) => ({
    ...c,
    value: user.writingNumbers?.[c.key] || '',
  }));
  const approvedCount = approvedNums.length;

  const mrzName = (user.name || 'AGENT').toUpperCase().replace(/[^A-Z ]/g, '').replace(/\s+/g, '<');

  const compLevel = Math.max(80, Math.min(145, user.compLevel || 80));
  const currentRank = getCurrentRank(compLevel);
  const nextRank = getNextRank(compLevel);
  const nextTargetIP = nextRank?.producerIP || nextRank?.builderIP || 0;
  const rankProgressPct = nextRank
    ? Math.max(0, Math.min(100, (issuedPaidAP / Math.max(1, nextTargetIP)) * 100))
    : 100;
  const remainingForNextRank = nextRank ? Math.max(0, nextTargetIP - issuedPaidAP) : 0;
  const careerScalePct = Math.max(4, Math.min(100, ((compLevel - 80) / (145 - 80)) * 100));
  const bonusInfo = getBonusProgress(issuedPaidAP);

  return (
    <>
      <GlassCard variant="strong" className="p-5 sm:p-6 md:p-7 relative overflow-hidden flex flex-col gap-4 sm:gap-5">
        {/* Subtle ambient refraction glow — no busy dot grid */}
        <div
          className="absolute -top-28 -right-24 w-72 h-72 rounded-full pointer-events-none opacity-22 dark:opacity-[0.18] blur-3xl bg-[#0a84ff]"
          aria-hidden="true"
        />
        <div
          className="absolute -bottom-28 -left-20 w-64 h-64 rounded-full pointer-events-none opacity-15 dark:opacity-[0.12] blur-3xl bg-emerald-400"
          aria-hidden="true"
        />

        {/* Top Bar — centered on mobile, split on desktop */}
        <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between items-center gap-3">
          <div className="flex items-center gap-2">
            <Globe className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.22em] text-[var(--text-muted)]">
              Agent Passport · Producer ID
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowNumbers((v) => !v)}
              className="glass-btn rounded-full px-3 py-1.5 text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Shield className="w-3 h-3 text-[var(--accent)]" />
              Approved ({approvedCount})
              {showNumbers ? (
                <ChevronUp className="w-3 h-3 opacity-60" />
              ) : (
                <ChevronDown className="w-3 h-3 opacity-60" />
              )}
            </button>
            <button
              type="button"
              onClick={handleDownloadCard}
              disabled={downloadingCard}
              className="glass-btn rounded-full px-3 py-1.5 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              title="Download customer-safe agent passport card (hides private numbers)"
            >
              <Download className="w-3 h-3 text-emerald-500" />
              {downloadingCard ? 'Saving…' : 'Card'}
            </button>
            <button
              type="button"
              onClick={openEdit}
              className="glass-btn rounded-full px-3 py-1.5 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Edit3 className="w-3 h-3" /> Edit
            </button>
          </div>
        </div>

        {/* Identity Row — larger, centered centerpiece on mobile */}
        <div className="relative flex flex-col sm:flex-row items-center text-center sm:text-left gap-5 sm:gap-6">
          <div className="relative shrink-0 w-fit">
            <div className="w-[120px] h-[142px] sm:w-[92px] sm:h-[110px] md:w-[98px] md:h-[116px] rounded-[28px] sm:rounded-[22px] overflow-hidden ring-2 ring-white/30 dark:ring-white/18 shadow-[0_18px_42px_rgba(0,0,0,0.42)] bg-gradient-to-br from-[#0a84ff]/25 to-slate-900/50 flex items-center justify-center">
              {user.avatarData ? (
                <img
                  src={user.avatarData}
                  alt={user.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-4xl sm:text-3xl font-bold tracking-tight text-[var(--accent)]">
                  {initials}
                </span>
              )}
            </div>
            {!user.avatarData ? (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="absolute -bottom-1.5 -right-1.5 w-8 h-8 sm:w-7 sm:h-7 rounded-full primary-glass-btn flex items-center justify-center cursor-pointer shadow-md"
                title="Upload passport photo"
                aria-label="Upload passport photo"
              >
                <Camera className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
            ) : null}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileChange}
            />
          </div>

          <div className="min-w-0 flex-1 flex flex-col items-center sm:items-start gap-3">
            <div>
              <p className="text-[13.5px] sm:text-[13px] font-medium text-[var(--text-muted)]">
                Welcome back, {user.name.split(' ')[0] || 'Agent'}
              </p>
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mt-1">
                <h1 className="text-[28px] sm:text-[30px] md:text-[32px] font-bold tracking-tight leading-tight">
                  {user.name}
                </h1>
              </div>

              {/* Refined Translucent Role & Ranking Pills */}
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 mt-2">
                {user.isLeader || user.role === 'owner' || user.role === 'leader' ? (
                  <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] bg-amber-400/12 border border-amber-400/35 text-amber-700 dark:text-amber-300 backdrop-blur-md">
                    <Crown className="w-3 h-3" /> Leader
                  </span>
                ) : null}
                {user.isAdmin ? (
                  <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] bg-black/[0.06] dark:bg-white/[0.08] border border-black/15 dark:border-white/20 text-[var(--text-primary)] backdrop-blur-md">
                    <ShieldCheck className="w-3 h-3 text-[var(--accent)]" /> Admin
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={onOpenRankings}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10.5px] font-semibold tracking-wide bg-gradient-to-r from-[#0a84ff]/16 to-emerald-500/12 border border-[#0a84ff]/35 dark:border-[#0a84ff]/40 text-[var(--text-primary)] backdrop-blur-md hover:border-[#0a84ff]/65 hover:scale-[1.02] transition-all cursor-pointer tabular-nums"
                  title="Set by upline · Tap to view full Ranking & Compensation Guide"
                >
                  <Award className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                  <span className="font-bold text-[var(--accent)]">{compLevel}%</span>
                  <span className="opacity-35">•</span>
                  <span className="text-[var(--text-secondary)]">{currentRank.title}</span>
                </button>
                {bonusInfo.unlocked ? (
                  <button
                    type="button"
                    onClick={onOpenPayments}
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.1em] bg-emerald-500/14 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 backdrop-blur-md hover:bg-emerald-500/22 transition-colors cursor-pointer tabular-nums"
                    title="View unlocked bonus inside Payments"
                  >
                    <Sparkles className="w-3 h-3" /> {formatCurrency(bonusInfo.unlocked.bonus)} Bonus
                  </button>
                ) : null}
              </div>
            </div>

            {/* Clean inline metadata row (centered on mobile, transparent) */}
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-6 gap-y-2 text-[13.5px]">
              <button
                type="button"
                onClick={() => (user.npn ? copyText('npn', 'NPN', user.npn) : openEdit())}
                className="inline-flex items-center gap-1.5 hover:text-[var(--accent)] transition-colors cursor-pointer"
              >
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  NPN
                </span>
                <span className="font-semibold tabular-nums">
                  {user.npn || 'Add'}
                </span>
                {user.npn ? (
                  copiedKey === 'npn' ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <ClipboardCopy className="w-3 h-3 opacity-45" />
                  )
                ) : null}
              </button>

              <div className="inline-flex items-center gap-1.5">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  State
                </span>
                <span className="font-semibold">{user.licenseState || '—'}</span>
              </div>

              <button
                type="button"
                onClick={() => copyText('invite', 'Invite Code', user.inviteCode)}
                className="inline-flex items-center gap-1.5 hover:opacity-80 transition-opacity cursor-pointer"
              >
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Code
                </span>
                <span className="font-semibold text-[var(--accent)] tracking-wide">
                  {user.inviteCode}
                </span>
                {copiedKey === 'invite' ? (
                  <Check className="w-3 h-3 text-emerald-500" />
                ) : (
                  <ClipboardCopy className="w-3 h-3 opacity-45 text-[var(--accent)]" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Striking Transparent Production Hero — Side-by-Side Left & Right on Mobile & Desktop */}
        <div className="relative grid grid-cols-2 border-t border-b border-[var(--divider)] py-4 sm:py-6 divide-x divide-[var(--divider)] bg-transparent">
          <div className="pr-3 sm:pr-8 flex flex-col items-center sm:items-start text-center sm:text-left gap-1">
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.14em] sm:tracking-[0.2em] text-[var(--text-muted)] flex items-center gap-1.5 sm:gap-2">
              <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-[var(--accent)] shadow-[0_0_10px_#0a84ff] shrink-0" />
              <span className="truncate">Current Writing</span>
            </p>
            <p className="text-[32px] sm:text-[50px] md:text-[56px] font-bold tracking-[-0.04em] leading-none tabular-nums text-[var(--text-primary)]">
              {formatCurrency(writingAP)}
            </p>
            <p className="text-[11.5px] sm:text-[13px] text-[var(--text-muted)] mt-0.5">
              {writtenCount} pending app{writtenCount === 1 ? '' : 's'}
            </p>
          </div>

          <div className="pl-3 sm:pl-8 flex flex-col items-center sm:items-start text-center sm:text-left gap-1">
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.14em] sm:tracking-[0.2em] text-[var(--text-muted)] flex items-center gap-1.5 sm:gap-2">
              <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-emerald-500 shadow-[0_0_10px_#10b981] shrink-0" />
              <span className="truncate">Issued Paid</span>
            </p>
            <p className="text-[32px] sm:text-[50px] md:text-[56px] font-bold tracking-[-0.04em] leading-none tabular-nums text-emerald-500 dark:text-emerald-400">
              {formatCurrency(issuedPaidAP)}
            </p>
            <p className="text-[11.5px] sm:text-[13px] text-[var(--text-muted)] mt-0.5">
              {issuedCount} issued polic{issuedCount === 1 ? 'y' : 'ies'}
            </p>
          </div>
        </div>

        {/* Transparent Commission Progression Bar (80% → 145% + Next Rank Goal) */}
        <div className="relative flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-transparent border border-[var(--divider)] text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-primary)] tabular-nums">
                {compLevel}% · {currentRank.title}
              </span>
              {nextRank ? (
                <span className="text-[var(--text-muted)] text-[11.5px]">
                  Next goal: <strong className="text-[var(--accent)] tabular-nums">{nextRank.level}%</strong>
                </span>
              ) : (
                <span className="text-emerald-500 text-[11.5px] font-semibold">Top Partner Tier</span>
              )}
            </div>
            <div className="flex items-center gap-3 text-[11.5px] font-semibold">
              {onOpenPayments ? (
                <button
                  type="button"
                  onClick={onOpenPayments}
                  className="text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  Payments &amp; Bonuses →
                </button>
              ) : null}
              {onOpenRankings ? (
                <button
                  type="button"
                  onClick={onOpenRankings}
                  className="text-[var(--accent)] hover:underline cursor-pointer"
                >
                  Ranking Guide →
                </button>
              ) : null}
            </div>
          </div>

          {/* 80% → Next Rank visual progress meter */}
          <div className="h-2.5 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden relative">
            <div
              className="h-full rounded-full transition-all duration-700 ease-out"
              style={{
                width: `${nextRank ? Math.max(4, rankProgressPct) : careerScalePct}%`,
                background: 'linear-gradient(90deg, #0a84ff 0%, #38bdf8 55%, #10b981 100%)',
                boxShadow: '0 0 12px rgba(10,132,255,0.45)',
              }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] tabular-nums">
            <span>Start: 80%</span>
            {nextRank ? (
              <span>
                {remainingForNextRank > 0
                  ? `${formatCurrency(remainingForNextRank)} more IP for ${nextRank.level}% (${nextRank.producerIP ? `${formatCurrency(nextRank.producerIP)} Personal` : `${formatCurrency(nextRank.builderIP || 0)} Team`} × 2 consec. mos)`
                  : `Target volume met! Hold 2 consecutive months for ${nextRank.level}%`}
              </span>
            ) : (
              <span>Max 145% contract reached</span>
            )}
            <span>Max: 145%</span>
          </div>
        </div>

        {/* Collapsible Approved Carriers Drawer (shows ONLY approved carriers!) */}
        {showNumbers ? (
          <div className="relative animate-in">
            <div className="flex items-center justify-between mb-2.5">
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Approved Carriers &amp; Writing Numbers ({approvedCount})
              </p>
              <button
                type="button"
                onClick={onOpenCarriers || openEdit}
                className="text-[11.5px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
              >
                Manage Carriers →
              </button>
            </div>
            {approvedNums.length === 0 ? (
              <div className="glass-subtle rounded-2xl p-4 text-center flex flex-col items-center gap-2">
                <p className="text-[12px] text-[var(--text-secondary)]">
                  No approved carriers checked off yet. Check off your contracted carriers on the Carriers tab so they appear here.
                </p>
                <button
                  type="button"
                  onClick={onOpenCarriers || openEdit}
                  className="primary-glass-btn rounded-full px-4 py-1.5 text-[11.5px] font-semibold cursor-pointer"
                >
                  Choose Approved Carriers →
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {approvedNums.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() =>
                      c.value ? copyText(`wn-${c.key}`, `${c.name} Agent #`, c.value) : (onOpenCarriers ? onOpenCarriers() : openEdit())
                    }
                    className="glass-subtle rounded-xl px-3 py-2 text-left hover:border-[var(--accent)]/40 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-bold text-[var(--text-muted)] truncate">
                        {c.name}
                      </span>
                      {c.value ? (
                        copiedKey === `wn-${c.key}` ? (
                          <Check className="w-2.5 h-2.5 text-emerald-500 shrink-0" />
                        ) : (
                          <ClipboardCopy className="w-2.5 h-2.5 opacity-45 shrink-0" />
                        )
                      ) : null}
                    </div>
                    <p
                      className={`text-[12px] font-bold truncate mt-0.5 tabular-nums ${
                        c.value ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]/60 font-medium'
                      }`}
                    >
                      {c.value || 'Add writing #'}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {/* Minimal Transparent MRZ Footer */}
        <p className="relative font-mono text-[9.5px] tracking-[0.18em] text-[var(--text-muted)]/55 truncate -mt-2 text-center sm:text-left">
          P&lt;USA{mrzName}&lt;&lt;&lt;&lt;NPN{user.npn || '00000000'}&lt;&lt;{user.licenseState || 'US'}&lt;&lt;IAGENT
        </p>
      </GlassCard>

      {/* Edit Passport Modal */}
      {editing ? (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setEditing(false)} />
          <form
            onSubmit={saveEdit}
            className="relative z-10 w-full max-w-[540px] glass-elevated rounded-[28px] p-6 max-h-[90vh] overflow-y-auto flex flex-col gap-4 animate-in"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold">Edit Agent Passport</h3>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Keep your photo, NIPR/NPN, and all carrier agent numbers in one place.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="glass-btn rounded-full p-2 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Avatar uploader inside modal */}
            <div className="glass-subtle rounded-2xl p-3.5 flex items-center gap-4">
              <div className="w-16 h-20 rounded-xl overflow-hidden border border-[var(--accent)]/40 bg-[var(--accent-soft)] flex items-center justify-center shrink-0">
                {avatarDraft ? (
                  <img src={avatarDraft} alt="Preview" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-lg font-bold text-[var(--accent)]">{initials}</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" /> {avatarDraft ? 'Change Photo' : 'Upload Photo'}
                </button>
                {avatarDraft ? (
                  <button
                    type="button"
                    onClick={() => setAvatarDraft('')}
                    className="rounded-full px-3 py-1.5 text-[12px] font-semibold text-rose-500 inline-flex items-center gap-1 cursor-pointer hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  NIPR / NPN Number
                </label>
                <input
                  className="glass-input"
                  value={npn}
                  onChange={(e) => setNpn(e.target.value)}
                  placeholder="e.g., 21994812"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Resident License State
                </label>
                <select
                  className="glass-input"
                  value={licenseState}
                  onChange={(e) => setLicenseState(e.target.value)}
                >
                  {US_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-[11px] font-bold uppercase text-[var(--text-muted)]">
                Carrier Writing / Agent Numbers
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {CARRIER_APPROVAL_TIMELINES.map((c) => (
                  <div key={c.key}>
                    <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                      {c.name}
                    </label>
                    <input
                      className="glass-input !py-2 !text-[13px]"
                      placeholder="Agent ID / Writing #"
                      value={writingNumbers[c.key] || ''}
                      onChange={(e) =>
                        setWritingNumbers((prev) => ({ ...prev, [c.key]: e.target.value }))
                      }
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="glass-btn rounded-full px-4 py-2 text-[13px] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="primary-glass-btn rounded-full px-5 py-2 text-[13px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Passport'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}
