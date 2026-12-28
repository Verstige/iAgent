import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  RotateCcw,
  Sparkles,
  Tag,
  Trash2,
  Undo2,
  UserPlus,
  X,
} from 'lucide-react';
import type { CoverageGoal, PipelineColumn } from '../types';

export interface CoachContactDraft {
  name: string;
  phone?: string;
  email?: string;
  state?: string;
  city?: string;
  address?: string;
  age?: number | null;
  gender?: 'male' | 'female' | 'other';
  tobacco?: 'non_smoker' | 'smoker' | 'recent_quit';
  goal?: CoverageGoal;
  coverageAmount?: number;
  monthlyBudget?: number;
  source?: string;
  tags?: string[];
  notes?: string;
  stage?: string | null;
  stageLabel?: string;
  dripDecision?: 'pending' | 'enroll' | 'skip';
  dripCampaignId?: string | null;
  dripCampaignName?: string;
  consentToContact?: boolean;
  timezone?: string;
}

export interface CoachDripCampaignOption {
  id: string;
  name: string;
  stepCount: number;
  active: boolean;
  deliveryEnabled?: boolean;
  visibility?: string;
}

export interface CoachContactEnrollment {
  id: string;
  campaignId: string;
  campaignName: string;
  status: string;
  statusCode?: string;
  note?: string;
}

export interface CoachContactCardData {
  status: 'pending_confirm' | 'saved' | 'undone' | 'cancelled';
  clientId?: string;
  savedAt?: string;
  undoneAt?: string;
  undoAvailable?: boolean;
  draft: CoachContactDraft;
  stageMeta?: { id: string; label: string; color: string; bg: string };
  dripCampaign?: { id: string; name: string; stepCount: number; active: boolean; deliveryEnabled?: boolean } | null;
  enrollment?: CoachContactEnrollment | null;
  enrollmentStatus?: string;
  enrollmentNote?: string;
  columns?: PipelineColumn[];
  dripCampaigns?: CoachDripCampaignOption[];
}

export interface CoachContactFlowOption {
  kind: 'stage' | 'drip' | 'skip_drip' | 'skip_contact';
  id?: string;
  label: string;
  color?: string;
  bg?: string;
  stepCount?: number;
  active?: boolean;
  visibility?: string;
}

export interface CoachContactFlowData {
  step: 'collect_name' | 'collect_contact' | 'choose_stage' | 'choose_drip' | 'confirm';
  options: CoachContactFlowOption[];
  allowCancel?: boolean;
}

const GOAL_OPTIONS: Array<{ value: CoverageGoal; label: string }> = [
  { value: 'final_expense', label: 'Final Expense' },
  { value: 'mortgage_protection', label: 'Mortgage Protection' },
  { value: 'level_term', label: 'Level Term' },
  { value: 'rop_term_iul', label: 'ROP Term / IUL' },
  { value: 'living_benefits', label: 'Living Benefits' },
  { value: 'fast_no_exam', label: 'Fast No-Exam' },
  { value: 'iul_cash_value', label: 'IUL Cash Value' },
];

const TIMEZONE_OPTIONS = [
  { value: 'America/New_York', label: 'Eastern (ET)' },
  { value: 'America/Chicago', label: 'Central (CT)' },
  { value: 'America/Denver', label: 'Mountain (MT)' },
  { value: 'America/Phoenix', label: 'Arizona (MST)' },
  { value: 'America/Los_Angeles', label: 'Pacific (PT)' },
  { value: 'America/Anchorage', label: 'Alaska (AKT)' },
  { value: 'Pacific/Honolulu', label: 'Hawaii (HT)' },
];

