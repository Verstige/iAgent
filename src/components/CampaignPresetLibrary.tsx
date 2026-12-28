import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckSquare,
  Clock,
  Copy,
  GitBranch,
  GripVertical,
  Mail,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  Search,
  Share2,
  Sparkles,
  Tag,
  Trash2,
  User,
  Users,
  Voicemail,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  deleteCampaignPreset,
  duplicateCampaignPreset,
  formatTiming,
  MERGE_TOKENS,
  PRESET_CATEGORIES,
  saveCampaignPreset,
  type CampaignPreset,
  type DelayUnit,
  type PresetCategory,
  type PresetScope,
} from '../data/campaignPresets';
import {
  categoryAccent,
  categoryTint,
  useIsDarkMode,
} from '../utils/campaignBuilderState';
import { Sheet } from './GlassUI';

export function CategoryIcon({
  category,
  className = 'w-4 h-4',
  style,
}: {
  category: PresetCategory;
  className?: string;
  style?: React.CSSProperties;
}) {
  switch (category) {
    case 'sms':
      return <MessageSquare className={className} style={style} />;
    case 'email':
      return <Mail className={className} style={style} />;
    case 'call':
      return <Phone className={className} style={style} />;
    case 'voicemail':
      return <Voicemail className={className} style={style} />;
    case 'wait':
      return <Clock className={className} style={style} />;
    case 'condition':
      return <GitBranch className={className} style={style} />;
    case 'task':
      return <CheckSquare className={className} style={style} />;
    case 'tag':
      return <Tag className={className} style={style} />;
    case 'appointment':
      return <Calendar className={className} style={style} />;
  }
}

export interface PresetDraft {
  id?: string;
  name: string;
  description: string;
  category: PresetCategory;
  channel: PresetCategory;
  subject: string;
  copy: string;
  delayValue: number;
  delayUnit: DelayUnit;
  scope: 'personal' | 'agency';
  tagsText: string;
}

function presetToDraft(preset?: Partial<CampaignPreset>): PresetDraft {
  const category = preset?.category || 'sms';
  const meta = CATEGORY_MAP[category];
  return {
    id: preset?.id && !preset.id.startsWith('builtin_') ? preset.id : undefined,
    name: preset?.name || '',
    description: preset?.description || '',
    category,
    channel: preset?.channel || category,
    subject: preset?.subject || '',
    copy: preset?.copy || '',
    delayValue: preset?.delayValue ?? meta.defaultDelayValue,
    delayUnit: preset?.delayUnit || meta.defaultDelayUnit,
    scope: preset?.scope === 'agency' ? 'agency' : 'personal',
    tagsText: Array.isArray(preset?.tags) ? preset!.tags.join(', ') : '',
  };
}

