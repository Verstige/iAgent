import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Download,
  Edit3,
  ExternalLink,
  Plus,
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
import { CarrierBadgeCrest, getCarrierBadgeAccent, getCarrierShortLabel } from './CarrierBadgeCrest';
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

function carrierMonogram(key: string, name: string): string {
  const known: Record<string, string> = {
    americo: 'AM',
    mutual_of_omaha: 'MO',
    transamerica: 'TA',
    corebridge: 'CB',
    american_amicable: 'AA',
    national_life: 'NL',
    aetna: 'AE',
    fg: 'FG',
    f_and_g: 'FG',
    ethos: 'ET',
    ladder: 'LL',
    athene: 'AT',
    chubb: 'CH',
    instabrain: 'IB',
  };
  if (known[key]) return known[key];
  const words = name.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'CA';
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
  const [revealedCarrier, setRevealedCarrier] = useState<string | null>(null);
  const [showAllSlots, setShowAllSlots] = useState(false);
  const [downloadingCard, setDownloadingCard] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleDownloadCard = async () => {
    setDownloadingCard(true);
    try {
      await downloadAgentPassportImage(user);
      onToast('Card downloaded', 'Customer-safe passport image saved as PNG.', 'success');
    } catch (err) {
      onToast('Download failed', err instanceof Error ? err.message : 'Unable to generate image.', 'danger');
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
        onToast('Photo updated', 'Saved to your producer profile.', 'success');
      }
    } catch (err) {
      onToast('Upload failed', err instanceof Error ? err.message : 'Choose a valid JPG or PNG image.', 'danger');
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
      onToast('Profile saved', 'Your NPN and carrier numbers are updated.', 'success');
    } finally {
      setSaving(false);
    }
  };

  const approvedNums = CARRIER_DIRECTORY.filter((c) => Boolean(user.carrierConfig?.[c.key]?.approved)).map((c) => ({
    ...c,
    value: user.writingNumbers?.[c.key] || '',
    contract: user.carrierConfig?.[c.key],
    monogram: carrierMonogram(c.key, c.name),
  }));
  const lockedCarriers = CARRIER_DIRECTORY.filter((c) => !user.carrierConfig?.[c.key]?.approved).map((c) => ({
    ...c,
    monogram: carrierMonogram(c.key, c.name),
  }));
  const approvedCount = approvedNums.length;
  const totalCatalogCount = CARRIER_DIRECTORY.length;
  const activeBadge = revealedCarrier ? approvedNums.find((c) => c.key === revealedCarrier) || null : null;

  const compLevel = Math.max(80, Math.min(145, user.compLevel || 80));
  const currentRank = getCurrentRank(compLevel);
  const nextRank = getNextRank(compLevel);
  const nextTargetIP = nextRank?.producerIP || nextRank?.builderIP || 0;
  const rankProgressPct = nextRank
    ? Math.max(0, Math.min(100, (issuedPaidAP / Math.max(1, nextTargetIP)) * 100))
    : 100;
  const remainingForNextRank = nextRank ? Math.max(0, nextTargetIP - issuedPaidAP) : 0;
  const bonusInfo = getBonusProgress(issuedPaidAP);

  return (
    <>
      <GlassCard variant="strong" className="p-5 sm:p-7 flex flex-col gap-6">
        {/* Passport identity and actions */}
        <div className="flex flex-col gap-4">
          <div className="flex justify-end gap-2">
            <button type="button" onClick={openEdit} className="glass-btn rounded-full px-3.5 h-10 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer">
              <Edit3 className="w-3.5 h-3.5" /> Edit
            </button>
            <button type="button" onClick={handleDownloadCard} disabled={downloadingCard} className="glass-btn rounded-full px-3.5 h-10 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50" title="Download customer-safe producer card">
              <Download className="w-3.5 h-3.5" /> {downloadingCard ? 'Saving…' : 'Save card'}
            </button>
          </div>
          <div className="flex items-start gap-4 min-w-0">
            <div className="relative shrink-0">
              <div className="w-[60px] h-[60px] sm:w-[68px] sm:h-[68px] rounded-[18px] overflow-hidden bg-[var(--bg-fill)] border border-[var(--glass-border-outer)] flex items-center justify-center">
                {user.avatarData ? <img src={user.avatarData} alt={user.name} className="w-full h-full object-cover" /> : <span className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">{initials}</span>}
              </div>
              {!user.avatarData && <button type="button" onClick={() => fileRef.current?.click()} className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center cursor-pointer shadow-[var(--shadow-sm)]" title="Upload profile photo" aria-label="Upload profile photo"><Camera className="w-3 h-3" /></button>}
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[19px] sm:text-[21px] font-semibold tracking-tight text-[var(--text-primary)]">{user.name}</h2>
                <button type="button" onClick={onOpenRankings} className="text-[12px] font-medium px-2.5 py-0.5 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] text-[var(--text-secondary)] cursor-pointer tabular-nums transition-colors" title="View ranking and compensation guide">{compLevel}% · {currentRank.title}</button>
                {bonusInfo.unlocked && <button type="button" onClick={onOpenPayments} className="text-[12px] font-medium px-2.5 py-0.5 rounded-full pill-ok cursor-pointer tabular-nums">{formatCurrency(bonusInfo.unlocked.bonus)} bonus</button>}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-[12.5px] text-[var(--text-muted)]">
                <button type="button" onClick={() => (user.npn ? copyText('npn', 'NPN', user.npn) : openEdit())} className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer transition-colors"><span>NPN</span><span className="font-medium text-[var(--text-secondary)] tabular-nums">{user.npn || 'Add'}</span>{user.npn && (copiedKey === 'npn' ? <Check className="w-3 h-3 text-[var(--status-ok)]" /> : <ClipboardCopy className="w-3 h-3 opacity-50" />)}</button>
                <span>State <span className="font-medium text-[var(--text-secondary)]">{user.licenseState || '—'}</span></span>
                <button type="button" onClick={() => copyText('invite', 'invite code', user.inviteCode)} className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer transition-colors"><span>Code</span><span className="font-medium text-[var(--text-secondary)]">{user.inviteCode}</span>{copiedKey === 'invite' ? <Check className="w-3 h-3 text-[var(--status-ok)]" /> : <ClipboardCopy className="w-3 h-3 opacity-50" />}</button>
              </div>
            </div>
          </div>

          {/* Sculpted Metallic Carrier Badge Case */}
          <div className="flex flex-col gap-2.5" aria-label="Carrier badge case">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                  Carrier badges
                </span>
                <span className="rounded-full border border-[var(--divider)] bg-[var(--bg-fill)] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[var(--text-secondary)]">
                  {approvedCount} / {totalCatalogCount}
                </span>
              </div>
              {lockedCarriers.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setShowAllSlots((v) => !v)}
                  className="text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                >
                  {showAllSlots ? 'Earned only' : `Show all ${totalCatalogCount}`}
                </button>
              ) : (
                <span className="text-[11px] font-medium text-[var(--status-ok)]">Complete</span>
              )}
            </div>

            <div className="rounded-[20px] border border-[var(--divider)] bg-[linear-gradient(180deg,rgba(255,255,255,0.03),rgba(0,0,0,0.45))] dark:bg-[linear-gradient(180deg,rgba(255,255,255,0.025),rgba(0,0,0,0.72))] p-3.5 sm:p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),inset_0_10px_24px_rgba(0,0,0,0.35)]">
              <div
                className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-7 gap-x-2 gap-y-3.5 items-start"
                role="list"
                aria-label="Approved carrier badges"
              >
                {approvedNums.map((carrier) => {
                  const isSelected = revealedCarrier === carrier.key;
                  const shortName = getCarrierShortLabel(carrier.key, carrier.name);
                  return (
                    <button
                      key={carrier.key}
                      type="button"
                      role="listitem"
                      aria-expanded={isSelected}
                      aria-label={`${carrier.name} approved badge — tap to ${isSelected ? 'hide' : 'reveal'} writing number`}
                      title={`${carrier.name} — tap to reveal`}
                      onClick={() => setRevealedCarrier(isSelected ? null : carrier.key)}
                      className={`group flex flex-col items-center gap-1.5 rounded-[14px] py-1.5 px-1 cursor-pointer transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        isSelected
                          ? 'bg-white/[0.06] -translate-y-0.5'
                          : 'hover:bg-white/[0.04] hover:-translate-y-0.5 active:translate-y-0'
                      }`}
                    >
                      <CarrierBadgeCrest
                        carrierKey={carrier.key}
                        name={carrier.name}
                        size={48}
                        selected={isSelected}
                      />
                      <span
                        className={`text-[10.5px] leading-tight font-medium tracking-tight truncate max-w-full transition-colors ${
                          isSelected
                            ? 'text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {shortName}
                      </span>
                    </button>
                  );
                })}

                {showAllSlots
                  ? lockedCarriers.map((carrier) => (
                      <button
                        key={carrier.key}
                        type="button"
                        role="listitem"
                        title={`${carrier.name} — not yet approved`}
                        aria-label={`${carrier.name} — locked badge, open Carriers to manage`}
                        onClick={onOpenCarriers || openEdit}
                        className="group flex flex-col items-center gap-1.5 rounded-[14px] py-1.5 px-1 opacity-55 hover:opacity-90 cursor-pointer transition-opacity"
                      >
                        <CarrierBadgeCrest
                          carrierKey={carrier.key}
                          name={carrier.name}
                          size={48}
                          locked
                        />
                        <span className="text-[10.5px] leading-tight font-medium text-[var(--text-muted)] truncate max-w-full">
                          {getCarrierShortLabel(carrier.key, carrier.name)}
                        </span>
                      </button>
                    ))
                  : lockedCarriers.length > 0 && (
                      <button
                        type="button"
                        onClick={onOpenCarriers || openEdit}
                        aria-label="Add approved carrier"
                        title="Add approved carrier"
                        className="group flex flex-col items-center gap-1.5 rounded-[14px] py-1.5 px-1 cursor-pointer transition-opacity opacity-70 hover:opacity-100"
                      >
                        <span className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--divider)] bg-white/[0.03] group-hover:border-[var(--text-muted)] transition-colors">
                          <Plus className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--text-primary)]" />
                        </span>
                        <span className="text-[10.5px] leading-tight font-medium text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]">
                          Add
                        </span>
                      </button>
                    )}
              </div>

              {/* Executive owner-only reveal drawer — writing number stays hidden until tapped */}
              {activeBadge ? (
                <div
                  className="mt-4 rounded-[16px] border p-3.5 sm:p-4 animate-in flex flex-col gap-3 bg-[var(--bg-elevated)]"
                  style={{ borderColor: `${getCarrierBadgeAccent(activeBadge.key, activeBadge.accent)}55` }}
                  role="region"
                  aria-label={`${activeBadge.name} appointment details`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <CarrierBadgeCrest
                        carrierKey={activeBadge.key}
                        name={activeBadge.name}
                        size={42}
                      />
                      <div className="min-w-0">
                        <p className="text-[14.5px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
                          {activeBadge.name}
                        </p>
                        <p className="text-[11.5px] text-[var(--text-muted)]">
                          <span className="text-[var(--status-ok)] font-medium">Appointed</span>
                          {activeBadge.contract?.effectiveDate ? ` · Effective ${activeBadge.contract.effectiveDate}` : ''}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRevealedCarrier(null)}
                      aria-label="Hide carrier details"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-fill)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--divider)] pt-3">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                        Writing / agent number
                      </p>
                      <p className="text-[17px] font-semibold font-mono tabular-nums tracking-tight text-[var(--text-primary)] break-all mt-0.5">
                        {activeBadge.value || 'Not added yet'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {activeBadge.value ? (
                        <button
                          type="button"
                          onClick={() => copyText(`carrier-${activeBadge.key}`, `${activeBadge.name} number`, activeBadge.value)}
                          className="glass-btn rounded-full px-3.5 h-9 text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {copiedKey === `carrier-${activeBadge.key}` ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[var(--status-ok)]" /> Copied
                            </>
                          ) : (
                            <>
                              <ClipboardCopy className="w-3.5 h-3.5" /> Copy
                            </>
                          )}
                        </button>
                      ) : null}
                      {activeBadge.contract?.eAppUrl ? (
                        <a
                          href={activeBadge.contract.eAppUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-full bg-[var(--accent-soft)] px-3.5 h-9 text-[12px] font-medium text-[var(--accent)] inline-flex items-center gap-1.5 hover:opacity-80 transition-opacity"
                        >
                          Portal <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* Hero Production Figures — calm, high-contrast, hairline divided */}
        <div className="grid grid-cols-2 border-t border-[var(--divider)] pt-6 divide-x divide-[var(--divider)]">
          <div className="pr-4 sm:pr-8 flex flex-col gap-1.5">
            <p className="text-[12.5px] font-medium text-[var(--text-muted)]">Current writing</p>
            <p className="text-[30px] sm:text-[42px] font-bold tracking-[-0.03em] leading-none tabular-nums text-[var(--text-primary)]">
              {formatCurrency(writingAP)}
            </p>
            <p className="text-[12.5px] text-[var(--text-muted)] tabular-nums">
              {writtenCount} pending app{writtenCount === 1 ? '' : 's'}
            </p>
          </div>

          <div className="pl-4 sm:pl-8 flex flex-col gap-1.5">
            <p className="text-[12.5px] font-medium text-[var(--text-muted)]">Issued paid</p>
            <p className="text-[30px] sm:text-[42px] font-bold tracking-[-0.03em] leading-none tabular-nums text-[var(--status-ok)]">
              {formatCurrency(issuedPaidAP)}
            </p>
            <p className="text-[12.5px] text-[var(--text-muted)] tabular-nums">
              {issuedCount} issued polic{issuedCount === 1 ? 'y' : 'ies'}
            </p>
          </div>
        </div>

        {/* Calm Rank Progress Bar */}
        <div className="flex flex-col gap-2.5 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
            <span className="text-[var(--text-secondary)]">
              {nextRank ? (
                <>
                  Next tier:{' '}
                  <strong className="font-semibold text-[var(--text-primary)] tabular-nums">
                    {nextRank.level}%
                  </strong>{' '}
                  {remainingForNextRank > 0
                    ? `· ${formatCurrency(remainingForNextRank)} remaining`
                    : '· Target met'}
                </>
              ) : (
                <span className="font-medium text-[var(--status-ok)]">Max 145% contract reached</span>
              )}
            </span>
            <div className="flex items-center gap-4 text-[12.5px] font-medium">
              {onOpenPayments ? (
                <button
                  type="button"
                  onClick={onOpenPayments}
                  className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                >
                  Payments
                </button>
              ) : null}
              {onOpenRankings ? (
                <button
                  type="button"
                  onClick={onOpenRankings}
                  className="text-[var(--accent)] hover:opacity-75 cursor-pointer transition-opacity"
                >
                  Ranking guide
                </button>
              ) : null}
            </div>
          </div>

          <div className="h-1.5 rounded-full bg-[var(--bg-fill-hover)] overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-700 ease-out"
              style={{
                width: `${nextRank ? Math.max(2, rankProgressPct) : 100}%`,
                background: 'var(--accent)',
              }}
            />
          </div>

          {/* Progressive disclosure trigger for Approved Carriers */}
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setShowNumbers((v) => !v)}
              className="text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              Approved carriers ({approvedCount})
              {showNumbers ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
            <span className="text-[12px] text-[var(--text-muted)] tabular-nums">
              80% → 145% scale
            </span>
          </div>
        </div>

        {/* Collapsible Approved Carriers Drawer */}
        {showNumbers ? (
          <div className="border-t border-[var(--divider)] pt-4 animate-in">
            <div className="flex items-center justify-between mb-3">
              <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                Writing numbers
              </p>
              <button
                type="button"
                onClick={onOpenCarriers || openEdit}
                className="text-[12.5px] font-medium text-[var(--accent)] hover:opacity-75 cursor-pointer"
              >
                Manage carriers
              </button>
            </div>
            {approvedNums.length === 0 ? (
              <div className="rounded-[16px] border border-dashed border-[var(--divider)] p-5 text-center flex flex-col items-center gap-2">
                <p className="text-[13px] text-[var(--text-secondary)] max-w-sm">
                  No approved carriers selected yet. Check off your contracted carriers to display them here.
                </p>
                <button
                  type="button"
                  onClick={onOpenCarriers || openEdit}
                  className="primary-glass-btn rounded-full px-4 py-2 text-[12.5px] font-medium cursor-pointer mt-1"
                >
                  Choose carriers
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {approvedNums.map((c) => {
                  const revealed = revealedCarrier === c.key;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      aria-expanded={revealed}
                      onClick={() => setRevealedCarrier(revealed ? null : c.key)}
                      className={`flex items-center gap-2.5 rounded-[14px] border px-3 py-2 text-left transition-colors cursor-pointer ${
                        revealed
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--divider)] bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)]'
                      }`}
                    >
                      <CarrierBadgeCrest carrierKey={c.key} name={c.name} size={32} selected={revealed} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12.5px] font-semibold text-[var(--text-primary)] truncate">
                          {c.name}
                        </span>
                        <span className="block text-[11px] font-mono tabular-nums text-[var(--text-muted)] truncate">
                          {revealed ? (c.value || 'Not added') : 'Tap to reveal'}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}
      </GlassCard>

      {/* Edit Profile Sheet */}
      {editing ? (
        <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="absolute inset-0 bg-black/35 dark:bg-black/60 backdrop-blur-sm" onClick={() => setEditing(false)} />
          <form
            onSubmit={saveEdit}
            className="relative z-10 w-full max-w-[540px] glass-elevated rounded-t-[24px] sm:rounded-[24px] p-6 max-h-[90dvh] overflow-y-auto flex flex-col gap-5 animate-sheet safe-pb"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-[18px] font-semibold">Edit producer profile</h3>
                <p className="text-[13px] text-[var(--text-muted)]">
                  Keep your photo, NPN, and carrier numbers up to date.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="w-11 h-11 sm:w-8 sm:h-8 rounded-full bg-[var(--bg-fill)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-[16px] bg-[var(--bg-fill)] p-3.5 flex items-center gap-4">
              <div className="w-14 h-14 rounded-[14px] overflow-hidden bg-[var(--bg-elevated)] flex items-center justify-center shrink-0">
                {avatarDraft ? (
                  <img src={avatarDraft} alt="Preview" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-[17px] font-semibold text-[var(--text-primary)]">{initials}</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="glass-btn rounded-full px-3.5 py-2 text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" /> {avatarDraft ? 'Change photo' : 'Upload photo'}
                </button>
                {avatarDraft ? (
                  <button
                    type="button"
                    onClick={() => setAvatarDraft('')}
                    className="rounded-full px-3 py-2 text-[12.5px] font-medium text-[var(--status-danger)] inline-flex items-center gap-1 cursor-pointer hover:bg-[var(--status-danger-bg)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                  NIPR / NPN number
                </label>
                <input
                  className="glass-input"
                  value={npn}
                  onChange={(e) => setNpn(e.target.value)}
                  placeholder="21994812"
                />
              </div>
              <div>
                <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                  Resident license state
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

            <div className="flex flex-col gap-2.5">
              <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                Carrier writing numbers
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {CARRIER_APPROVAL_TIMELINES.map((c) => (
                  <div key={c.key}>
                    <label className="block text-[12px] text-[var(--text-muted)] mb-1">
                      {c.name}
                    </label>
                    <input
                      className="glass-input !py-2"
                      placeholder="Agent ID / writing #"
                      value={writingNumbers[c.key] || ''}
                      onChange={(e) =>
                        setWritingNumbers((prev) => ({ ...prev, [c.key]: e.target.value }))
                      }
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--divider)]">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="glass-btn rounded-full px-4 py-2 text-[13px] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="primary-glass-btn rounded-full px-5 py-2 text-[13px] font-medium cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save profile'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}