function initialsOf(name: string): string {
  const parts = String(name || 'C').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'C';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function goalLabel(goal?: string): string {
  return GOAL_OPTIONS.find((g) => g.value === goal)?.label || 'Final Expense';
}

export function CoachContactCard({
  card,
  fallbackColumns = [],
  busy = false,
  superseded = false,
  onConfirm,
  onSaveEdit,
  onCancelDraft,
  onUndo,
  onOpenClient,
  onStartNew,
}: {
  card: CoachContactCardData;
  fallbackColumns?: PipelineColumn[];
  busy?: boolean;
  superseded?: boolean;
  onConfirm: (draft: CoachContactDraft) => void;
  onSaveEdit: (patch: CoachContactDraft) => void;
  onCancelDraft: () => void;
  onUndo: (clientId: string) => void;
  onOpenClient: (clientId: string) => void;
  onStartNew: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<CoachContactDraft>(() => ({ ...card.draft }));
  const [tagsText, setTagsText] = useState(() => (card.draft.tags || []).join(', '));
  const [previewConsent, setPreviewConsent] = useState<boolean | null>(null);
  const [previewTimezone, setPreviewTimezone] = useState<string | null>(null);

  const effectiveConsent = previewConsent ?? Boolean(card.draft.consentToContact);
  const effectiveTimezone = previewTimezone ?? (card.draft.timezone || 'America/New_York');

  const openEditor = () => {
    setForm({
      ...card.draft,
      consentToContact: effectiveConsent,
      timezone: effectiveTimezone,
    });
    setTagsText((card.draft.tags || []).join(', '));
    setEditing(true);
  };

  const columns = (card.columns && card.columns.length > 0 ? card.columns : fallbackColumns) || [];
  const dripCampaigns = card.dripCampaigns || [];
  const stageMeta =
    card.stageMeta ||
    columns.find((c) => c.id === card.draft.stage) || {
      id: card.draft.stage || 'new_lead',
      label: card.draft.stageLabel || 'New Lead',
      color: '#475569',
      bg: 'rgba(71,85,105,0.12)',
    };

  const selectedDripId =
    card.draft.dripDecision === 'enroll' && card.draft.dripCampaignId ? card.draft.dripCampaignId : '';
  const selectedDripName =
    card.enrollment?.campaignName ||
    card.dripCampaign?.name ||
    dripCampaigns.find((c) => c.id === selectedDripId)?.name ||
    card.draft.dripCampaignName ||
    '';

  if (card.status === 'undone' || card.status === 'cancelled') {
    const isUndone = card.status === 'undone';
    return (
      <div className="coach-assistant-bubble rounded-2xl p-3.5 border border-[var(--glass-border-outer)] flex flex-col gap-2.5 coach-details-in">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[var(--bg-fill)] text-[var(--text-muted)] flex items-center justify-center shrink-0">
              {isUndone ? <Undo2 className="w-4 h-4" /> : <X className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
                {card.draft.name || 'Contact'}
              </p>
              <p className="text-[11.5px] text-[var(--text-muted)]">
                {isUndone
                  ? 'Removed from CRM & any linked drip cancelled.'
                  : 'Draft discarded — nothing was saved.'}
              </p>
            </div>
          </div>
          <span className="text-[10.5px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-[var(--bg-fill)] text-[var(--text-muted)] shrink-0">
            {isUndone ? 'Undone' : 'Cancelled'}
          </span>
        </div>
        <button
          type="button"
          onClick={onStartNew}
          className="glass-btn rounded-full px-3.5 min-h-[40px] md:min-h-[34px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 w-fit cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Add another contact
        </button>
      </div>
    );
  }

  const isSaved = card.status === 'saved';

  const commitEdit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedTags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 10);
    const patch: CoachContactDraft = {
      ...form,
      name: String(form.name || '').trim(),
      tags: cleanedTags,
      age: form.age ? Number(form.age) : null,
      coverageAmount: Number(form.coverageAmount) || 0,
      monthlyBudget: Number(form.monthlyBudget) || 0,
      dripDecision: form.dripCampaignId ? 'enroll' : 'skip',
      dripCampaignId: form.dripCampaignId || null,
      dripCampaignName: form.dripCampaignId
        ? dripCampaigns.find((c) => c.id === form.dripCampaignId)?.name || form.dripCampaignName || ''
        : '',
    };
    if (!patch.name) return;
    onSaveEdit(patch);
    setEditing(false);
  };

  if (editing) {
    return (
      <form
        onSubmit={commitEdit}
        className="coach-assistant-bubble rounded-2xl p-3.5 flex flex-col gap-3 border border-[var(--accent)]/30 coach-details-in"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-bold flex items-center gap-1.5">
            <Pencil className="w-3.5 h-3.5 text-[var(--accent)]" />
            {isSaved ? 'Edit Saved Contact' : 'Edit Contact Before Saving'}
          </p>
          <button
            type="button"
            onClick={() => {
              setForm({ ...card.draft });
              setTagsText((card.draft.tags || []).join(', '));
              setEditing(false);
            }}
            className="glass-btn rounded-full w-9 h-9 md:w-7 md:h-7 flex items-center justify-center cursor-pointer"
            aria-label="Cancel edit"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">Full Name *</span>
            <input
              required
              className="glass-input !text-[16px] md:!text-[13px] !py-2"
              value={form.name || ''}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Maria Lopez"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">Phone</span>
            <input
              type="tel"
              className="glass-input !text-[16px] md:!text-[13px] !py-2"
              value={form.phone || ''}
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              placeholder="(555) 234-5678"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">Email</span>
            <input
              type="email"
              className="glass-input !text-[16px] md:!text-[13px] !py-2"
              value={form.email || ''}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              placeholder="name@example.com"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">City</span>
            <input
              className="glass-input !text-[16px] md:!text-[13px] !py-2"
              value={form.city || ''}
              onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
              placeholder="Austin"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">State</span>
              <input
                maxLength={20}
                className="glass-input !text-[16px] md:!text-[13px] !py-2"
                value={form.state || ''}
                onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))}
                placeholder="TX"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">Age</span>
              <input
                type="number"
                min={18}
                max={100}
                className="glass-input !text-[16px] md:!text-[13px] !py-2"
                value={form.age ?? ''}
                onChange={(e) =>
                  setForm((f) => ({ ...f, age: e.target.value ? Number(e.target.value) : null }))
                }
                placeholder="62"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">
              Pipeline / Kanban Column
            </span>
            <select
              className="glass-input !text-[16px] md:!text-[13px] !py-2"
              value={form.stage || columns[0]?.id || 'new_lead'}
              onChange={(e) => {
                const col = columns.find((c) => c.id === e.target.value);
                setForm((f) => ({ ...f, stage: e.target.value, stageLabel: col?.label || f.stageLabel }));
              }}
            >
              {columns.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">
              Saved Drip Campaign
            </span>
            <select
              className="glass-input !text-[16px] md:!text-[13px] !py-2"
              value={form.dripCampaignId || ''}
              onChange={(e) => {
                const id = e.target.value || null;
                const camp = dripCampaigns.find((c) => c.id === id);
                setForm((f) => ({
                  ...f,
                  dripCampaignId: id,
                  dripCampaignName: camp?.name || '',
                  dripDecision: id ? 'enroll' : 'skip',
                }));
              }}
            >
              <option value="">None — do not add to drip campaign</option>
              {dripCampaigns.map((camp) => (
                <option key={camp.id} value={camp.id}>
                  {camp.name} ({camp.stepCount} step{camp.stepCount === 1 ? '' : 's'})
                </option>
              ))}
            </select>
          </label>

          {form.dripCampaignId ? (
            <div className="sm:col-span-2 rounded-xl bg-[var(--bg-fill)] p-2.5 flex flex-col gap-2">
              <label className="flex items-start gap-2 text-[12px] text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 w-4 h-4 accent-[var(--accent)]"
                  checked={Boolean(form.consentToContact)}
                  onChange={(e) => setForm((f) => ({ ...f, consentToContact: e.target.checked }))}
                />
                <span>Recipient gave consent to receive calls/texts/emails</span>
              </label>
              <label className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted)]">
                <span>Recipient timezone</span>
                <select
                  className="glass-input !text-[13px] !py-1 !px-2 w-auto"
                  value={form.timezone || 'America/New_York'}
                  onChange={(e) => setForm((f) => ({ ...f, timezone: e.target.value }))}
                >
                  {TIMEZONE_OPTIONS.map((tz) => (
                    <option key={tz.value} value={tz.value}>
                      {tz.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : null}

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">Goal</span>
            <select
              className="glass-input !text-[16px] md:!text-[13px] !py-2"
              value={form.goal || 'final_expense'}
              onChange={(e) => setForm((f) => ({ ...f, goal: e.target.value as CoverageGoal }))}
            >
              {GOAL_OPTIONS.map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">Lead Source</span>
            <input
              className="glass-input !text-[16px] md:!text-[13px] !py-2"
              value={form.source || ''}
              onChange={(e) => setForm((f) => ({ ...f, source: e.target.value }))}
              placeholder="CoachAI Chat"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">Coverage ($)</span>
            <input
              type="number"
              min={0}
              step={500}
              className="glass-input !text-[16px] md:!text-[13px] !py-2"
              value={form.coverageAmount || ''}
              onChange={(e) => setForm((f) => ({ ...f, coverageAmount: Number(e.target.value) || 0 }))}
              placeholder="15000"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">Monthly Budget ($)</span>
            <input
              type="number"
              min={0}
              className="glass-input !text-[16px] md:!text-[13px] !py-2"
              value={form.monthlyBudget || ''}
              onChange={(e) => setForm((f) => ({ ...f, monthlyBudget: Number(e.target.value) || 0 }))}
              placeholder="85"
            />
          </label>

          <label className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">Tags (comma separated)</span>
            <input
              className="glass-input !text-[16px] md:!text-[13px] !py-2"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="hot-lead, spanish, evening-call"
            />
          </label>

          <label className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">Notes</span>
            <textarea
              rows={2}
              className="glass-input !text-[16px] md:!text-[13px] !py-2 resize-none"
              value={form.notes || ''}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Callback preference, family context, health notes…"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="submit"
            disabled={busy || !String(form.name || '').trim()}
            className="primary-glass-btn rounded-full px-4 min-h-[44px] md:min-h-[36px] text-[13px] md:text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 flex-1 cursor-pointer disabled:opacity-50"
          >
            <Check className="w-4 h-4" />
            {isSaved ? 'Save Changes' : 'Update Card'}
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="glass-btn rounded-full px-4 min-h-[44px] md:min-h-[36px] text-[13px] md:text-[12.5px] font-semibold cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }

  return (
    <div
      className={`coach-assistant-bubble rounded-2xl p-3.5 flex flex-col gap-3 coach-details-in border ${
        isSaved ? 'border-emerald-500/35' : 'border-[var(--accent)]/30'
      }`}
    >
      {/* Card Header */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-10 h-10 rounded-[13px] flex items-center justify-center text-[13px] font-bold shrink-0"
            style={{
              background: isSaved ? 'rgba(16,185,129,0.14)' : stageMeta.bg,
              color: isSaved ? '#059669' : stageMeta.color,
            }}
          >
            {isSaved ? <CheckCircle2 className="w-5 h-5" /> : initialsOf(card.draft.name)}
          </div>
          <div className="min-w-0">
            <p className="text-[14px] font-bold leading-tight truncate text-[var(--text-primary)]">
              {card.draft.name}
            </p>
            <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5 truncate">
              {[
                card.draft.age ? `${card.draft.age} yrs` : '',
                card.draft.city && card.draft.state
                  ? `${card.draft.city}, ${card.draft.state}`
                  : card.draft.state || card.draft.city || '',
                goalLabel(card.draft.goal),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </div>
        <span
          className={`text-[10.5px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full shrink-0 ${
            isSaved
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'bg-[var(--accent-soft)] text-[var(--accent)]'
          }`}
        >
          {isSaved ? 'Saved' : 'Preview'}
        </span>
      </div>

      {/* Pipeline Column & Drip Campaign Chips */}
      <div className="flex flex-wrap gap-1.5">
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold border border-black/5 dark:border-white/10"
          style={{ background: stageMeta.bg, color: stageMeta.color }}
        >
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ background: stageMeta.color }}
          />
          {stageMeta.label}
        </span>

        {selectedDripName ? (
          <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold bg-[var(--accent-soft)] text-[var(--accent)]">
            <Sparkles className="w-3 h-3 shrink-0" />
            <span className="truncate max-w-[180px]">{selectedDripName}</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium bg-[var(--bg-fill)] text-[var(--text-muted)]">
            No drip campaign
          </span>
        )}
      </div>

      {/* Contact Details Grid */}
      <div className="grid grid-cols-1 gap-1.5 text-[12px] text-[var(--text-secondary)]">
        {card.draft.phone ? (
          <div className="flex items-center gap-2">
            <Phone className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
            <span className="font-medium text-[var(--text-primary)]">{card.draft.phone}</span>
          </div>
        ) : null}
        {card.draft.email ? (
          <div className="flex items-center gap-2 min-w-0">
            <Mail className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
            <span className="truncate">{card.draft.email}</span>
          </div>
        ) : null}
        {card.draft.city || card.draft.state ? (
          <div className="flex items-center gap-2">
            <MapPin className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
            <span>{[card.draft.city, card.draft.state].filter(Boolean).join(', ')}</span>
          </div>
        ) : null}
        {card.draft.coverageAmount || card.draft.monthlyBudget ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px]">
            {card.draft.coverageAmount ? (
              <span>
                Coverage:{' '}
                <strong className="text-[var(--text-primary)]">
                  ${Number(card.draft.coverageAmount).toLocaleString('en-US')}
                </strong>
              </span>
            ) : null}
            {card.draft.monthlyBudget ? (
              <span>
                Budget:{' '}
                <strong className="text-[var(--text-primary)]">
                  ${Number(card.draft.monthlyBudget).toLocaleString('en-US')}/mo
                </strong>
              </span>
            ) : null}
          </div>
        ) : null}
        {card.draft.tags && card.draft.tags.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            <Tag className="w-3 h-3 text-[var(--text-muted)] mr-0.5" />
            {card.draft.tags.map((t) => (
              <span
                key={t}
                className="text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-[var(--bg-fill)] text-[var(--text-secondary)]"
              >
                #{t}
              </span>
            ))}
          </div>
        ) : null}
        {card.draft.notes ? (
          <p className="text-[11.5px] text-[var(--text-muted)] bg-[var(--bg-fill)] rounded-xl px-2.5 py-2 leading-snug mt-0.5">
            {card.draft.notes}
          </p>
        ) : null}
      </div>

      {/* Consent toggle right on the confirm card when enrolling in a drip campaign */}
      {!isSaved && !superseded && selectedDripId ? (
        <div className="rounded-xl bg-[var(--bg-fill)] p-2.5 flex flex-col gap-2">
          <label className="flex items-start gap-2 text-[11.5px] text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5 w-4 h-4 accent-[var(--accent)]"
              checked={effectiveConsent}
              onChange={(e) => setPreviewConsent(e.target.checked)}
            />
            <span>
              Confirm recipient consented to follow-up texts/emails
              <span className="block text-[10.5px] text-[var(--text-muted)] mt-0.5">
                Leave unchecked to enroll as paused until consent is documented.
              </span>
            </span>
          </label>
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>Timezone</span>
            <select
              className="glass-input !text-[12.5px] !py-1 !px-2 w-auto"
              value={effectiveTimezone}
              onChange={(e) => setPreviewTimezone(e.target.value)}
            >
              {TIMEZONE_OPTIONS.map((tz) => (
                <option key={tz.value} value={tz.value}>
                  {tz.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}

      {/* Enrollment note after save */}
      {isSaved && card.enrollmentNote && card.enrollment ? (
        <p className="text-[11.5px] text-[var(--text-secondary)] bg-[var(--accent-soft)]/50 border border-[var(--accent)]/15 rounded-xl px-2.5 py-2 leading-snug">
          {card.enrollmentNote}
        </p>
      ) : null}

      {/* Action Buttons — Mobile-friendly 44px touch targets */}
      {!isSaved ? (
        superseded ? (
          <p className="text-[11.5px] text-[var(--text-muted)] italic">
            Updated below.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                onConfirm({
                  ...card.draft,
                  consentToContact: effectiveConsent,
                  timezone: effectiveTimezone,
                })
              }
              className="primary-glass-btn rounded-full px-4 min-h-[44px] md:min-h-[38px] text-[13px] md:text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 flex-1 cursor-pointer disabled:opacity-50"
            >
              <UserPlus className="w-4 h-4" />
              {busy ? 'Saving…' : 'Confirm & Save'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={openEditor}
              className="glass-btn rounded-full px-3.5 min-h-[44px] md:min-h-[38px] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edit
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onCancelDraft}
              className="glass-btn rounded-full w-11 h-11 md:w-9 md:h-9 inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer disabled:opacity-50"
              aria-label="Discard contact draft"
              title="Discard"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        )
      ) : (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {card.clientId ? (
            <button
              type="button"
              onClick={() => onOpenClient(card.clientId!)}
              className="primary-glass-btn rounded-full px-3.5 min-h-[44px] md:min-h-[36px] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 flex-1 cursor-pointer"
            >
              Open in CRM
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            disabled={busy}
            onClick={openEditor}
            className="glass-btn rounded-full px-3.5 min-h-[44px] md:min-h-[36px] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Pencil className="w-3.5 h-3.5" />
            Edit
          </button>
          {card.clientId && card.undoAvailable !== false ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onUndo(card.clientId!)}
              className="glass-btn rounded-full px-3.5 min-h-[44px] md:min-h-[36px] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 text-[var(--status-danger)] cursor-pointer disabled:opacity-50"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Undo
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
