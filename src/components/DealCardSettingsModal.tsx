import { useState } from 'react';
import { Lock, Save, ShieldCheck, Sparkles, Trophy } from 'lucide-react';
import type { ChatChannel } from '../services/chatApi';
import {
  buildDemoDealCard,
  DEFAULT_CHAT_WORKSPACE_SETTINGS,
  type ChatWorkspaceSettings,
  type DealCelebrationStyle,
} from '../utils/dealCardFormatting';
import { DealCelebrationCard } from './DealCelebrationCard';
import { Sheet } from './GlassUI';

function ToggleRow({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label
      className={`flex items-start justify-between gap-3 rounded-[14px] border border-[var(--divider)] bg-[var(--bg-fill)] px-3.5 py-3 ${
        disabled ? 'opacity-65 cursor-default' : 'cursor-pointer hover:bg-[var(--bg-fill-hover)]'
      } transition-colors`}
    >
      <div className="min-w-0">
        <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">{label}</p>
        <p className="text-[12px] text-[var(--text-muted)] mt-0.5 leading-snug">{description}</p>
      </div>
      <span className="relative inline-flex shrink-0 items-center mt-0.5">
        <input
          type="checkbox"
          className="peer sr-only"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="w-10 h-6 rounded-full bg-black/15 dark:bg-white/20 peer-checked:bg-emerald-500 transition-colors" />
        <span className="absolute left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
      </span>
    </label>
  );
}

const STYLE_OPTIONS: Array<{ id: DealCelebrationStyle; label: string; desc: string }> = [
  { id: 'spotlight', label: 'Spotlight', desc: 'Adapts ribbon to deal size' },
  { id: 'aurora', label: 'Aurora', desc: 'Emerald-to-violet celebration' },
  { id: 'gold', label: 'Championship', desc: 'Always warm gold glow' },
];