export function PresetEditorSheet({
  open,
  onClose,
  initialPreset,
  agencyName,
  isCloud,
  onSaved,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  initialPreset?: Partial<CampaignPreset> | null;
  agencyName?: string;
  isCloud: boolean;
  onSaved: (preset: CampaignPreset) => void;
  onToast?: (msg: string, tone?: 'success' | 'danger' | 'info') => void;
}) {
  const isDark = useIsDarkMode();
  const [draft, setDraft] = useState<PresetDraft>(() => presetToDraft(initialPreset || undefined));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [prevOpenKey, setPrevOpenKey] = useState('');
  const openKey = open ? `${initialPreset?.id || 'new'}:${initialPreset?.name || ''}:${initialPreset?.category || ''}` : '';
  if (open && openKey !== prevOpenKey) {
    setPrevOpenKey(openKey);
    setDraft(presetToDraft(initialPreset || undefined));
    setError('');
  } else if (!open && prevOpenKey !== '') {
    setPrevOpenKey('');
  }

  const isEditing = Boolean(draft.id);

  const insertToken = (token: string) => {
    setDraft((prev) => ({
      ...prev,
      copy: prev.copy ? `${prev.copy}${prev.copy.endsWith(' ') ? '' : ' '}${token}` : token,
    }));
  };

  const handleSave = async () => {
    if (!draft.name.trim()) {
      setError('Give your preset a clear name.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = await saveCampaignPreset(
        {
          id: draft.id,
          name: draft.name.trim(),
          description: draft.description.trim() || `${CATEGORY_MAP[draft.category].label} preset`,
          category: draft.category,
          channel: draft.channel,
          subject: draft.channel === 'email' ? draft.subject.trim() : undefined,
          copy: draft.copy.trim(),
          delayValue: Math.max(0, Math.min(365, Math.round(Number(draft.delayValue) || 0))),
          delayUnit: draft.delayUnit,
          timingLabel: formatTiming(draft.delayValue, draft.delayUnit),
          scope: draft.scope,
          tags: draft.tagsText
            .split(',')
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean)
            .slice(0, 8),
          agencyName,
        },
        isCloud
      );
      onSaved(saved);
      onToast?.(
        saved.scope === 'agency'
          ? `Saved & shared "${saved.name}" with ${agencyName || 'your agency'}.`
          : `Saved "${saved.name}" to your presets.`,
        'success'
      );
      onClose();
    } catch {
      setError('Could not save preset. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      maxWidth="max-w-[560px]"
      title={isEditing ? 'Edit custom preset' : 'Save custom preset'}
      subtitle="Reusable block with editable copy, timing, channel, and agency sharing."
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="glass-btn inline-flex items-center justify-center rounded-full h-9 px-4 text-[13px] font-medium cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || !draft.name.trim()}
            onClick={() => void handleSave()}
            className="primary-glass-btn inline-flex items-center justify-center gap-1.5 rounded-full h-9 px-5 text-[13px] font-medium cursor-pointer disabled:opacity-45"
          >
            {saving ? 'Saving…' : draft.scope === 'agency' ? 'Save & share' : 'Save preset'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? (
          <div className="rounded-[12px] px-3.5 py-2.5 text-[13px] pill-decline">{error}</div>
        ) : null}

        <div className="space-y-1.5">
          <label className="block text-[12.5px] font-medium text-[var(--text-secondary)]">
            Preset name
          </label>
          <input
            value={draft.name}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            placeholder="e.g. Warm Morning Check-In SMS"
            className="glass-input"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-[12.5px] font-medium text-[var(--text-secondary)]">
            Category &amp; icon
          </label>
          <div className="grid grid-cols-3 sm:grid-cols-3 gap-1.5">
            {PRESET_CATEGORIES.map((cat) => {
              const active = draft.category === cat.id;
              const accent = isDark ? cat.accentDark : cat.accentLight;
              const tint = isDark ? cat.tintDark : cat.tintLight;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() =>
                    setDraft((d) => ({
                      ...d,
                      category: cat.id,
                      channel: cat.id,
                    }))
                  }
                  className={`flex items-center gap-2 rounded-[12px] px-2.5 py-2 text-[12.5px] font-medium border transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                      : 'border-[var(--divider)] bg-[var(--bg-fill)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span
                    className="w-6 h-6 rounded-[7px] flex items-center justify-center shrink-0"
                    style={{ background: tint, color: accent }}
                  >
                    <CategoryIcon category={cat.id} className="w-3.5 h-3.5" />
                  </span>
                  <span className="truncate">{cat.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
              Channel
            </label>
            <select
              value={draft.channel}
              onChange={(e) => setDraft((d) => ({ ...d, channel: e.target.value as PresetCategory }))}
              className="glass-input"
            >
              {PRESET_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
              Timing offset
            </label>
            <input
              type="number"
              min={0}
              max={365}
              value={draft.delayValue}
              onChange={(e) =>
                setDraft((d) => ({ ...d, delayValue: Math.max(0, Number(e.target.value) || 0) }))
              }
              className="glass-input tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
              Unit
            </label>
            <select
              value={draft.delayUnit}
              onChange={(e) => setDraft((d) => ({ ...d, delayUnit: e.target.value as DelayUnit }))}
              className="glass-input"
            >
              <option value="minutes">Minutes</option>
              <option value="hours">Hours</option>
              <option value="days">Days</option>
            </select>
          </div>
        </div>

        {draft.channel === 'email' && (
          <div className="space-y-1.5">
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)]">
              Email subject
            </label>
            <input
              value={draft.subject}
              onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))}
              placeholder="e.g. Your quote summary from {{agency_name}}"
              className="glass-input"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">
              Message copy / action details
            </label>
            <span className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
              {formatTiming(draft.delayValue, draft.delayUnit)}
            </span>
          </div>
          <textarea
            rows={4}
            value={draft.copy}
            onChange={(e) => setDraft((d) => ({ ...d, copy: e.target.value }))}
            placeholder="Write editable copy or instructions with merge tokens like {{first_name}}…"
            className="glass-input resize-none"
          />
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {MERGE_TOKENS.map((token) => (
              <button
                key={token}
                type="button"
                onClick={() => insertToken(token)}
                className="rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                + {token}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
              Short description
            </label>
            <input
              value={draft.description}
              onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
              placeholder="When to drop this block in"
              className="glass-input"
            />
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
              Tags (comma-separated)
            </label>
            <input
              value={draft.tagsText}
              onChange={(e) => setDraft((d) => ({ ...d, tagsText: e.target.value }))}
              placeholder="speed-to-lead, intro"
              className="glass-input"
            />
          </div>
        </div>

        {/* Agency share switch */}
        <div className="rounded-[16px] bg-[var(--bg-fill)] border border-[var(--divider)] p-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--text-primary)]">
              <Share2 className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              <span>Share with agency</span>
            </div>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5 leading-snug">
              {draft.scope === 'agency'
                ? `Visible to everyone in ${agencyName || 'your agency'} (scoped strictly server-side).`
                : 'Private to your personal preset library.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={draft.scope === 'agency'}
            aria-label="Share preset with agency"
            onClick={() =>
              setDraft((d) => ({ ...d, scope: d.scope === 'agency' ? 'personal' : 'agency' }))
            }
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
              draft.scope === 'agency'
                ? 'bg-[var(--accent)] border-transparent'
                : 'bg-[var(--bg-fill-hover)] border-[var(--divider)]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full bg-[var(--bg-elevated)] shadow-sm transition-transform duration-150 ${
                draft.scope === 'agency' ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>
    </Sheet>
  );
}

export function CampaignPresetLibrary({
  presets,
  onPresetsChange,
  onAddPreset,
  agencyName,
  isCloud,
  compact = false,
  onToast,
}: {
  presets: CampaignPreset[];
  onPresetsChange: (next: CampaignPreset[]) => void;
  onAddPreset: (preset: CampaignPreset) => void;
  agencyName?: string;
  isCloud: boolean;
  compact?: boolean;
  onToast?: (msg: string, tone?: 'success' | 'danger' | 'info') => void;
}) {
  const isDark = useIsDarkMode();
  const [selectedCategory, setSelectedCategory] = useState<'all' | PresetCategory>('all');
  const [scopeFilter, setScopeFilter] = useState<'all' | PresetScope>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPreset, setEditingPreset] = useState<Partial<CampaignPreset> | null>(null);

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: presets.length };
    for (const p of presets) {
      map[p.category] = (map[p.category] || 0) + 1;
    }
    return map;
  }, [presets]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return presets.filter((p) => {
      if (selectedCategory !== 'all' && p.category !== selectedCategory) return false;
      if (scopeFilter !== 'all' && p.scope !== scopeFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.copy.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [presets, selectedCategory, scopeFilter, searchQuery]);

  const handleSaved = (saved: CampaignPreset) => {
    const exists = presets.some((p) => p.id === saved.id);
    if (exists) {
      onPresetsChange(presets.map((p) => (p.id === saved.id ? saved : p)));
    } else {
      onPresetsChange([saved, ...presets]);
    }
  };

  const handleDuplicate = async (preset: CampaignPreset) => {
    const copy = await duplicateCampaignPreset(preset, isCloud);
    onPresetsChange([copy, ...presets]);
    onToast?.(`Cloned "${preset.name}" to your presets.`, 'success');
  };

  const handleDelete = async (preset: CampaignPreset) => {
    const ok = await deleteCampaignPreset(preset.id, isCloud);
    if (ok) {
      onPresetsChange(presets.filter((p) => p.id !== preset.id));
      onToast?.(`Deleted "${preset.name}".`, 'info');
    } else {
      onToast?.('Could not delete this preset.', 'danger');
    }
  };

  const handleToggleShare = async (preset: CampaignPreset) => {
    if (preset.scope === 'builtin') return;
    const nextScope: 'personal' | 'agency' = preset.scope === 'agency' ? 'personal' : 'agency';
    const saved = await saveCampaignPreset({ ...preset, scope: nextScope, agencyName }, isCloud);
    handleSaved(saved);
    onToast?.(
      nextScope === 'agency'
        ? `Shared "${preset.name}" with ${agencyName || 'your agency'}.`
        : `Made "${preset.name}" private.`,
      'success'
    );
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-3">
      {/* Header row */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <Sparkles className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
            <h3 className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap">
              Presets
            </h3>
            <span className="rounded-full bg-[var(--bg-fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
              {filtered.length}
            </span>
          </div>
          {!compact && (
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
              Drag any block onto the canvas or tap + to add. Editable &amp; agency-shareable.
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingPreset({ category: selectedCategory === 'all' ? 'sms' : selectedCategory });
            setEditorOpen(true);
          }}
          className="glass-btn inline-flex items-center gap-1 rounded-full h-8 px-3 text-[12px] font-medium cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New preset</span>
        </button>
      </div>

      {/* Search + scope filters */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search SMS, email, call, voicemail, wait…"
            className="glass-input !pl-8 !py-2 !text-[12.5px] !rounded-[12px]"
            aria-label="Search campaign presets"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'builtin', label: 'Built-in' },
              { id: 'personal', label: 'Mine' },
              { id: 'agency', label: 'Agency' },
            ] as const
          ).map((item) => {
            const active = scopeFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setScopeFilter(item.id)}
                className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'bg-[var(--bg-fill)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Category icon chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`inline-flex items-center gap-1 rounded-[10px] px-2.5 py-1.5 text-[11.5px] font-medium border whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
              selectedCategory === 'all'
                ? 'bg-[var(--bg-elevated)] border-[var(--accent)] text-[var(--text-primary)] shadow-sm'
                : 'bg-[var(--bg-fill)] border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            All <span className="tabular-nums opacity-70">{counts.all || 0}</span>
          </button>
          {PRESET_CATEGORIES.map((cat) => {
            const active = selectedCategory === cat.id;
            const accent = isDark ? cat.accentDark : cat.accentLight;
            const tint = isDark ? cat.tintDark : cat.tintLight;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[11.5px] font-medium border whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                  active
                    ? 'bg-[var(--bg-elevated)] border-[var(--accent)] text-[var(--text-primary)] shadow-sm'
                    : 'bg-[var(--bg-fill)] border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span
                  className="w-4 h-4 rounded-[5px] flex items-center justify-center shrink-0"
                  style={{ background: tint, color: accent }}
                >
                  <CategoryIcon category={cat.id} className="w-2.5 h-2.5" />
                </span>
                <span>{cat.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable preset cards */}
      <div className={`flex-1 overflow-y-auto space-y-2 pr-0.5 ${compact ? 'max-h-[520px]' : ''}`}>
        {filtered.length === 0 ? (
          <div className="rounded-[16px] border border-dashed border-[var(--divider)] p-6 text-center space-y-2">
            <p className="text-[13px] font-medium text-[var(--text-primary)]">No presets match</p>
            <p className="text-[12px] text-[var(--text-muted)]">
              Try clearing your filter or save a custom block.
            </p>
          </div>
        ) : (
          filtered.map((preset) => {
            const accent = categoryAccent(preset.category, isDark);
            const tint = categoryTint(preset.category, isDark);
            const canModify = preset.scope !== 'builtin' && preset.canEdit !== false;
            return (
              <div
                key={preset.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-iagent-preset', JSON.stringify(preset));
                  e.dataTransfer.setData('text/plain', preset.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                className="group rounded-[15px] bg-[var(--glass-bg)] border border-[var(--glass-border-outer)] shadow-[var(--glass-specular),var(--shadow-sm)] p-3 hover:bg-[var(--glass-bg-strong)] transition-colors cursor-grab active:cursor-grabbing"
              >
                <div className="flex items-start gap-2.5">
                  <div className="flex items-center gap-1 pt-0.5 shrink-0">
                    <GripVertical className="w-3.5 h-3.5 text-[var(--text-muted)] opacity-50 group-hover:opacity-100 transition-opacity" />
                    <div
                      className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0"
                      style={{ background: tint, color: accent }}
                    >
                      <CategoryIcon category={preset.category} className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13px] font-semibold text-[var(--text-primary)] leading-snug truncate">
                        {preset.name}
                      </p>
                      <button
                        type="button"
                        onClick={() => onAddPreset(preset)}
                        className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
                        title={`Add "${preset.name}" to canvas`}
                        aria-label={`Add ${preset.name} to canvas`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5 line-clamp-2 leading-relaxed">
                      {preset.copy || preset.description}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-1.5 mt-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
                          <Clock className="w-2.5 h-2.5 opacity-70" />
                          {preset.timingLabel || formatTiming(preset.delayValue, preset.delayUnit)}
                        </span>
                        {preset.scope === 'agency' && (
                          <span className="inline-flex items-center gap-1 rounded-full pill-ok px-2 py-0.5 text-[10.5px] font-medium">
                            <Users className="w-2.5 h-2.5" />
                            Agency
                          </span>
                        )}
                        {preset.scope === 'personal' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--pill-bg)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                            <User className="w-2.5 h-2.5" />
                            Mine
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                        {canModify ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleToggleShare(preset)}
                              className="w-6 h-6 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                              title={preset.scope === 'agency' ? 'Make private' : 'Share with agency'}
                              aria-label={preset.scope === 'agency' ? 'Make private' : 'Share with agency'}
                            >
                              <Share2 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPreset(preset);
                                setEditorOpen(true);
                              }}
                              className="w-6 h-6 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                              title="Edit preset"
                              aria-label={`Edit ${preset.name}`}
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(preset)}
                              className="w-6 h-6 rounded-full hover:bg-[var(--status-danger-bg)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                              title="Delete preset"
                              aria-label={`Delete ${preset.name}`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleDuplicate(preset)}
                            className="w-6 h-6 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                            title="Customize a copy"
                            aria-label={`Duplicate ${preset.name}`}
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <PresetEditorSheet
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        initialPreset={editingPreset}
        agencyName={agencyName}
        isCloud={isCloud}
        onSaved={handleSaved}
        onToast={onToast}
      />
    </div>
  );
}
