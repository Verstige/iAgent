import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  Palette,
  Plus,
  RotateCcw,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type {
  CrmClient,
  KanbanColumnScope,
  KanbanColumnsState,
  PipelineColumn,
} from '../types';
import {
  KANBAN_COLOR_PALETTE,
  getDefaultPipelineColumns,
  hexToRgbaBg,
  isDefaultStageId,
  slugifyStageId,
} from '../utils/kanbanColumns';
import { SegmentedControl } from './GlassUI';

interface KanbanColumnsModalProps {
  columnsState: KanbanColumnsState;
  clients: CrmClient[];
  onSave: (payload: {
    scope: KanbanColumnScope;
    columns: PipelineColumn[];
    reassignMap: Record<string, string>;
  }) => Promise<void>;
  onReset: (scope: KanbanColumnScope) => Promise<void>;
  onClose: () => void;
}

export function KanbanColumnsModal({
  columnsState,
  clients,
  onSave,
  onReset,
  onClose,
}: KanbanColumnsModalProps) {
  const [scope, setScope] = useState<KanbanColumnScope>('user');
  const [draftUser, setDraftUser] = useState<PipelineColumn[]>(() =>
    (columnsState.userColumns || columnsState.columns || getDefaultPipelineColumns()).map((c) => ({ ...c }))
  );
  const [draftAgency, setDraftAgency] = useState<PipelineColumn[]>(() =>
    (columnsState.agencyColumns || getDefaultPipelineColumns()).map((c) => ({ ...c }))
  );
  const [newLabel, setNewLabel] = useState('');
  const [newColor, setNewColor] = useState(KANBAN_COLOR_PALETTE[3]);
  const [openColorId, setOpenColorId] = useState<string | null>(null);
  const [reassignMap, setReassignMap] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState('');

  // Pointer-based reorder drag state (works on both desktop & touch)
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const dragIdxRef = useRef<number | null>(null);

  const columns = scope === 'agency' ? draftAgency : draftUser;
  const setColumns = scope === 'agency' ? setDraftAgency : setDraftUser;

  const clientCountByStage = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of clients) {
      map.set(c.stage, (map.get(c.stage) || 0) + 1);
    }
    return map;
  }, [clients]);

  // Deleted columns that currently hold clients (only relevant for personal board reassignment)
  const removedWithClients = useMemo(() => {
    if (scope !== 'user') return [];
    const activeIds = new Set(draftUser.map((c) => c.id));
    const original = columnsState.columns || getDefaultPipelineColumns();
    return original
      .filter((col) => !activeIds.has(col.id) && (clientCountByStage.get(col.id) || 0) > 0)
      .map((col) => ({ ...col, count: clientCountByStage.get(col.id) || 0 }));
  }, [scope, draftUser, columnsState.columns, clientCountByStage]);

  const handleAddColumn = () => {
    const label = newLabel.trim().slice(0, 40);
    if (!label) {
      setError('Enter a name for the new column.');
      return;
    }
    if (columns.length >= 30) {
      setError('You can have up to 30 columns.');
      return;
    }
    setError('');
    const existingIds = new Set(columns.map((c) => c.id));
    const id = slugifyStageId(label, existingIds);
    const col: PipelineColumn = {
      id,
      label,
      color: newColor,
      bg: hexToRgbaBg(newColor),
      isDefault: isDefaultStageId(id),
    };
    setColumns((prev) => [...prev, col]);
    setNewLabel('');
    // Rotate to next nice swatch for quick multi-add
    const nextColorIdx = (KANBAN_COLOR_PALETTE.indexOf(newColor) + 1) % KANBAN_COLOR_PALETTE.length;
    setNewColor(KANBAN_COLOR_PALETTE[nextColorIdx]);
  };

  const handleRename = (id: string, value: string) => {
    setColumns((prev) =>
      prev.map((c) => (c.id === id ? { ...c, label: value.slice(0, 40) } : c))
    );
  };

  const handleColorChange = (id: string, hex: string) => {
    if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return;
    setColumns((prev) =>
      prev.map((c) =>
        c.id === id ? { ...c, color: hex.toLowerCase(), bg: hexToRgbaBg(hex) } : c
      )
    );
  };

  const handleMove = (from: number, to: number) => {
    if (from === to || to < 0 || to >= columns.length) return;
    setColumns((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const handleDelete = (id: string) => {
    if (columns.length <= 1) {
      setError('Keep at least one column in your pipeline.');
      return;
    }
    setError('');
    setOpenColorId((prev) => (prev === id ? null : prev));
    const remaining = columns.filter((c) => c.id !== id);
    setColumns(remaining);
    if (scope === 'user' && (clientCountByStage.get(id) || 0) > 0 && remaining[0]) {
      setReassignMap((prev) => ({
        ...prev,
        [id]: prev[id] && remaining.some((r) => r.id === prev[id]) ? prev[id] : remaining[0].id,
      }));
    }
  };

  const handleRestoreDefaults = () => {
    setError('');
    setColumns(getDefaultPipelineColumns());
  };

  const handleRowDragStart = (idx: number, e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragIdxRef.current = idx;
    setDragIdx(idx);
    setHoverIdx(idx);
    const target = e.currentTarget;
    target.setPointerCapture?.(e.pointerId);

    const onMove = (ev: PointerEvent) => {
      if (dragIdxRef.current === null) return;
      const y = ev.clientY;
      let best = dragIdxRef.current;
      let bestDist = Infinity;
      rowRefs.current.forEach((el, i) => {
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const mid = rect.top + rect.height / 2;
        const d = Math.abs(y - mid);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      });
      setHoverIdx(best);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const from = dragIdxRef.current;
      dragIdxRef.current = null;
      setHoverIdx((currentHover) => {
        if (from !== null && currentHover !== null && from !== currentHover) {
          handleMove(from, currentHover);
        }
        return null;
      });
      setDragIdx(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleSave = async () => {
    const trimmed = columns.map((c) => ({ ...c, label: c.label.trim() }));
    if (trimmed.length === 0) {
      setError('Add at least one column before saving.');
      return;
    }
    if (trimmed.some((c) => !c.label)) {
      setError('Every column must have a name.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      const validIds = new Set(trimmed.map((c) => c.id));
      const cleanReassign: Record<string, string> = {};
      for (const rem of removedWithClients) {
        const picked = reassignMap[rem.id];
        cleanReassign[rem.id] = picked && validIds.has(picked) ? picked : trimmed[0].id;
      }
      await onSave({ scope, columns: trimmed, reassignMap: cleanReassign });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save columns.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setError('');
    setResetting(true);
    try {
      await onReset(scope);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset columns.');
    } finally {
      setResetting(false);
    }
  };

  const canResetUser = scope === 'user' && columnsState.source === 'user';
  const canResetAgency = scope === 'agency' && Boolean(columnsState.agencyColumns);
  const resetLabel =
    scope === 'user'
      ? columnsState.agencyColumns
        ? 'Use agency default'
        : 'Reset to defaults'
      : 'Reset agency to defaults';

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="absolute inset-0 bg-black/45 dark:bg-black/68 backdrop-blur-md"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="kanban-columns-modal-title"
        className="relative z-10 w-full sm:max-w-[600px] max-h-[92dvh] glass-elevated rounded-t-[28px] sm:rounded-[28px] border border-[var(--glass-border-outer)] flex flex-col overflow-hidden animate-sheet"
      >
        {/* Header */}
        <div className="px-5 pt-5 pb-4 border-b border-[var(--divider)] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 id="kanban-columns-modal-title" className="text-[19px] font-bold tracking-tight">
              Customize Pipeline Columns
            </h2>
            <p className="text-[12.5px] text-[var(--text-muted)] mt-0.5">
              {scope === 'agency'
                ? `Shared default for ${columnsState.agencyName}. Agents can still customize their own board.`
                : columnsState.source === 'agency'
                ? `Currently following ${columnsState.agencyName} shared board. Saving creates your personal board.`
                : columnsState.source === 'user'
                ? 'Using your personal board layout.'
                : 'Using the 7 default iAgent stages. Changes save to your personal board.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customize columns"
            className="glass-btn rounded-full w-10 h-10 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scope switcher */}
        <div className="px-5 pt-3.5 pb-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
          {columnsState.canManageAgency ? (
            <SegmentedControl<KanbanColumnScope>
              size="sm"
              value={scope}
              onChange={(next) => {
                setScope(next);
                setOpenColorId(null);
                setError('');
              }}
              options={[
                { value: 'user', label: 'My Board' },
                { value: 'agency', label: 'Agency Shared' },
              ]}
            />
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold px-3 py-1 rounded-full bg-[var(--bg-fill)] text-[var(--text-secondary)]">
              <User className="w-3.5 h-3.5" /> Personal Board
              {columnsState.agencyColumns ? ' · Agency default available' : ''}
            </span>
          )}

          <button
            type="button"
            onClick={handleRestoreDefaults}
            className="text-[12px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer px-2 py-1 rounded-lg hover:bg-[var(--bg-fill)] transition-colors"
          >
            <RotateCcw className="w-3 h-3" /> Load defaults
          </button>
        </div>

        {/* Scrollable columns editor */}
        <div className="flex-1 overflow-y-auto px-5 py-2 space-y-2.5">
          {columns.map((col, idx) => {
            const count = clientCountByStage.get(col.id) || 0;
            const isDragging = dragIdx === idx;
            const isDropTarget = hoverIdx === idx && dragIdx !== null && dragIdx !== idx;
            const colorOpen = openColorId === col.id;

            return (
              <div
                key={col.id}
                ref={(el) => {
                  rowRefs.current[idx] = el;
                }}
                className={`rounded-2xl border p-2.5 transition-all ${
                  isDragging
                    ? 'glass-elevated border-[var(--accent)] opacity-85 scale-[1.01] shadow-lg'
                    : isDropTarget
                    ? 'glass-strong border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                    : 'glass-subtle border-[var(--divider)]'
                }`}
              >
                <div className="flex items-center gap-2">
                  {/* Drag handle (pointer events for desktop + touch) */}
                  <button
                    type="button"
                    aria-label={`Drag to reorder ${col.label}`}
                    onPointerDown={(e) => handleRowDragStart(idx, e)}
                    className="w-8 h-9 flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-fill)] cursor-grab active:cursor-grabbing touch-none shrink-0"
                  >
                    <GripVertical className="w-4 h-4" />
                  </button>

                  {/* Color swatch button */}
                  <button
                    type="button"
                    aria-label={`Change color for ${col.label}`}
                    onClick={() => setOpenColorId(colorOpen ? null : col.id)}
                    className="w-9 h-9 rounded-xl border border-[var(--divider)] flex items-center justify-center cursor-pointer shrink-0 hover:scale-105 transition-transform"
                    style={{ background: col.bg }}
                  >
                    <span
                      className="w-4 h-4 rounded-full ring-2 ring-white/80 dark:ring-black/30"
                      style={{ background: col.color }}
                    />
                  </button>

                  {/* Editable name */}
                  <div className="flex-1 min-w-0">
                    <input
                      aria-label={`Column name ${idx + 1}`}
                      value={col.label}
                      onChange={(e) => handleRename(col.id, e.target.value)}
                      placeholder="Column name"
                      maxLength={40}
                      className="glass-input !py-2 !px-3 !text-[13.5px] font-semibold"
                    />
                  </div>

                  {/* Metadata pill */}
                  <div className="hidden sm:flex items-center gap-1.5 shrink-0">
                    {isDefaultStageId(col.id) ? (
                      <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-fill)] text-[var(--text-muted)]">
                        Default
                      </span>
                    ) : null}
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-[var(--text-secondary)] min-w-[26px] text-center">
                      {count}
                    </span>
                  </div>

                  {/* Accessible reorder arrows */}
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      aria-label={`Move ${col.label} up`}
                      disabled={idx === 0}
                      onClick={() => handleMove(idx, idx - 1)}
                      className="w-8 h-9 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${col.label} down`}
                      disabled={idx === columns.length - 1}
                      onClick={() => handleMove(idx, idx + 1)}
                      className="w-8 h-9 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Delete column */}
                  <button
                    type="button"
                    aria-label={`Delete ${col.label}`}
                    disabled={columns.length <= 1}
                    onClick={() => handleDelete(col.id)}
                    className="w-9 h-9 rounded-xl flex items-center justify-center text-rose-500 hover:bg-rose-500/12 disabled:opacity-30 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Inline color palette picker */}
                {colorOpen ? (
                  <div className="mt-2.5 pt-2.5 border-t border-[var(--divider)] flex flex-wrap items-center gap-2 pl-2">
                    <Palette className="w-3.5 h-3.5 text-[var(--text-muted)] mr-0.5" />
                    {KANBAN_COLOR_PALETTE.map((hex) => {
                      const active = col.color.toLowerCase() === hex.toLowerCase();
                      return (
                        <button
                          key={hex}
                          type="button"
                          aria-label={`Set color ${hex}`}
                          onClick={() => {
                            handleColorChange(col.id, hex);
                            setOpenColorId(null);
                          }}
                          className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-transform hover:scale-110 ${
                            active ? 'ring-2 ring-offset-2 ring-[var(--accent)] ring-offset-transparent' : ''
                          }`}
                          style={{ background: hex }}
                        >
                          {active ? <Check className="w-3.5 h-3.5 text-white" /> : null}
                        </button>
                      );
                    })}
                    <label className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] ml-auto cursor-pointer">
                      Custom
                      <input
                        type="color"
                        value={col.color}
                        onChange={(e) => handleColorChange(col.id, e.target.value)}
                        className="w-7 h-7 rounded-lg cursor-pointer bg-transparent border-0 p-0"
                      />
                    </label>
                  </div>
                ) : null}
              </div>
            );
          })}

          {/* Add new column bar */}
          <div className="rounded-2xl border border-dashed border-[var(--divider)] p-3 mt-3 space-y-2.5">
            <p className="text-[12px] font-semibold text-[var(--text-secondary)]">Add a custom column</p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Choose new column color"
                onClick={() => setOpenColorId(openColorId === '__new__' ? null : '__new__')}
                className="w-10 h-10 rounded-xl border border-[var(--divider)] flex items-center justify-center cursor-pointer shrink-0"
                style={{ background: hexToRgbaBg(newColor) }}
              >
                <span className="w-4 h-4 rounded-full" style={{ background: newColor }} />
              </button>
              <input
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddColumn();
                  }
                }}
                placeholder="e.g. Hot Lead, Booked Call, VIP"
                maxLength={40}
                className="glass-input flex-1"
              />
              <button
                type="button"
                onClick={handleAddColumn}
                className="primary-glass-btn rounded-xl px-4 h-10 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" /> Add
              </button>
            </div>
            {openColorId === '__new__' ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {KANBAN_COLOR_PALETTE.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => {
                      setNewColor(hex);
                      setOpenColorId(null);
                    }}
                    className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
                      newColor.toLowerCase() === hex.toLowerCase() ? 'ring-2 ring-offset-2 ring-[var(--accent)]' : ''
                    }`}
                    style={{ background: hex }}
                  >
                    {newColor.toLowerCase() === hex.toLowerCase() ? (
                      <Check className="w-3.5 h-3.5 text-white" />
                    ) : null}
                  </button>
                ))}
                <label className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] ml-auto cursor-pointer">
                  Custom
                  <input
                    type="color"
                    value={newColor}
                    onChange={(e) => setNewColor(e.target.value)}
                    className="w-7 h-7 rounded-lg cursor-pointer bg-transparent border-0 p-0"
                  />
                </label>
              </div>
            ) : null}
          </div>

          {/* Reassignment prompt when deleting columns containing clients */}
          {removedWithClients.length > 0 ? (
            <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5 space-y-2.5">
              <p className="text-[12.5px] font-semibold text-amber-700 dark:text-amber-300">
                Move clients from removed column{removedWithClients.length > 1 ? 's' : ''}
              </p>
              {removedWithClients.map((rem) => {
                const targetValue =
                  reassignMap[rem.id] && columns.some((c) => c.id === reassignMap[rem.id])
                    ? reassignMap[rem.id]
                    : columns[0]?.id || '';
                return (
                  <div key={rem.id} className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                    <span className="font-medium">
                      <strong>{rem.label}</strong> ({rem.count} client{rem.count === 1 ? '' : 's'}) →
                    </span>
                    <select
                      className="glass-input !w-auto !py-1.5 !px-3 !text-[12.5px]"
                      value={targetValue}
                      onChange={(e) =>
                        setReassignMap((prev) => ({ ...prev, [rem.id]: e.target.value }))
                      }
                    >
                      {columns.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="text-[12.5px] font-medium text-rose-500 px-1">
              {error}
            </p>
          ) : null}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-[var(--divider)] flex flex-wrap items-center justify-between gap-2 shrink-0 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div>
            {canResetUser || canResetAgency ? (
              <button
                type="button"
                disabled={resetting || saving}
                onClick={handleReset}
                className="glass-btn rounded-full px-3.5 h-10 text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {resetting ? 'Resetting…' : resetLabel}
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="glass-btn rounded-full px-4 h-10 text-[13px] font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || resetting}
              onClick={handleSave}
              className="primary-glass-btn rounded-full px-5 h-10 text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving
                ? 'Saving…'
                : scope === 'agency'
                ? 'Save Agency Default'
                : 'Save My Columns'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