export function DealCardSettingsModal({
  open,
  onClose,
  agencyName,
  agentName,
  agentAvatar,
  channels,
  settings,
  canEdit,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  agencyName: string;
  agentName: string;
  agentAvatar?: string;
  channels: ChatChannel[];
  settings: ChatWorkspaceSettings;
  canEdit: boolean;
  onSave: (next: ChatWorkspaceSettings) => Promise<void>;
}) {
  const [draft, setDraft] = useState<ChatWorkspaceSettings>(
    settings || DEFAULT_CHAT_WORKSPACE_SETTINGS
  );
  const [saving, setSaving] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setDraft(settings || DEFAULT_CHAT_WORKSPACE_SETTINGS);
    }
  }

  const postableChannels = channels.filter((c) => c.kind !== 'dm');

  const previewCard = buildDemoDealCard({
    agentId: 'preview',
    agentName: agentName || 'Maya Chen',
    agentRole: 'agent',
    agentAvatar,
    agencyName: agencyName || 'Your Agency',
    monthlyPremium: 165,
    coverageAmount: draft.includeCoverageAmount ? 25000 : undefined,
    carrier: draft.includeCarrierProduct
      ? { id: 'americo', name: 'Americo', shortName: 'Americo', accent: '#ea580c' }
      : undefined,
    productName: draft.includeCarrierProduct ? 'Eagle Select' : undefined,
    state: draft.includeState ? 'TX' : undefined,
    clientFirstName: draft.includeClientFirstName ? 'Sarah' : null,
    style: draft.celebrationStyle,
  });
  if (!draft.autoMilestoneBadges) previewCard.milestoneBadge = null;

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={
        <span className="inline-flex items-center gap-2">
          <Trophy className="w-4.5 h-4.5 text-emerald-500" />
          CRM Deal Cards &amp; Privacy
        </span>
      }
      subtitle={
        canEdit
          ? 'Configure automatic celebration cards when agents close policies in the CRM.'
          : 'View your agency’s privacy rules for automated policy celebration cards.'
      }
      maxWidth="max-w-[580px]"
      footer={
        canEdit ? (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="glass-btn rounded-full px-4 py-2 text-[13px] font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="primary-glass-btn rounded-full px-5 py-2 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving…' : 'Save Settings'}
            </button>
          </div>
        ) : (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="glass-btn rounded-full px-4 py-2 text-[13px] font-medium cursor-pointer"
            >
              Done
            </button>
          </div>
        )
      }
    >
      <div className="space-y-4">
        {/* Live Preview */}
        <div className="space-y-1.5">
          <p className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
            Live Preview
          </p>
          <DealCelebrationCard
            card={previewCard}
            currentUserId="preview"
            compact
            createdAt="2026-12-27T18:30:00.000Z"
          />
        </div>

        {/* Strict Zero-PII Guarantee */}
        <div
          className="rounded-[14px] border px-3.5 py-2.5 flex items-start gap-2.5"
          style={{
            borderColor: 'var(--status-ok-border)',
            backgroundColor: 'var(--status-ok-bg)',
          }}
        >
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--status-ok)' }} />
          <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
            <strong className="text-[var(--text-primary)]">Always agency-only &amp; PII-safe.</strong>{' '}
            Client last name, phone, email, address, DOB, SSN, bank details, health conditions,
            medications, notes, and policy numbers are <strong>never</strong> posted.
          </p>
        </div>

        {!canEdit ? (
          <div className="rounded-[12px] bg-[var(--bg-fill)] px-3 py-2 text-[12px] text-[var(--text-muted)] flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            Only your agency owner or moderators can change these settings.
          </div>
        ) : null}

        {/* Core Toggle & Channel Picker */}
        <ToggleRow
          label="Auto-post closed policies"
          description="Automatically drop a celebration card into chat whenever a CRM policy is marked Issued."
          checked={draft.dealCardsEnabled}
          disabled={!canEdit}
          onChange={(v) => setDraft((d) => ({ ...d, dealCardsEnabled: v }))}
        />

        <div className="space-y-1.5">
          <label className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
            Destination Channel
          </label>
          <select
            value={draft.dealCardChannelId || ''}
            disabled={!canEdit}
            onChange={(e) =>
              setDraft((d) => ({ ...d, dealCardChannelId: e.target.value || null }))
            }
            className="w-full rounded-[12px] border border-[var(--divider)] bg-[var(--bg-fill)] px-3.5 py-2.5 text-[13.5px] text-[var(--text-primary)] outline-none disabled:opacity-65"
          >
            <option value="">Default (#wins channel)</option>
            {postableChannels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                #{ch.name}
                {ch.isPrivate ? ' (Private group)' : ''}
              </option>
            ))}
          </select>
        </div>

        {/* Privacy Toggles */}
        <div className="space-y-2">
          <p className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
            Card Privacy &amp; Fields
          </p>
          <ToggleRow
            label="Include client first name only"
            description="Off by default. Shows only the sanitized first name (e.g. “Sarah”) on the card, never in push notifications."
            checked={draft.includeClientFirstName}
            disabled={!canEdit}
            onChange={(v) => setDraft((d) => ({ ...d, includeClientFirstName: v }))}
          />
          <ToggleRow
            label="Include carrier & product"
            description="Displays carrier color pill and product tier (e.g. Americo · Eagle Select) when available."
            checked={draft.includeCarrierProduct}
            disabled={!canEdit}
            onChange={(v) => setDraft((d) => ({ ...d, includeCarrierProduct: v }))}
          />
          <ToggleRow
            label="Include coverage amount"
            description="Displays policy face value (e.g. $25,000 coverage) when entered."
            checked={draft.includeCoverageAmount}
            disabled={!canEdit}
            onChange={(v) => setDraft((d) => ({ ...d, includeCoverageAmount: v }))}
          />
          <ToggleRow
            label="Include 2-letter state"
            description="Shows state abbreviation only (e.g. TX), never city, street, or ZIP code."
            checked={draft.includeState}
            disabled={!canEdit}
            onChange={(v) => setDraft((d) => ({ ...d, includeState: v }))}
          />
          <ToggleRow
            label="Milestone badges"
            description="Awards badges by AP size (New Win, Power Close, High Roller, Championship Close)."
            checked={draft.autoMilestoneBadges}
            disabled={!canEdit}
            onChange={(v) => setDraft((d) => ({ ...d, autoMilestoneBadges: v }))}
          />
        </div>

        {/* Theme Picker */}
        <div className="space-y-2">
          <p className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
            Celebration Style
          </p>
          <div className="grid grid-cols-3 gap-2">
            {STYLE_OPTIONS.map((opt) => {
              const active = draft.celebrationStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => setDraft((d) => ({ ...d, celebrationStyle: opt.id }))}
                  className={`rounded-[13px] border p-2.5 text-left transition-all ${
                    active
                      ? 'border-emerald-500 bg-emerald-500/10'
                      : 'border-[var(--divider)] bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)]'
                  } ${canEdit ? 'cursor-pointer' : 'opacity-65 cursor-default'}`}
                >
                  <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                    {opt.label}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] leading-snug mt-0.5">
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </Sheet>
  );
}
