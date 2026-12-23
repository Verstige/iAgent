import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  ClipboardCopy,
  Edit3,
  Globe,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { US_STATES } from '../data/carriers';
import { CARRIER_APPROVAL_TIMELINES } from '../data/onboardingSteps';
import type { TeamMember } from '../types';
import { formatCurrency } from '../utils/storage';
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
  agencyName,
  writingAP,
  issuedPaidAP,
  writtenCount,
  issuedCount,
  onSavePassport,
  onToast,
}: {
  user: TeamMember;
  agencyName: string;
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
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [editing, setEditing] = useState(false);
  const [npn, setNpn] = useState(user.npn || '');
  const [licenseState, setLicenseState] = useState(user.licenseState || 'MD');
  const [writingNumbers, setWritingNumbers] = useState<Record<string, string>>(user.writingNumbers || {});
  const [avatarDraft, setAvatarDraft] = useState(user.avatarData || '');
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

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

  const savedNums = CARRIER_APPROVAL_TIMELINES.map((c) => ({
    ...c,
    value: user.writingNumbers?.[c.key] || '',
  }));
  const savedCount = savedNums.filter((n) => n.value.trim().length > 0).length;

  const mrzName = (user.name || 'AGENT').toUpperCase().replace(/[^A-Z ]/g, '').replace(/\s+/g, '<');

  return (
    <>
      <GlassCard variant="strong" className="p-5 md:p-6 relative overflow-hidden flex flex-col gap-4">
        {/* Subtle passport guilloche dot/grid texture */}
        <div
          className="absolute inset-0 pointer-events-none opacity-[0.07] dark:opacity-[0.12]"
          style={{
            backgroundImage:
              'radial-gradient(circle at 1px 1px, #0a84ff 1px, transparent 0)',
            backgroundSize: '20px 20px',
          }}
          aria-hidden="true"
        />
        <div
          className="hero-glow absolute -bottom-24 -right-20 w-64 h-64 rounded-full pointer-events-none opacity-25 blur-3xl"
          aria-hidden="true"
        />

        {/* Top Passport Header with Integrated Welcome Greeting */}
        <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-[var(--divider)] pb-3">
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <Globe className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span className="text-[10.5px] font-bold uppercase tracking-[0.2em] text-[var(--accent)]">
                Agent Passport · Producer ID
              </span>
            </div>
            <h1 className="text-xl md:text-2xl font-bold tracking-tight mt-0.5">
              Welcome back, {user.name.split(' ')[0] || 'Agent'}
            </h1>
          </div>
          <button
            type="button"
            onClick={openEdit}
            className="glass-btn rounded-full px-3 py-1.5 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Edit3 className="w-3 h-3" /> Edit Passport
          </button>
        </div>

        {/* Identity Row */}
        <div className="relative flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="relative shrink-0 w-fit">
            <div className="w-20 h-24 rounded-2xl overflow-hidden border-2 border-[var(--accent)]/45 shadow-lg bg-gradient-to-br from-[#0a84ff]/20 to-slate-900/40 flex items-center justify-center">
              {user.avatarData ? (
                <img
                  src={user.avatarData}
                  alt={user.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-2xl font-bold tracking-tight text-[var(--accent)]">
                  {initials}
                </span>
              )}
            </div>
            {!user.avatarData ? (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-full primary-glass-btn flex items-center justify-center cursor-pointer shadow-md"
                title="Upload passport photo"
                aria-label="Upload passport photo"
              >
                <Camera className="w-3.5 h-3.5" />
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

          <div className="min-w-0 flex-1 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5">
            <div className="col-span-2 sm:col-span-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Full Name
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                <h2 className="text-lg md:text-xl font-bold tracking-tight truncate">{user.name}</h2>
                {user.isLeader || user.role === 'owner' || user.role === 'leader' ? (
                  <span className="text-[9.5px] font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/35">
                    ★ Leader
                  </span>
                ) : null}
                {user.isAdmin ? (
                  <span className="text-[9.5px] font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--accent)] text-white">
                    Admin
                  </span>
                ) : null}
              </div>
              <p className="text-[12px] text-[var(--text-secondary)] truncate">{agencyName}</p>
            </div>

            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                NIPR / NPN
              </p>
              <button
                type="button"
                onClick={() => (user.npn ? copyText('npn', 'NPN', user.npn) : openEdit())}
                className="text-[13.5px] font-bold inline-flex items-center gap-1 hover:text-[var(--accent)] cursor-pointer mt-0.5"
              >
                {user.npn || 'Add NPN'}
                {user.npn ? (
                  copiedKey === 'npn' ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <ClipboardCopy className="w-3 h-3 opacity-60" />
                  )
                ) : null}
              </button>
            </div>

            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Resident State
              </p>
              <p className="text-[13.5px] font-bold mt-0.5">{user.licenseState || '—'}</p>
            </div>

            <div className="col-span-2 sm:col-span-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Invite Code
              </p>
              <button
                type="button"
                onClick={() => copyText('invite', 'Invite Code', user.inviteCode)}
                className="text-[12.5px] font-bold text-[var(--accent)] inline-flex items-center gap-1 cursor-pointer mt-0.5"
              >
                {user.inviteCode}
                {copiedKey === 'invite' ? (
                  <Check className="w-3 h-3 text-emerald-500" />
                ) : (
                  <ClipboardCopy className="w-3 h-3 opacity-60" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Live Production Strip: Current Writing & Issued Paid (IP) */}
        <div className="relative grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-2xl p-3.5 bg-[var(--accent-soft)] border border-[var(--accent)]/30 flex items-center justify-between gap-2">
            <div>
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--accent)]">
                Current Writing (Pending)
              </p>
              <p className="text-2xl font-bold mt-0.5">{formatCurrency(writingAP)}</p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {writtenCount} submitted / pending app{writtenCount === 1 ? '' : 's'}
              </p>
            </div>
            <span className="text-[10px] font-bold uppercase px-2.5 py-1 rounded-full bg-white/60 dark:bg-black/40 text-[var(--accent)]">
              AP
            </span>
          </div>
          <div className="rounded-2xl p-3.5 bg-emerald-500/12 border border-emerald-500/30 flex items-center justify-between gap-2">
            <div>
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Issued Paid (IP)
              </p>
              <p className="text-2xl font-bold mt-0.5 text-emerald-600 dark:text-emerald-400">
                {formatCurrency(issuedPaidAP)}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {issuedCount} issued polic{issuedCount === 1 ? 'y' : 'ies'}
              </p>
            </div>
            <span className="text-[10px] font-bold uppercase px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
              IP
            </span>
          </div>
        </div>

        {/* Carrier Writing / Agent Numbers Grid */}
        <div className="relative pt-1">
          <div className="flex items-center justify-between mb-2">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-[var(--accent)]" />
              Carrier Writing / Agent Numbers ({savedCount}/{savedNums.length})
            </p>
            <button
              type="button"
              onClick={openEdit}
              className="text-[11px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
            >
              {savedCount === 0 ? '+ Add Numbers' : 'Update'}
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {savedNums.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() =>
                  c.value ? copyText(`wn-${c.key}`, `${c.name} Agent #`, c.value) : openEdit()
                }
                className="glass-subtle rounded-xl px-2.5 py-2 text-left hover:border-[var(--accent)]/40 transition-colors cursor-pointer"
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
                  className={`text-[12px] font-bold truncate mt-0.5 ${
                    c.value ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]/70 font-medium'
                  }`}
                >
                  {c.value || 'Not added'}
                </p>
              </button>
            ))}
          </div>
        </div>

        {/* MRZ Passport Strip */}
        <div className="relative rounded-xl bg-black/5 dark:bg-black/45 px-3 py-1.5 font-mono text-[10px] tracking-[0.14em] text-[var(--text-muted)] truncate border border-[var(--glass-border-outer)]">
          P&lt;USA{mrzName}&lt;&lt;&lt;&lt;NPN{user.npn || '00000000'}&lt;&lt;{user.licenseState || 'US'}&lt;&lt;IAGENT
        </div>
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
